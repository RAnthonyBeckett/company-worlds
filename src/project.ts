// The long climb: tier steps for a planet, joint steps for a system, and the five sphere stages.
// A project ends when its time has run AND its materials are in. Time runs faster or slower with the modifiers.
import { World, onJob, on, refuse, clamp, DAY, type Rec } from './world.ts';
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

/** Books the time done so far at the old pace, then sets the end time for the new one. */
export function repace(w: World, p: Rec) {
  const t = w.now(); p.done = Math.min(p.days, p.done + (t - p.last_at) / DAY / p.pace); p.last_at = t; p.pace = pace(w, p); const end = Math.round(t + (p.days - p.done) * p.pace * DAY);
  if (Math.abs(end - p.ends_at) > 1000) { p.ends_at = end; const j = w.get('job', p.job); if (j) w.retime(j, end); }
}
export function begin(w: World, step: Rec, o: { place: string; owner?: string | null; company?: string | null; title: string; planet?: string; point?: string }): Rec {
  if (projectOf(w, o.place)) refuse('A step is already under way there.');
  const p = w.add('project', { step: step.id, kind: step.kind, days: step.days, done: 0, started_at: w.now(), last_at: w.now(), pace: 1, needs: w.D.bill(step.materials), got: {}, by: {}, outside: 0, ends_at: 0, ...o });
  p.pace = pace(w, p); p.ends_at = Math.round(w.now() + p.days * p.pace * DAY); p.job = w.job('project', p.ends_at, { project: p.id, planet: o.planet ?? null, title: o.title }).id; return p;
}
onJob('project', (w, j) => { const p = w.get('project', j.project); if (!p) return; repace(w, p); if (p.days - p.done > 1e-6) { p.job = w.job('project', p.ends_at, { project: p.id, planet: j.planet, title: j.title }).id; return; } p.job = null; tryFinish(w, p); });
on('hour', w => { for (const p of w.all('project')) { if (p.job) repace(w, p); else tryFinish(w, p); } });

/** Takes what the project still needs from a stock. Returns what went in. */
export function deliver(w: World, p: Rec, from: Record<string, number>, who: Rec | null, want: Record<string, number> = from): Record<string, number> {
  const out: Record<string, number> = {}; let n = 0;
  for (const g of Object.keys(p.needs)) { const q = Math.floor(Math.min(want[g] ?? 0, from[g] ?? 0, p.needs[g] - (p.got[g] ?? 0))); if (q > 0) { from[g] -= q; p.got[g] = (p.got[g] ?? 0) + q; out[g] = q; n += q; } }
  if (n && who) { p.by[who.id] = (p.by[who.id] ?? 0) + n; w.emit('delivered', { player: who, project: p, qty: n, by_ship: who.seat === 'ship', late_stage: p.kind === 'sphere' && stepRow(w, p.step).to >= 4 }); }
  if (n) tryFinish(w, p); return out;
}
/** Something went wrong: part of this step's time or materials is lost. days is time, time and materials are shares. */
export function setBack(w: World, p: Rec, o: { days?: number; time?: number; materials?: number }) {
  if (o.materials) for (const g of Object.keys(p.got)) p.got[g] = Math.floor(p.got[g] * (1 - o.materials)); if (!o.days && !o.time) return; if (p.job) repace(w, p); p.done = Math.max(0, p.done * (1 - (o.time ?? 0)) - (o.days ?? 0)); p.last_at = w.now(); const end = Math.round(w.now() + (p.days - p.done) * p.pace * DAY), j = w.get('job', p.job); p.ends_at = end;
  if (j) w.retime(j, end); else p.job = w.job('project', end, { project: p.id, planet: p.planet ?? null, title: p.title }).id; p.waiting = null;
}
export const finishers = new Map<string, (w: World, p: Rec) => string | null>();
export function tryFinish(w: World, p: Rec) {
  if (p.job && w.get('job', p.job)) return; if (missing(p) > 0) return; const f = finishers.get(p.kind); if (!f) return;
  const no = f(w, p); if (no) { if (p.waiting !== no) { p.waiting = no; if (p.owner) alert(w, p.owner, no, { kind: 'warn', screen: 'record' }); else alertCompany(w, p.company, no, { kind: 'warn', screen: (w.get('company', p.company)?.tier ?? 0) >= w.D.rules.sphere.known_tier ? 'dyson' : 'company' }); } return; }
  w.drop('project', p.id); w.emit('step_done', { project: p, company: p.company, owner: p.owner });
}
finishers.set('planet', (w, p) => {
  const x = w.get('planet', p.planet)!, s = stepRow(w, p.step), o = w.get('player', x.owner); if (o && level(w, o) < s.to) return `${x.name} is ready for tier ${s.to}, and waits for you to reach level ${s.to}.`;
  x.tier = s.to; if (o) { xp(w, o, 'tier', x.id + s.to); alert(w, o.id, `${x.name} is now tier ${s.to}, ${tierName(w, s.to)}.`, { kind: 'good', screen: 'planet' }); } news(w, `${x.name} has reached tier ${s.to}, ${tierName(w, s.to)}.`, x.point, 'building'); w.emit('tier', { planet: x, tier: s.to, player: o }); return null;
});
export { debtOf };
