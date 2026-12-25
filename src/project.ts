// The long climb: tier steps for a planet, joint steps for a system, and the five sphere stages.
// A planet's step ends when its time has run AND its materials are in. Time runs faster or slower with the modifiers.
// A company's works (tiers 7 and 8, and the five stages) have no clock. They end when the bill is delivered, plus one day to put it together.
// The same modifiers decide how far a delivery goes there, and what is lost is material.
import { World, onJob, on, refuse, clamp, DAY, HOUR, type Rec } from './world.ts';
import { alert, alertCompany, company, idle, level, mates, news, xp, debtOf } from './people.ts';

export const stepRow = (w: World, id: string): Rec => w.D.t.tiers.steps.find((s: any) => s.id === id);
export const tierName = (w: World, t: number): string => w.D.rows('tiers')[t - 1]?.name ?? '';
export const projectOf = (w: World, place: string): Rec | undefined => w.find('project', p => p.place === place);
export const missing = (p: Rec): number => Object.keys(p.needs).reduce((a, g) => a + Math.max(0, p.needs[g] - (p.got[g] ?? 0)), 0);

/** Every active effect, with its cause, exactly as the Dyson screen shows it. */
export function modifiers(w: World, p: Rec): { name: string; count: number; total: number; why: string }[] {
  if (w.U.no_modifiers) return []; const out: any[] = [], t = w.now(), owner = w.get('player', p.owner), c = w.get('company', p.company) ?? company(w, owner);
  const people = (c ? mates(w, c.id) : owner ? [owner] : []).filter(m => idle(w, m) < w.D.rules.sphere.active_days * DAY), worlds = c ? w.where('planet', x => x.company === c.id) : w.where('planet', x => x.owner === p.owner);
  const since = p.started_at, n: Record<string, [number, string]> = {
    members: [Math.max(0, people.length - 1), `${people.length} active`], all_roles: [['captain', 'pirate', 'governor', 'commander'].every(r => people.some(m => m.role === r)) ? 1 : 0, 'Captain, pirate, governor and commander'],
    treaties: [c ? w.where('treaty', x => x.signed && (x.a === c.id || x.b === c.id)).length : 0, 'Signed'], well_kept: [worlds.length && worlds.reduce((a, x) => a + ((x.health ?? 0) + (x.morale ?? 0)) / 2, 0) / worlds.length > 80 ? 1 : 0, 'Your people are doing well'],
    main_mission: [people.some(m => (m.main_done_at ?? 0) >= since) ? 1 : 0, 'Finished since this step began'], outside_contracts: [p.outside ?? 0, 'Delivered by outsiders'],
    raided: [(c?.raided ?? owner?.raided ?? []).filter((x: number) => t - x < 7 * DAY).length, 'Successful raids on you'], unrest: [worlds.some(x => (x.unrest ?? 0) > 50) ? 1 : 0, worlds.filter(x => (x.unrest ?? 0) > 50).map(x => x.name).join(', ')],
    debt: [people.some(m => (m.debts?.republic ?? 0) + (m.debts?.dark ?? 0) > 0) ? 1 : 0, people.filter(m => (m.debts?.republic ?? 0) + (m.debts?.dark ?? 0) > 0).map(m => m.name).join(', ')], lost_holding: [(c?.lost ?? owner?.lost ?? []).filter((x: number) => t - x < 30 * DAY).length, 'Planets or satellite stations'],
    low_trust: [(c?.trust ?? 50) < 25 ? 1 : 0, `Company trust is ${Math.round(c?.trust ?? 50)}`], wrath: [c?.wrath ? 1 : 0, 'Republic fleets are coming for you'],
  };
  for (const m of w.D.t.tiers.modifiers) { const [k, why] = n[m.id] ?? [0, '']; if (k > 0) { const c = Math.min(k, m.max); out.push({ name: m.name, count: c, total: c * m.each, why }); } }
  return out;
}
export const pace = (w: World, p: Rec) => clamp(1 + modifiers(w, p).reduce((a, m) => a + m.total, 0), w.D.t.tiers.floor, w.D.t.tiers.ceiling);

/** Joint works run on cost. Only a planet's own steps run on a clock. */
export const byCost = (p: Rec) => p.kind !== 'planet';
const S = (w: World) => w.D.rules.sphere;
export const billOf = (w: World, step: Rec): Record<string, number> => step.mix ? Object.fromEntries(Object.entries(step.mix as Record<string, number>).map(([g, n]) => [g, Math.round(step.materials * n)])) : w.D.bill(step.materials);
/** What one unit counts for when it reaches the works: careful crews waste less, and trouble wastes more. */
export const worth = (w: World, p: Rec) => clamp(1 - modifiers(w, p).reduce((a, m) => a + m.total, 0), S(w).worth_least, S(w).worth_most);
/** How much the yard can still place today. It fills again through the day. */
export const yardRoom = (w: World, p: Rec) => Math.min(S(w).intake_per_day, (p.room ?? S(w).intake_per_day) + S(w).intake_per_day * (w.now() - (p.room_at ?? w.now())) / DAY);
const hourNow = (w: World) => Math.floor(w.now() / HOUR);
/** What came in during the last day, for each good and in all, and how many days the rest takes at that rate. days is null when something needed is not coming in at all. */
export function outlook(w: World, p: Rec): { rate: Record<string, number>; today: number; days: number | null; none: string[] } {
  const rate: Record<string, number> = {}; for (const [h, o] of p.flow ?? []) if (h > hourNow(w) - 24) for (const [g, n] of Object.entries(o as Record<string, number>)) rate[g] = (rate[g] ?? 0) + n;
  const left = Object.keys(p.needs).map(g => [g, p.needs[g] - (p.got[g] ?? 0)] as [string, number]).filter(x => x[1] > 1e-6), none = left.filter(([g]) => !(rate[g] > 0)).map(x => x[0]);
  return { rate, today: Object.values(rate).reduce((a, b) => a + b, 0), days: none.length ? null : Math.max(0, ...left.map(([g, n]) => n / rate[g])), none };
}

/** Books the time done so far at the old pace, then sets the end time for the new one. */
export function repace(w: World, p: Rec) {
  if (byCost(p)) return;
  const t = w.now(); p.done = Math.min(p.days, p.done + (t - p.last_at) / DAY / p.pace); p.last_at = t; p.pace = pace(w, p); const end = Math.round(t + (p.days - p.done) * p.pace * DAY);
  if (Math.abs(end - p.ends_at) > 1000) { p.ends_at = end; const j = w.get('job', p.job); if (j) w.retime(j, end); }
}
export function begin(w: World, step: Rec, o: { place: string; owner?: string | null; company?: string | null; title: string; planet?: string; point?: string }): Rec {
  if (projectOf(w, o.place)) refuse('A step is already under way there.');
  if (step.kind !== 'planet') return w.add('project', { step: step.id, kind: step.kind, by_cost: true, days: S(w).assembly_days, started_at: w.now(), needs: billOf(w, step), got: {}, by: {}, outside: 0, flow: [], lost: [], helped: 0, room: S(w).intake_per_day, room_at: w.now(), job: null, ends_at: 0, ...o });
  const p = w.add('project', { step: step.id, kind: step.kind, days: step.days, done: 0, started_at: w.now(), last_at: w.now(), pace: 1, needs: w.D.bill(step.materials), got: {}, by: {}, outside: 0, ends_at: 0, ...o });
  p.pace = pace(w, p); p.ends_at = Math.round(w.now() + p.days * p.pace * DAY); p.job = w.job('project', p.ends_at, { project: p.id, planet: o.planet ?? null, title: o.title }).id; return p;
}
onJob('project', (w, j) => { const p = w.get('project', j.project); if (!p) return; if (byCost(p)) { p.job = null; p.assembled = missing(p) <= 1e-6; tryFinish(w, p); return; } repace(w, p); if (p.days - p.done > 1e-6) { p.job = w.job('project', p.ends_at, { project: p.id, planet: j.planet, title: j.title }).id; return; } p.job = null; tryFinish(w, p); });
on('hour', w => { for (const p of w.all('project')) { if (p.job) repace(w, p); else tryFinish(w, p); } });

/** Takes what the project still needs from a stock. Returns what went in. */
export function deliver(w: World, p: Rec, from: Record<string, number>, who: Rec | null, want: Record<string, number> = from): Record<string, number> {
  const out: Record<string, number> = {}, cost = byCost(p), y = cost ? worth(w, p) : 1; let n = 0, room = cost ? yardRoom(w, p) : Infinity;
  for (const g of Object.keys(p.needs)) { const left = p.needs[g] - (p.got[g] ?? 0), have = Math.floor(Math.min(want[g] ?? 0, from[g] ?? 0)), q = cost ? Math.min(have, Math.ceil(left / y - 1e-9), Math.floor(room / y)) : Math.min(have, left); if (q > 0) { const c = Math.min(left, q * y); from[g] -= Math.ceil(q); p.got[g] = (p.got[g] ?? 0) + c; out[g] = q; n += q; room -= c; if (cost) flowed(w, p, g, c); } }
  if (cost && n) { p.room = Math.max(0, room); p.room_at = w.now(); }
  n = Math.ceil(n); if (n && who) { p.by[who.id] = (p.by[who.id] ?? 0) + n; w.emit('delivered', { player: who, project: p, qty: n, by_ship: who.seat === 'ship', late_stage: p.kind === 'sphere' && stepRow(w, p.step).to >= 4 }); }
  if (n) tryFinish(w, p); return out;
}
function flowed(w: World, p: Rec, g: string, n: number) { const h = hourNow(w); p.flow = (p.flow ?? []).filter((x: any) => x[0] > h - 24); let f = p.flow.at(-1); if (f?.[0] !== h) p.flow.push(f = [h, {}]); f[1][g] = (f[1][g] ?? 0) + n; }
/** Material already at the works is destroyed or carried off: share of what lies there. Finished steps are never touched. Returns what went. */
export function burn(w: World, p: Rec, share: number, why: string): Record<string, number> {
  const out: Record<string, number> = {}; let n = 0; for (const g of Object.keys(p.got)) { const keep = Math.floor(p.got[g] * (1 - share)); out[g] = p.got[g] - keep; n += out[g]; p.got[g] = keep; }
  if (n >= 1) p.lost = [{ at: w.now(), n: Math.round(n), why }, ...(p.lost ?? [])].slice(0, 6); if (missing(p) > 1e-6) unassemble(w, p); return out;
}
function unassemble(w: World, p: Rec) { if (p.job) w.drop('job', p.job); p.job = null; p.ends_at = 0; p.assembled = false; p.waiting = null; }
/** A finished job helps: a shipment arrives, or somebody finds a way to need less. All of it together never passes help_most of the bill. */
export function help(w: World, p: Rec, how: 'shipment' | 'saving', share: number): number {
  share = Math.min(share, S(w).help_most - (p.helped ?? 0)); if (!(share > 0) || missing(p) <= 1e-6) return 0; p.helped = (p.helped ?? 0) + share; let n = 0; const gs = Object.keys(p.needs);
  if (how === 'saving') for (const g of gs) { const less = Math.round(p.needs[g] * share); p.needs[g] -= less; n += less; }
  else { const all = missing(p), load = Math.min(all, share * gs.reduce((a, g) => a + p.needs[g], 0)); for (const g of gs) { const q = Math.max(0, p.needs[g] - (p.got[g] ?? 0)) / all * load; if (q > 0) { p.got[g] = (p.got[g] ?? 0) + q; flowed(w, p, g, q); n += q; } } }
  tryFinish(w, p); return Math.round(n);
}
/** Works begun when a stage ran on days: carry on from the same share of the new bill. The share is halfway between the time run and the material in. Nothing delivered is lost. */
export function toCost(w: World): number {
  let n = 0; for (const p of w.where('project', p => p.kind !== 'planet' && !p.by_cost)) {
    const time = clamp(((p.done ?? 0) + (p.job ? Math.max(0, w.now() - (p.last_at ?? w.now())) / DAY / (p.pace || 1) : 0)) / (p.days || 1), 0, 1), all = Object.values(p.needs as Record<string, number>).reduce((a, b) => a + b, 0), share = (time + 1 - missing(p) / Math.max(1, all)) / 2, s = stepRow(w, p.step), needs = billOf(w, s), got: Record<string, number> = {};
    if (p.sacrificed) for (const g of Object.keys(needs)) needs[g] = Math.round(needs[g] * (1 - S(w).sacrifice_saves)); for (const g of Object.keys(needs)) got[g] = Math.min(needs[g], Math.max(p.got[g] ?? 0, Math.floor(needs[g] * share)));
    if (p.job) w.drop('job', p.job); for (const k of ['done', 'last_at', 'pace']) delete p[k]; Object.assign(p, { by_cost: true, days: S(w).assembly_days, needs, got, flow: [], lost: [], helped: 0, room: S(w).intake_per_day, room_at: w.now(), job: null, ends_at: 0, assembled: false, waiting: null }); n++;
    alertCompany(w, p.company, `${s.name}: the works now go by what is delivered. What you had done so far counts.`, { screen: 'company' }); tryFinish(w, p);
  } return n;
}
export const finishers = new Map<string, (w: World, p: Rec) => string | null>();
export function tryFinish(w: World, p: Rec) {
  if (p.job && w.get('job', p.job)) return;
  if (byCost(p)) {
    if (missing(p) > 1e-6) { if (p.assembled) unassemble(w, p); return; }
    if (!p.assembled) { p.ends_at = w.now() + Math.round(p.days * DAY); p.job = w.job('project', p.ends_at, { project: p.id, planet: null, title: p.title }).id; alertCompany(w, p.company, `${stepRow(w, p.step).name}: everything is there. The crews need a day to put it together. Guard it.`, { kind: 'warn', screen: (w.get('company', p.company)?.tier ?? 0) >= S(w).known_tier ? 'dyson' : 'company', ends_at: p.ends_at }); return; }
  }
  if (missing(p) > 1e-6) { w.emit('works_short', { project: p }); return; } const f = finishers.get(p.kind); if (!f) return;
  const no = f(w, p); if (no) { if (p.waiting !== no) { p.waiting = no; if (p.owner) alert(w, p.owner, no, { kind: 'warn', screen: 'record' }); else alertCompany(w, p.company, no, { kind: 'warn', screen: (w.get('company', p.company)?.tier ?? 0) >= w.D.rules.sphere.known_tier ? 'dyson' : 'company' }); } return; }
  w.drop('project', p.id); w.emit('step_done', { project: p, company: p.company, owner: p.owner });
}
finishers.set('planet', (w, p) => {
  const x = w.get('planet', p.planet)!, s = stepRow(w, p.step), o = w.get('player', x.owner); if (o && level(w, o) < s.to) return `${x.name} is ready for tier ${s.to}, and waits for you to reach level ${s.to}.`;
  x.tier = s.to; if (o) { xp(w, o, 'tier', x.id + s.to); alert(w, o.id, `${x.name} is now tier ${s.to}, ${tierName(w, s.to)}.`, { kind: 'good', screen: 'planet' }); } news(w, `${x.name} has reached tier ${s.to}, ${tierName(w, s.to)}.`, x.point, 'building'); w.emit('tier', { planet: x, tier: s.to, player: o }); return null;
});
export { debtOf };
