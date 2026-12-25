// Loads every table in data/ and checks it at start-up. Rules are numbers; tables are rows.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Row = { id: string; [k: string]: any };
export type Table = { rows: Row[]; byId: Map<string, Row>; [k: string]: any };
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export class Data {
  rules: any;
  t: Record<string, any> = {};
  problems: string[] = [];

  constructor(dir = join(ROOT, 'data'), overrides: Record<string, number> = {}) {
    for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
      const name = f.slice(0, -5);
      let raw: any;
      try { raw = JSON.parse(readFileSync(join(dir, f), 'utf8')); }
      catch (e: any) { this.problems.push(`${f}: not valid JSON (${e.message})`); continue; }
      if (name === 'rules') { this.rules = raw; continue; }
      if (raw.rows) {
        raw.byId = new Map();
        for (const r of raw.rows) {
          if (r.id === undefined) { if (r.tier === undefined && r.level === undefined) this.problems.push(`${f}: a row has no id`); continue; }
          if (raw.byId.has(r.id)) this.problems.push(`${f}: id "${r.id}" is used twice`);
          raw.byId.set(r.id, r);
        }
      }
      // A step may be written in minutes, hours or days. The engine counts days.
      if (name === 'tiers') for (const s of raw.steps) s.days ??= (s.hours ?? 0) / 24 + (s.minutes ?? 0) / 1440;
      this.t[name] = raw;
    }
    for (const [path, v] of Object.entries(overrides)) this.override(path, v);
    this.check();
    if (this.problems.length) throw new Error('The data files have problems:\n  ' + this.problems.join('\n  '));
  }

  row(table: string, id: string): Row {
    const r = this.t[table]?.byId?.get(id);
    if (!r) throw new Error(`No row "${id}" in data/${table}.json`);
    return r;
  }
  rows(table: string): Row[] { return this.t[table].rows; }
  good(id: string) { return this.row('goods', id); }
  goods(): string[] { return this.t.goods.rows.map((g: Row) => g.id); }

  numberAt(path: string): number | undefined {
    let o = this.rules;
    for (const k of path.split('.')) { if (o === null || typeof o !== 'object' || !Object.hasOwn(o, k)) return undefined; o = o[k]; }
    return typeof o === 'number' ? o : undefined;
  }
  override(path: string, v: number): boolean {
    if (this.numberAt(path) === undefined || typeof v !== 'number' || !Number.isFinite(v)) return false;
    const ks = path.split('.'); const last = ks.pop()!;
    let o = this.rules; for (const k of ks) o = o[k];
    o[last] = v; return true;
  }
  /** Every changeable number, as dotted names, for the host panel. */
  numberPaths(): string[] {
    const out: string[] = [];
    const walk = (o: any, p: string) => { for (const [k, v] of Object.entries(o)) { const q = p ? p + '.' + k : k; if (typeof v === 'number') out.push(q); else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, q); } };
    walk(this.rules, ''); return out;
  }

  /** Splits a total bill of materials over the goods. */
  bill(total: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const g of this.rows('goods')) if (g.bill) out[g.id] = Math.round(total * g.bill);
    return out;
  }

  private check() {
    const bad = (m: string) => this.problems.push(m);
    if (!this.rules) { bad('rules.json is missing'); return; }
    const need: Record<string, Record<string, string>> = {
      goods: { name: 'string', price: 'number', kind: 'string' }, ships: { level: 'number', hold: 'number', price: 'number', hull: 'number', shield: 'number', attack: 'number', tank: 'number' },
      gear: { slot: 'string', level: 'number', price: 'number', effects: 'object' }, buildings: { column: 'string', tier: 'number', materials: 'number', minutes: 'number', effects: 'object' },
      decrees: { name: 'string', side: 'string', cost: 'object', now: 'object', during: 'object', after: 'object', again: 'string' }, firsts: { name: 'string', on: 'string', xp: 'number', credits: 'number', tier: 'number' }, finds: { text: 'string', weight: 'number' },
      modules: { level: 'number', materials: 'number', hours: 'number', effects: 'object' }, planet_types: { out: 'object', pop: 'number' },
      missions: { name: 'string' }, events: { name: 'string', choices: 'object' }, screens: { name: 'string', roles: 'object' }, casino: { name: 'string', kind: 'string' },
      clips: { name: 'string', brief: 'string', width: 'number', height: 'number', format: 'string', file: 'string' }, skins: { name: 'string', colours: 'object' },
    };
    for (const [t, fields] of Object.entries(need)) for (const r of this.t[t]?.rows ?? []) for (const [k, ty] of Object.entries(fields))
      if (typeof r[k] !== ty) bad(`${t}.json: "${r.id}" needs a ${ty} called "${k}"`);
    for (const t of Object.keys(this.t)) for (const r of this.t[t].rows ?? []) for (const k of ['price', 'materials', 'hours', 'minutes', 'days', 'hold', 'hull'])
      if (typeof r[k] === 'number' && r[k] < 0) bad(`${t}.json: "${r.id}" has a negative ${k}`);
    const billed = this.rows('goods').reduce((a, g) => a + (g.bill ?? 0), 0);
    if (Math.abs(billed - 1) > 1e-6) bad(`goods.json: the "bill" shares add up to ${billed}, not 1`);
    for (const g of this.rows('goods')) if (g.becomes && !this.t.goods.byId.has(g.becomes)) bad(`goods.json: "${g.id}" becomes "${g.becomes}", which does not exist`);
    if (this.t.ships.rows.filter((s: Row) => s.basic).length !== 1) bad('ships.json: exactly one ship must be marked basic');
    this.references(bad);
  }

  private references(bad: (m: string) => void) {
    const goods = this.t.goods.byId;
    const has = (t: string, id: string) => this.t[t]?.byId?.has(id);
    for (const p of this.t.planet_types?.rows ?? []) for (const g of Object.keys(p.out)) if (!goods.has(g)) bad(`planet_types.json: "${p.id}" makes unknown good "${g}"`);
    for (const p of this.t.bodies?.port_kinds ?? []) for (const g of [...p.sells, ...p.buys]) if (!goods.has(g)) bad(`bodies.json: port kind "${p.id}" uses unknown good "${g}"`);
    for (const n of this.t.factions?.npc_ships ?? []) for (const h of n.hulls) if (!has('ships', h)) bad(`factions.json: "${n.id}" flies unknown ship "${h}"`);
    for (const m of [...(this.t.modules?.start.orbital ?? []), ...(this.t.modules?.start.deep ?? [])]) if (!has('modules', m)) bad(`modules.json: starting module "${m}" does not exist`);
  }
}
