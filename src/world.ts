// The universe in memory, backed by one SQLite save file. Records are plain objects; every order runs
// inside tx(), which writes whatever changed, or puts everything back if the order was refused.
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { Data } from './data.ts';

export type Rec = { id: string; [k: string]: any };
export const HOUR = 3600_000, DAY = 24 * HOUR, MIN = 60_000;
/** Raise this when an old save needs something done to it, and do it in upgrade.ts. */
export const SAVE_REV = 2;
/** How long something takes, in words: seconds and minutes while it is short, days when it is long. */
export const span = (ms: number): string => {
  let s = Math.max(1, Math.round(ms / 1000)); const n = (v: number, u: string) => `${v} ${u}${v === 1 ? '' : 's'}`; if (s < 60) return n(s, 'second');
  if (s < 3600) { const m = Math.floor(s / 60); s -= m * 60; return s ? `${m} min ${s} s` : n(m, 'minute'); } let m = Math.round(s / 60); if (m < 1440) { const h = Math.floor(m / 60); m -= h * 60; return m ? `${h} h ${m} min` : n(h, 'hour'); } let h = Math.round(m / 60); const d = Math.floor(h / 24); h -= d * 24; return h ? `${d} d ${h} h` : n(d, 'day');
};
export class Refuse extends Error {}
export const refuse = (m: string): never => { throw new Refuse(m); };
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const FIXED = new Set(['point', 'lane', 'route']);
const PREFIX: Record<string, string> = { universe: 'u', point: 'p', lane: 'l', planet: 'w', station: 's', ship: 'h', player: 'c', company: 'o' };

/** Small seeded generator; its state lives in the save file so a universe is repeatable. */
export function nextRandom(s: { rng: number }): number {
  s.rng = (s.rng + 0x6D2B79F5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export class Rng {
  s: { rng: number };
  constructor(seed: number) { this.s = { rng: seed | 0 }; }
  next = () => nextRandom(this.s);
}

class Heap {
  a: [number, number, string][] = []; n = 0;
  push(t: number, id: string) {
    const a = this.a; a.push([t, this.n++, id]); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (!this.less(a[i], a[p])) break; [a[i], a[p]] = [a[p], a[i]]; i = p; }
  }
  less(x: any, y: any) { return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]); }
  peek() { return this.a[0]; }
  pop() {
    const a = this.a, top = a[0], last = a.pop()!; if (!a.length) return top;
    a[0] = last; let i = 0;
    for (;;) { let l = 2 * i + 1, m = i; if (l < a.length && this.less(a[l], a[m])) m = l; if (l + 1 < a.length && this.less(a[l + 1], a[m])) m = l + 1; if (m === i) break; [a[i], a[m]] = [a[m], a[i]]; i = m; }
    return top;
  }
}

export type JobFn = (w: World, job: Rec) => void;
export type EventFn = (w: World, e: any) => void;
export const jobKinds = new Map<string, JobFn>();
export const listeners = new Map<string, EventFn[]>();
export const onJob = (kind: string, fn: JobFn) => { jobKinds.set(kind, fn); };
export const on = (ev: string, fn: EventFn) => { const l = listeners.get(ev) ?? []; l.push(fn); listeners.set(ev, l); };

export class World {
  D: Data; path: string; db!: DatabaseSync; clock: () => number;
  recs = new Map<string, Map<string, Rec>>();
  private snap = new Map<string, string>();
  private heap = new Heap();
  private at: number | null = null;
  private depth = 0;
  private stmts: any = {};
  U!: Rec;
  changed: (() => void) | null = null;
  graph: Map<string, string[]> | null = null;
  /** Tests set this so a broken job fails loudly. */
  strict = false;

  constructor(D: Data, path = ':memory:', clock: () => number = Date.now) {
    this.D = D; this.path = path; this.clock = clock;
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.openDb();
  }

  private openDb() {
    this.db = new DatabaseSync(this.path, { timeout: 4000 });
    if (this.path !== ':memory:') this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
    this.db.exec(`CREATE TABLE IF NOT EXISTS record(type TEXT NOT NULL, id TEXT PRIMARY KEY, json TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS ledger(n INTEGER PRIMARY KEY, t INTEGER, who TEXT, delta REAL, balance REAL, why TEXT);
      CREATE INDEX IF NOT EXISTS ledger_who ON ledger(who, n);
      CREATE TABLE IF NOT EXISTS feed(n INTEGER PRIMARY KEY, channel TEXT, t INTEGER, json TEXT);
      CREATE INDEX IF NOT EXISTS feed_channel ON feed(channel, n);`);
    this.stmts = {
      put: this.db.prepare('INSERT INTO record(type,id,json) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json'),
      del: this.db.prepare('DELETE FROM record WHERE id=?'),
      led: this.db.prepare('INSERT INTO ledger(t,who,delta,balance,why) VALUES(?,?,?,?,?)'),
      feed: this.db.prepare('INSERT INTO feed(channel,t,json) VALUES(?,?,?)'),
      read: this.db.prepare('SELECT n,t,json FROM feed WHERE channel=? ORDER BY n DESC LIMIT ?'),
      trim: this.db.prepare('DELETE FROM feed WHERE channel=? AND n <= (SELECT n FROM feed WHERE channel=? ORDER BY n DESC LIMIT 1 OFFSET ?)'),
    };
    this.load();
  }

  private load() {
    this.recs.clear(); this.snap.clear(); this.graph = null;
    for (const r of this.db.prepare('SELECT type,id,json FROM record').all() as any[]) {
      this.table(r.type).set(r.id, JSON.parse(r.json)); this.snap.set(r.id, r.json);
    }
    this.U = this.all('universe')[0];
    this.reheap();
    for (const [k, v] of Object.entries(this.U?.numbers ?? {})) this.D.override(k, v as number);
  }
  private reheap() { this.heap = new Heap(); for (const j of this.all('job')) if (j.ends_at !== null) this.heap.push(j.ends_at, j.id); }

  get exists() { return !!this.U; }
  /** Host time in the universe: real time minus any time spent paused. */
  now(): number { return this.at ?? this.realNow(); }
  realNow(): number { const t = this.U?.paused_at ?? this.clock(); return t - (this.U?.paused_total ?? 0) + (this.U?.skip_ms ?? 0); }
  skipping = false;
  advance(ms: number) {
    this.tx(() => { this.U.skip_ms = (this.U.skip_ms ?? 0) + ms; });
    this.skipping = true;
    try { return this.tick(); } finally { this.skipping = false; }
  }

  table(type: string): Map<string, Rec> { let m = this.recs.get(type); if (!m) this.recs.set(type, m = new Map()); return m; }
  all(type: string): Rec[] { return [...this.table(type).values()]; }
  find(type: string, f: (r: Rec) => any): Rec | undefined { for (const r of this.table(type).values()) if (f(r)) return r; }
  where(type: string, f: (r: Rec) => any): Rec[] { const o: Rec[] = []; for (const r of this.table(type).values()) if (f(r)) o.push(r); return o; }
  get(type: string, id: any): Rec | undefined { return typeof id === 'string' ? this.table(type).get(id) : undefined; }
  need(type: string, id: any, what = type): Rec { return this.get(type, id) ?? refuse(`That ${what} is not there any more.`); }

  add(type: string, r: any): Rec {
    if (!r.id) { const n = this.U ? (this.U.next_id = (this.U.next_id ?? 0) + 1) : 0; r.id = `${this.U?.code ?? 'x'}-${PREFIX[type] ?? type}${n}`; }
    this.table(type).set(r.id, r);
    if (type === 'job' && r.ends_at !== null) this.heap.push(r.ends_at, r.id);
    return r;
  }
  /** A record of a kind that is only written once has changed after all: write it again with this step. */
  rewrite(id: string) { this.snap.delete(id); }
  drop(type: string, id: string) { this.table(type).delete(id); }

  rand(): number { return nextRandom(this.U as any); }
  int(a: number, b: number) { return a + Math.floor(this.rand() * (b - a + 1)); }
  pick<T>(a: T[]): T { return a[Math.floor(this.rand() * a.length)]; }
  chance(p: number) { return this.rand() < p; }
  weighted<T extends { weight?: number }>(rows: T[]): T {
    let x = this.rand() * rows.reduce((a, r) => a + (r.weight ?? 1), 0);
    for (const r of rows) { x -= r.weight ?? 1; if (x < 0) return r; } return rows[rows.length - 1];
  }

  // ---- jobs: everything timed is a record with ends_at in host time
  job(kind: string, ends_at: number | null, data: any = {}): Rec { return this.add('job', { kind, ends_at, started_at: this.now(), ...data }); }
  retime(j: Rec, ends_at: number) { j.ends_at = ends_at; this.heap.push(ends_at, j.id); }

  emit(ev: string, e: any = {}) { for (const f of listeners.get(ev) ?? []) f(this, e); for (const f of listeners.get('*') ?? []) f(this, { ev, ...e }); }

  // ---- money and feeds
  log(who: string, delta: number, balance: number, why: string) { this.stmts.led.run(this.now(), who, delta, balance, why); }
  ledger(who: string, limit = 50): any[] { return this.db.prepare('SELECT n,t,who,delta,balance,why FROM ledger WHERE who=? ORDER BY n DESC LIMIT ?').all(who, limit) as any[]; }
  post(channel: string, body: any) {
    this.stmts.feed.run(channel, this.now(), JSON.stringify(body));
    const keep = this.D.rules.chat.keep; if (this.U && (this.U.posts = (this.U.posts ?? 0) + 1) % 20 === 0) this.stmts.trim.run(channel, channel, keep);
  }
  read(channel: string, limit = 50): any[] { return (this.stmts.read.all(channel, limit) as any[]).map(r => ({ n: r.n, t: r.t, ...JSON.parse(r.json) })); }

  // ---- all or nothing
  tx<T>(fn: () => T): T {
    if (this.depth) return fn();
    this.depth++;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const v = fn(); this.flush(); this.db.exec('COMMIT'); this.changed?.(); return v;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      this.rollback(); throw e;
    } finally { this.depth--; }
  }
  private flush() {
    for (const [type, m] of this.recs) {
      const fixed = FIXED.has(type);
      for (const r of m.values()) {
        if (fixed && this.snap.has(r.id)) continue;
        const s = JSON.stringify(r);
        if (this.snap.get(r.id) !== s) { this.stmts.put.run(type, r.id, s); this.snap.set(r.id, s); }
      }
    }
    if (this.snap.size !== this.count()) {
      const live = new Set<string>(); for (const m of this.recs.values()) for (const id of m.keys()) live.add(id);
      for (const id of [...this.snap.keys()]) if (!live.has(id)) { this.stmts.del.run(id); this.snap.delete(id); }
    }
  }
  private count() { let n = 0; for (const m of this.recs.values()) n += m.size; return n; }
  private rollback() { this.load(); }

  /** Runs everything that has fallen due, in time order, as if the host had been watching all along. */
  tick(): number {
    if (!this.U || (this.U.paused_at && !this.skipping)) return 0;
    const now = this.realNow(); let done = 0;
    const due = () => { const h = this.heap.peek(); return h && h[0] <= now; };
    while (due()) {
      let running: Rec | undefined;
      try {
        this.tx(() => {
          try {
            for (let i = 0; i < 3000 && due(); i++) {
              const [t, , id] = this.heap.pop(); const j = this.get('job', id);
              if (!j || j.ends_at !== t) continue;
              running = j; this.at = t; this.drop('job', id);
              const f = jobKinds.get(j.kind); if (!f) throw new Error(`No handler for job kind "${j.kind}"`);
              f(this, j); done++;
            }
          } finally { this.at = null; }
        });
      } catch (e: any) {
        // One broken job must never stop the clock: it is set aside, listed for the host, and the rest run.
        if (!running || !this.get('job', running.id)) throw e;
        const j = running; if (this.strict) throw e;
        this.tx(() => { this.drop('job', j.id); (this.U.errors ??= []).push({ t: now, kind: j.kind, error: String(e.message), job: j }); this.U.errors = this.U.errors.slice(-30); });
      }
    }
    return done;
  }

  pause() { if (!this.U.paused_at) this.U.paused_at = this.clock(); }
  resume() { if (this.U.paused_at) { this.U.paused_total = (this.U.paused_total ?? 0) + this.clock() - this.U.paused_at; this.U.paused_at = null; } }

  fingerprint(): string {
    const h = createHash('sha256');
    for (const type of [...this.recs.keys()].sort()) for (const id of [...this.table(type).keys()].sort()) h.update(type + id + JSON.stringify(this.table(type).get(id)));
    return h.digest('hex');
  }
  async backupTo(file: string) { mkdirSync(dirname(file), { recursive: true }); if (existsSync(file)) rmSync(file); await backup(this.db, file); }
  /** Swaps the live save for a backup. The old save is kept beside it as .before-restore. */
  restoreFrom(file: string) {
    const test = new DatabaseSync(file, { readOnly: true });
    try { if (!test.prepare("SELECT 1 FROM record WHERE type='universe'").get()) throw new Refuse('That file is not a saved universe.'); } finally { test.close(); }
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); this.db.close();
    copyFileSync(this.path, this.path + '.before-restore');
    for (const x of ['-wal', '-shm']) if (existsSync(this.path + x)) rmSync(this.path + x);
    copyFileSync(file, this.path); this.openDb();
  }
  /** Empties the save so a new universe can be made in it. The caller backs up first. */
  startOver() { this.db.exec('DELETE FROM record; DELETE FROM ledger; DELETE FROM feed;'); this.load(); }
  close() { this.db.close(); }
}
export const newCode = (n = 4) => randomBytes(n).toString('hex');
