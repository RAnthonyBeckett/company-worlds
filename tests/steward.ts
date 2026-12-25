// A governor who plays alone and looks in the way a person does: one first sitting, a few visits that day, then three short visits a day.
import type { World, Rec } from '../src/world.ts';
import { DAY, HOUR, MIN } from '../src/world.ts';
import { person, doIt, fresh, pass, T0, type Clock } from './util.ts';
import { canBuild, power, housing, work, nextStep, built, hourly, targets } from '../src/planet.ts';
import { projectOf } from '../src/project.ts';
import { level } from '../src/people.ts';
import { notYet } from '../src/decrees.ts';
import { partyOut } from '../src/firsts.ts';

export type Style = 'plain' | 'kind' | 'harsh';
/** Minutes after landing when somebody is at the desk. */
export function sittings(days: number): [number, number][] {
  const out: [number, number][] = [[0, 45], [150, 15], [300, 15], [480, 15], [660, 20], [780, 10]]; for (let d = 1; d < days; d++) for (const [h, n] of [[0, 10], [5, 6], [12, 12]]) out.push([d * 1440 + h * 60, n]); return out;
}
export class Steward {
  w: World; c: Clock; id: Rec; style: Style; t0: number; marks: Record<string, number> = {}; finished = 0; early = 0; idle = 0; log: string[] = [];
  constructor(w: World, c: Clock, type: string, gov = 'independent', style: Style = 'plain') { this.w = w; this.c = c; this.style = style; this.t0 = w.now(); this.id = person(w, 'governor', { start: { gov, type } }); }
  get me() { return fresh(this.w, 'player', this.id); } get p() { return this.w.get('planet', this.me.planet)!; }
  can(name: string, args: any = {}) { try { doIt(this.w, this.id, name, args); return true; } catch { return false; } }
  /** Material finished so far, and the unrest and health felt on the way, hour by hour. */
  made = 0; felt = { unrest: 0, health: 0, morale: 0, hours: 0 }; seen = 0;
  mark() { const h = (this.w.now() - this.t0 - this.seen) / HOUR, now = this.p; this.seen = this.w.now() - this.t0; this.made += Object.values(hourly(this.w, now).made).reduce((a, b) => a + b, 0) * h; this.felt.hours += h; for (const k of ['unrest', 'health', 'morale'] as const) this.felt[k] += now[k] * h;
    const m = (this.w.now() - this.t0) / MIN, me = this.me, p = this.p; for (let l = 2; l <= level(this.w, me); l++) this.marks['L' + l] ??= m; for (let t = 2; t <= p.tier; t++) this.marks['T' + t] ??= m; if (built(p, 'farm') >= 1) this.marks.farm ??= m; const n = Object.values(p.buildings).reduce((a: number, b: any) => a + b, 0) as number - 2; if (n >= 10) this.marks.ten ??= m; if ((me.main?.n ?? 1) > 1) this.marks.chapter ??= m; this.finished = n; }
  /** What to build next: something new first, then whatever is running short, then more of what makes material. */
  next(): Rec | null {
    const { w, p, me } = this, B = w.D.rows('buildings'), q = p.queue.map((x: any) => x.row), n = (id: string) => built(p, id) + q.filter((x: string) => x === id).length, ok = (id: string) => { const b = w.D.row('buildings', id); return !canBuild(w, p, b, me) ? b : null; };
    const pw = power(w, p), load = q.reduce((a: number, id: string) => a + w.D.row('buildings', id).power, 0), spare = pw.make - pw.use + load;
    if (spare < 8 && n('powerplant')) { const x = ok('geothermal') ?? ok('powerplant'); if (x) return x; } if (p.pop > housing(w, p) * 0.85 && !q.includes('housing')) { const x = ok('housing'); if (x) return x; }
    const fresh_ = ['farm', 'housing', 'powerplant', 'mine', 'factory', 'clinic', 'park', 'precinct', 'militia', 'pharmacy', 'deep_mine', 'shield', 'geothermal', 'satellite', 'home_fleet']; for (const id of fresh_) if (n(id) < (['mine', 'factory'].includes(id) ? 2 : 1)) { const x = ok(id); if (x) return x; }
    const most = ['factory', 'mine', 'deep_mine', 'clinic', 'park', 'precinct', 'housing', 'farm', 'militia', 'shield'].map(ok).filter(Boolean) as Rec[]; return most.sort((a, b) => work(w, p, a).materials - work(w, p, b).materials)[0] ?? null;
  }
  look() {
    const { w } = this, me = this.me; this.can('collect'); let p = this.p; const s = nextStep(w, p), pr = projectOf(w, p.id);
    if (!pr && s && level(w, me) >= s.to - 1) this.can('tier_start'); if (!partyOut(w, p)) this.can('party'); if (p.quota && p.quota.given < p.quota.need && p.quota.due_at - w.now() < 8 * DAY) this.can('quota_give');
    p = this.p; if (!me.firsts?.recruit) this.can('recruit', { qty: 10 }); if (!me.firsts?.batch) this.can('make', { good: 'metals', qty: 60 });
    const D = w.D.rows('decrees').filter(r => r.side === this.style); for (const r of D) if (!notYet(w, p, r) && this.wants(r.id)) this.can('decree', { id: r.id }); if (!me.firsts?.decree) this.can('decree', { id: 'holiday' });
    p = this.p; while (p.queue.length < 5) { const b = this.next(); if (!b || !this.can('build', { id: b.id })) break; p = this.p; } if (projectOf(w, p.id)) this.can('tier_deliver');
    for (const [i, c] of w.where('event_card', c => c.player === me.id).entries()) { const r = w.D.t.events.byId.get(c.row); void i; if (r?.default) this.can('choose', { id: c.id, choice: r.default }); }
    if (!this.p.queue.some((q: any) => q.job)) this.idle++;
  }
  /** Kind people give what they can afford. Hard ones watch the mood of the street and use the truncheon when it turns. */
  wants(id: string) { const p = this.p, me = this.me; if (id === 'bonus') return me.credits > p.pop * 18 * 1.5; if (id === 'feast') return p.stock.food > hourly(this.w, p).eats * 24 * 12; if (id === 'crackdown') return p.unrest > 45; if (id === 'forced') return p.health > 30 && p.unrest < 68; if (id === 'short') return p.health > 45; return true; }
  play(days: number, each?: (day: number) => void) {
    const { w, c } = this; let day = 0; for (const [at, n] of sittings(days)) {
      while (day < Math.floor(at / 1440)) { this.till(++day * DAY); each?.(day); } this.till(at * MIN); this.can('mix_auto'); this.look(); for (let i = 0; i < n * 2; i++) { pass(w, c, MIN / 2); this.mark(); if (i % 2) this.look(); } this.can('mix_auto'); this.look(); if (at === 0) this.early = this.finished;
    } this.till(days * DAY); each?.(days); return this;
  }
  till(t: number) { const { w, c } = this; while (w.now() - this.t0 < t) { pass(w, c, Math.min(HOUR, t - (w.now() - this.t0))); this.mark(); } }
}
export const clock = (min?: number) => (min === undefined ? 'never' : min < 100 ? `${Math.round(min)} min` : min < 2880 ? `${(min / 60).toFixed(1)} h` : `${(min / 1440).toFixed(1)} d`);
export { T0, targets };
