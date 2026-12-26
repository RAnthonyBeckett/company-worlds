// Worlds: what they dig, make, eat and feel. A planet is worked out up to "now" whenever anyone looks at it.
import { World, refuse, clamp, onJob, on, span, DAY, HOUR, MIN, type Rec } from './world.ts';
import { order, earn, spend, cr, xp, align, trust, level, alert, company, planetOf, news, recallGear } from './people.ts';
import { distances } from './map.ts';
import { wholeNumber } from './market.ts';
import { starters } from './join.ts';
import { startExtras } from './start_info.ts';
import { begin, projectOf, deliver, tryFinish, stepRow, missing } from './project.ts';

export const built = (p: Rec, id: string): number => p.buildings?.[id] ?? 0;
export function effects(w: World, p: Rec): Record<string, number> { const o: Record<string, number> = {}; for (const [id, n] of Object.entries(p.buildings ?? {})) for (const [k, v] of Object.entries(w.D.row('buildings', id).effects)) o[k] = (o[k] ?? 0) + (v as number) * (n as number); return o; }
export function power(w: World, p: Rec) { const P = w.D.rules.planet, t = w.D.row('planet_types', p.type); let make = P.power_base + P.power_per_tier * p.tier, use = 0; for (const [id, n] of Object.entries(p.buildings ?? {})) { const q = w.D.row('buildings', id).power * (n as number); if (q > 0) make += q; else use -= q; } return { make, use: Math.round(use * t.power_use) }; }
export const housing = (w: World, p: Rec) => Math.round(w.D.row('planet_types', p.type).pop * w.D.rules.planet.housing_start_factor + (effects(w, p).housing ?? 0));
export const workersNeeded = (w: World, p: Rec) => w.D.rules.planet.workers_needed_base + w.D.rules.planet.workers_needed_per_tier * (p.tier - 1);
export const troopCap = (w: World, p: Rec) => 50 + 50 * p.tier + (effects(w, p).troop_cap ?? 0);

/** How much bigger everything on this world is than on a new colony. */
export const size = (w: World, p: Rec) => w.D.rules.planet.tier_growth ** (Math.min(p.tier, w.D.rules.planet.single_world_max_tier) - 1);
/** What the next building of a kind costs here, and how long it takes. Both grow with the planet's tier, and the time also with how many there are. */
export function work(w: World, p: Rec, b: Rec) { const B = w.D.rules.planet.build, up = Math.max(0, p.tier - b.tier), materials = Math.round(b.materials * B.cost_per_tier ** up); return { materials, bill: w.D.bill(materials) as Record<string, number>, ms: Math.round(b.minutes * MIN * B.time_per_tier ** up * (1 + B.time_per_copy * built(p, b.id))) }; }
/** Everything the orders in force do right now, added together. See data/decrees.json. */
export function inForce(w: World, p: Rec, t = p.settled_at ?? w.now()): Record<string, number> {
  const o: Record<string, number> = { output: 0, eats: 0, growth: 0, morale: 0, health: 0, unrest: 0, crime: 0 };
  for (const d of p.decrees ?? []) { if (t >= d.end || t < d.from) continue; const r = w.D.t.decrees.byId.get(d.id); if (r) for (const [k, v] of Object.entries(t < d.turn ? r.during : r.after)) if (k in o) o[k] += v as number; } return o;
}
/** What an hour of work brings in right now. */
export function hourly(w: World, p: Rec) {
  const P = w.D.rules.planet, t = w.D.row('planet_types', p.type), e = effects(w, p), base = P.base_ore_per_hour * size(w, p), field = P.base_food_per_hour * size(w, p), pw = power(w, p), D = inForce(w, p);
  const factor = 0.5 + 0.5 * clamp(p.pop * P.workers_share / workersNeeded(w, p), 0, 1), hours = clamp(p.hours / P.hours_normal, 0.4, 1.5), mood = p.unrest >= P.strike_unrest ? 0.5 : 1 - clamp((40 - p.morale) / 100, 0, 0.3), lights = pw.use ? clamp(pw.make / pw.use, 0.25, 1) : 1;
  const ordered = Math.max(0.1, 1 + D.output), steady = factor * hours * mood * lights * (p.boost ?? 1), k = steady * ordered * (p.status==='caretaker'&&p.sponsor?w.D.t.charter.caretaker:1), sum = Object.values(p.shares).reduce((a: number, b: any) => a + b, 0) as number || 1, ore: Record<string, number> = {}, made: Record<string, number> = {};
  for (const g of Object.keys(t.out)) { const s = p.shares[g] / sum; ore[g] = ((g === 'food' ? field : base) * t.out[g] * (1 + (g === 'food' ? e.food ?? 0 : (e.ore ?? 0) + (g === 'rares' ? e.rares ?? 0 : 0))) + (g === 'food' ? 0 : e.extra_ore ?? 0)) * s * k; }
  const cap = (e.factory ?? 0) * base * 1.1 * Math.min(1, steady) * ordered + (e.extra_ore ?? 0) * (e.factory ? 0.6 : 0);
  const asked = w.D.rows('goods').reduce((a, g) => a + (g.becomes ? (ore[g.id] ?? 0) * (p.refine[g.id] ?? 0) / 100 : 0), 0), share = asked > cap ? cap / asked : 1; // every ore gets its fair part of the factories
  for (const g of w.D.rows('goods')) if (g.becomes && ore[g.id] > 0) { const q = ore[g.id] * (p.refine[g.id] ?? 0) / 100 * share; ore[g.id] -= q; made[g.becomes] = q / P.ore_per_material; }
  if (e.medicine) { const q = Math.min(ore.volatiles ?? 0, e.medicine * k * 2); ore.volatiles -= q; made.medicine = q / 2; }
  return { ore, made, factor, k, base, power: pw, eats: p.pop * P.food_per_thousand_per_day * p.ration / 100 / 24 * Math.max(0, 1 + D.eats), growth: D.growth, cures: p.pop * P.medicine_per_thousand_per_day / 24, tax: p.pop * P.tax_per_thousand_per_day * p.tax / 10 / 24 };
}
/** Puts hours of work into the store, and what the next tier was promised into the works. */
function bank(w: World, p: Rec, r: { ore: Record<string, number>; made: Record<string, number> }, h: number) {
  const S = p.stock, cap = w.D.rules.market.holding_capacity * p.tier, pr = projectOf(w, p.id), put = (g: string, n: number) => { S[g] = Math.min(Math.max(cap, S[g] ?? 0), (S[g] ?? 0) + n); };
  for (const [g, q] of Object.entries(r.ore)) put(g, q * h);
  for (const [g, q] of Object.entries(r.made)) { let n = q * h; if (pr && pr.needs[g]) { const go = Math.min(n * p.send / 100, pr.needs[g] - (pr.got[g] ?? 0)); if (go > 0) { pr.got[g] = (pr.got[g] ?? 0) + go; n -= go; } } put(g, n); }
}
export const workNow = (w: World, p: Rec, hours: number) => bank(w, p, hourly(w, p), hours);
/** How to share out the crews so that people eat and every material comes in at the rate it is wanted. want is the amount of each material; without it, the ordinary bill. */
export function balance(w: World, p: Rec, want: Record<string, number> = w.D.bill(1000)): Record<string, number> {
  const P = w.D.rules.planet, M = P.mix, r = hourly(w, { ...p, shares: Object.fromEntries(Object.keys(w.D.row('planet_types', p.type).out).map(g => [g, 1])), refine: {} }), n = Object.keys(r.ore).length, food = clamp(Math.ceil(r.eats * M.food_margin / (r.ore.food * n) * 100), M.food_least, M.food_most);
  const ask: Record<string, number> = {}; for (const g of w.D.rows('goods')) if (g.becomes && r.ore[g.id]) ask[g.id] = Math.max(0, want[g.becomes] ?? 0) / r.ore[g.id]; const all = Object.values(ask).reduce((a, b) => a + b, 0) || 1, out: Record<string, number> = { food };
  for (const g of Object.keys(ask)) out[g] = Math.max(M.least, Math.round((100 - food) * ask[g] / all)); return out;
}
/** What the works and the building queue still want, less what is in store, and a little over. */
export function wanted(w: World, p: Rec): Record<string, number> {
  const pr = projectOf(w, p.id), s = pr ? null : nextStep(w, p), out: Record<string, number> = w.D.bill(w.D.rules.planet.mix.spare * size(w, p)), add = (b: Record<string, number>) => { for (const [g, n] of Object.entries(b)) out[g] = (out[g] ?? 0) + n; };
  if (pr) for (const [g, n] of Object.entries(pr.needs as Record<string, number>)) add({ [g]: Math.max(0, n - (pr.got[g] ?? 0)) }); const joint = !pr && p.feed && p.company && projectOf(w, 'works:' + p.company); if (joint && joint.point === p.point) for (const [g, n] of Object.entries(joint.needs as Record<string, number>)) add({ [g]: Math.max(0, n - (joint.got[g] ?? 0)) }); // a world that feeds the works digs for them if (s) add(w.D.bill(s.materials)); for (const q of p.queue) if (!q.job) add(work(w, p, w.D.row('buildings', q.row)).bill);
  for (const g of Object.keys(out)) out[g] = Math.max(0, out[g] - (p.stock[g] ?? 0)); return Object.values(out).some(n => n > 0) ? out : w.D.bill(1000);
}
/** Where health, morale, unrest and crime are heading, and why. */
export function targets(w: World, p: Rec) {
  const e = effects(w, p), crowd = Math.max(0, p.pop / housing(w, p) - 0.85) * 100, hungry = p.hungry ? 1 : 0, sick = p.no_medicine ? 1 : 0, ill = p.disease ? 20 : 0, D = inForce(w, p);
  const health = clamp(62 + (e.health ?? 0) + (p.ration - 100) * 0.25 - (p.hours - 9) * 2.5 - crowd - hungry * 35 - sick * 14 - ill + D.health, 5, 98);
  const morale = clamp(66 + (e.morale ?? 0) + (p.ration - 100) * 0.3 - (p.hours - 9) * 5 - (p.tax - 10) * 1.6 - Math.max(0, p.policing - 50) * 0.5 - crowd * 0.4 - hungry * 40 - (p.disease ? 10 : 0) + (p.mood ?? 0) + D.morale, 3, 98);
  const crime = clamp(12 + p.pop / 14 + crowd * 0.5 - p.policing * 0.35 - (e.order ?? 0) + (morale < 40 ? 12 : 0) + D.crime, 0, 95), unrest = clamp(78 - morale + crime * 0.25 - Math.min(20, p.policing * 0.12) + (p.captured_until > w.now() ? 25 : 0) + (p.npc_kind === 'prison' ? 40 : 0) + D.unrest, 0, 98);
  return { health, morale, crime, unrest, crowd };
}
export function settle(w: World, p: Rec, to = w.now()) {
  if (!p.settled_at || p.status === 'npc' || p.status === 'free') return; const P = w.D.rules.planet;
  while (p.settled_at < to) {
    const turn = Math.min(...(p.decrees ?? []).flatMap((d: any) => [d.turn, d.end]).filter((t: number) => t > p.settled_at), Infinity), dt = Math.min(P.settle_step_hours * HOUR, to - p.settled_at, turn - p.settled_at), h = dt / HOUR, d = dt / DAY, r = hourly(w, p), T0 = targets(w, p), S = p.stock; bank(w, p, r, h); p.settled_at += dt;
    const eat = r.eats * h, cure = r.cures * h; p.hungry = (S.food ?? 0) < eat; S.food = Math.max(0, (S.food ?? 0) - eat); p.no_medicine = (S.medicine ?? 0) < cure; S.medicine = Math.max(0, (S.medicine ?? 0) - cure); p.till = (p.till ?? 0) + r.tax * h;
    const T = T0, go = 1 - Math.exp(-d / 3.5); for (const k of ['health', 'morale', 'crime', 'unrest'] as const) p[k] += (T[k] - p[k]) * go;
    const grow = !p.hungry && p.health > 45 && p.pop < housing(w, p) ? P.growth_per_day * w.D.row('planet_types', p.type).growth * (1 + r.growth) * clamp((p.health - 40) / 40, 0.2, 1) : p.hungry || p.health < 30 ? -P.shrink_per_day : 0; p.pop = clamp(grow > 0 ? Math.min(housing(w, p), p.pop * (1 + grow * d)) : p.pop * (1 + grow * d), 5, 5000);
  }
}
/** A governor always has something to probe and somewhere to put an outpost. A system too empty for that turns out to have a belt or two nobody had charted. */
export function survey(w: World, p: Rec) {
  const pt = w.get('point', p.point)!, open = () => pt.bodies.some((b: any) => b.kind !== 'moon' && !w.find('planet', x => x.claims?.some((c: any) => c.id === b.id)));
  while (pt.bodies.length < w.D.rules.planet.least_bodies || !open()) { const a = w.weighted(w.D.t.bodies.asteroids as any[]), n = pt.bodies.length; pt.bodies.push({ id: `${pt.id}/b${n}`, kind: 'belt', cls: a.id, name: `${a.name} ${n + 1}`, rich: 1 + w.int(0, 8) / 10, of: null }); w.rewrite(pt.id); }
}
/** What the first governor of a young world lands with. A world gets it once, however often it changes hands. */
export function supply(w: World, p: Rec): boolean { if (p.supplied || p.tier > 1) return false; p.supplied = true; for (const [g, n] of Object.entries(w.D.bill(w.D.rules.planet.landing_materials))) p.stock[g] = (p.stock[g] ?? 0) + n; return true; }
export function colonize(w: World, p: Rec, o: { owner?: Rec | null; company?: string | null; origin: string; gov: string; status?: string }): Rec {
  const P = w.D.rules.planet, t = w.D.row('planet_types', p.type), landing = !p.settled_at;
  Object.assign(p, { status: o.status ?? 'owned', owner: o.owner?.id ?? null, company: o.company ?? null, origin: o.origin, gov: o.gov, settled_at: p.settled_at ?? w.now(), tier: p.tier || 1 });
  p.buildings ??= { mine: 1, factory: 1 }; p.refine ??= { metals: 85, silicates: 85, volatiles: 85, rares: 85 };
  for (const [k, v] of Object.entries({ ration: 100, hours: 9, policing: 30, tax: 10, send: 60, health: 65, morale: 66, unrest: 14, crime: 14, troops: 40, till: 0, queue: [], probed: [], claims: [], shield: 100 })) p[k] ??= v; if (landing) p.pop = Math.min(p.pop, housing(w, p)); if (landing) p.stock = { ...P.start_stock }; if (o.owner) supply(w, p); p.shares ??= balance(w, p);
  p.policy ??= { food: { buy: true, upto: 6000 }, medicine: { buy: true, upto: 800 } };
  if (o.gov === 'republic' && !p.quota) newQuota(w, p); if (o.owner) { o.owner.planet = p.id; survey(w, p); } return p;
}
export function freeWorlds(w: World, type?: string): Rec[] {
  const held = new Set(w.where('station', s => s.owner || (s.company && !s.npc)).map(s => s.point)), taken = new Set(w.where('invite_code', i => !i.used && i.place).map(i => i.place)); return w.where('planet', p => p.status === 'free' && !w.find('station',s=>s.point===p.point&&s.sponsor) && !held.has(p.point) && !taken.has(p.id) && (!type || p.type === type));
}
starters.set('planet', (w, me, a) => {
  if (!['republic', 'independent'].includes(a.gov)) refuse('Choose a Republic colony or an independent one.'); w.D.row('planet_types', String(a.type)); const list = freeWorlds(w, String(a.type)); if (!list.length) refuse('No free world of that kind is left. Pick another kind.');
  const near = w.where('station', s => s.kind === 'republic').map(s => distances(w, s.point)), far = (p: Rec) => Math.min(...near.map(d => d.get(p.point) ?? 99)), busy = (p: Rec) => w.where('planet', x => x.point === p.point && x.owner).length;
  // A system with no port in it comes first, so the company can later put its own station there.
  const port = (p: Rec) => Number(!!w.find('station', s => s.point === p.point && s.npc)), best = list.filter(p => port(p) === 0 && busy(p) === 0); const p = (best.length ? best : list).sort((x, y) => port(x) - port(y) || busy(x) - busy(y) || far(x) - far(y))[Math.min((best.length || list.length) - 1, w.int(0, 2))]; colonize(w, p, { owner: me, origin: 'founded_by_player', gov: a.gov }); settled(w, me, p);
});
export function settled(w: World, me: Rec, p: Rec) { me.known[p.point] = 1; me.known[w.U.earth] = 1; for (const r of w.all('route')) for (const x of r.points) me.known[x] = 1; if (!me.started) { me.started = true; earn(w, me, w.D.rules.money.start_credits * 0.6, 'Starting money'); } news(w, `${p.name} has new people in charge.`, p.point, 'building'); }
startExtras.push(w => { const left = new Map<string, number>(); for (const p of freeWorlds(w)) left.set(p.type, (left.get(p.type) ?? 0) + 1); return { free_worlds: Object.fromEntries(left) }; });

export const myWorld = (w: World, me: Rec): Rec => { const p = planetOf(w, me) ?? refuse('You have no planet.'); settle(w, p); return p; };
order('collect', (w, me) => { const p = myWorld(w, me), n = Math.floor(p.till); if (n < 1) refuse('Nothing in the till yet.'); p.till -= n; earn(w, me, n, `Taxes from ${p.name}`); xp(w, me, 'people', p.id); w.emit('collected', { player: me, planet: p }); return `Collected ${cr(n)} in taxes.`; });
order('people', (w, me, a) => { const p = myWorld(w, me), was = p.ration * 2 - p.hours * 12; setPeople(p, a); const now = p.ration * 2 - p.hours * 12; if (now < was - 30) align(w, me, -3); if (now > was + 30 && me.alignment < 400) align(w, me, 1); xp(w, me, 'people', 'set' + p.id, 0.6); return 'Orders given. People take a few days to feel it.'; });
const num = (v: any, a: number, b: number, d: number) => (Number.isFinite(Number(v)) ? clamp(Math.round(Number(v)), a, b) : d);
export function setPeople(p: Rec, a: any) { p.ration = num(a.ration, 40, 150, p.ration); p.hours = num(a.hours, 5, 14, p.hours); p.policing = num(a.policing, 0, 100, p.policing); p.tax = num(a.tax, 0, 30, p.tax); }
order('mix', (w, me, a) => { const p = myWorld(w, me); for (const g of Object.keys(p.shares)) p.shares[g] = num(a[g], 0, 100, p.shares[g]); if (!Object.values(p.shares).some((x: any) => x > 0)) refuse('Somebody has to dig something.'); for (const g of Object.keys(p.refine)) p.refine[g] = num(a['r_' + g], 0, 100, p.refine[g]); p.send = num(a.send, 0, 100, p.send); return 'The crews have their orders.'; });
order('mix_auto', (w, me) => { const p = myWorld(w, me); Object.assign(p.shares, balance(w, p, wanted(w, p))); return 'The crews are digging for what you are short of.'; });
order('make', (w, me, a) => {
  const p = myWorld(w, me), g = w.D.good(String(a.good)); if (!g.becomes) refuse('That is not an ore.'); if (!built(p, 'factory')) refuse('You need a factory first.'); const q = wholeNumber(a.qty), rate = effects(w, p).factory * w.D.rules.planet.base_ore_per_hour * size(w, p);
  if ((p.stock[g.id] ?? 0) < q) refuse(`There are only ${Math.floor(p.stock[g.id] ?? 0)} in store.`); if (w.where('job', j => j.kind === 'make' && j.planet === p.id).length >= 3) refuse('The factories already have three batches waiting.'); p.stock[g.id] -= q;
  const last = Math.max(w.now(), ...w.where('job', j => j.kind === 'make' && j.planet === p.id).map(j => j.ends_at)); w.job('make', last + Math.max(MIN, q / rate * HOUR), { planet: p.id, player: me.id, good: g.becomes, qty: Math.floor(q / w.D.rules.planet.ore_per_material), title: `Making ${w.D.good(g.becomes).name.toLowerCase()} on ${p.name}` }); return `The factories will turn ${q} ${g.name.toLowerCase()} into ${Math.floor(q / 2)} ${w.D.good(g.becomes).name.toLowerCase()}.`;
});
onJob('make', (w, j) => { const p = w.get('planet', j.planet); if (!p) return; settle(w, p); p.stock[j.good] = (p.stock[j.good] ?? 0) + j.qty; const me = w.get('player', j.player); if (me) xp(w, me, 'make', j.good); w.emit('made', { player: me, planet: p, good: j.good, qty: j.qty }); });

// ---- building: one at a time, the rest wait their turn. Materials are taken when work starts.
export function canBuild(w: World, p: Rec, b: Rec, me?: Rec): string | null {
  const have = built(p, b.id) + p.queue.filter((q: any) => q.row === b.id).length, max = b.max ?? (b.max_per_tier ? b.max_per_tier * p.tier : 99); if (p.tier < b.tier) return `Needs tier ${b.tier}`; if (me && b.level && level(w, me) < b.level) return `Needs level ${b.level}`; if (have >= max) return `No more than ${max} at tier ${p.tier}`;
  if (b.needs) { const free = p.claims.filter((c: any) => c.kind === b.needs).length - have; if (free <= 0) return b.needs === 'moon' ? 'Claim a moon first' : 'Claim a belt or giant first'; } return null;
}
order('build', (w, me, a) => {
  const p = myWorld(w, me), b = w.D.row('buildings', String(a.id)), no = canBuild(w, p, b, me); if (no) refuse(no + '.'); if (p.queue.length >= w.D.rules.planet.queue_max) refuse('The building queue is full.'); p.queue.push({ row: b.id, by: me.id }); nextBuild(w, p);
  const q = p.queue[p.queue.length - 1]; return { msg: q.job ? `${b.name}: work has started. ${span(w.get('job', q.job)!.ends_at - w.now())}.` : `${b.name} is in the queue. ${q.waits ? q.waits + '. Your factory makes them, or a captain can bring them' : 'It starts when the work before it is done'}.`, clip: built(p, b.id) || p.queue.some((x: any) => x !== q && x.row === b.id) ? undefined : { event: 'build', seat: 'planet' } };
});
order('unbuild', (w, me, a) => { const p = myWorld(w, me), q = p.queue[Number(a.i)]; if (!q) refuse('That is not in the queue.'); if (q.job) { w.drop('job', q.job); for (const [g, n] of Object.entries(q.paid ?? {})) p.stock[g] = (p.stock[g] ?? 0) + Math.floor((n as number) * 0.5); } p.queue.splice(Number(a.i), 1); nextBuild(w, p); return 'Cancelled. Half the materials came back.'; });
order('build_first', (w, me, a) => { const p = myWorld(w, me), i = Number(a.i); if (!p.queue[i] || p.queue[i].job) refuse('That cannot move.'); const [q] = p.queue.splice(i, 1); p.queue.splice(p.queue[0]?.job ? 1 : 0, 0, q); nextBuild(w, p); return 'Moved to the front.'; });
/** Comes back the moment the factories should have made what is missing, so nothing waits for the turn of the hour. Each want is [amount, made each hour]. */
function lookAgain(w: World, p: Rec, wants: [number, number][]) {
  const hours = Math.max(...wants.map(([n, rate]) => (rate > 0 ? n / rate : Infinity))); if (!(hours < 1)) return; const t = Math.ceil(w.now() + Math.max(2000, hours * HOUR + 1000)), j = w.get('job', p.look); if (j) { if (t < j.ends_at) w.retime(j, t); } else p.look = w.job('look', t, { planet: p.id }).id;
}
onJob('look', (w, j) => { const p = w.get('planet', j.planet); if (!p) return; p.look = null; settle(w, p); if (p.queue.length && !p.queue[0].job) nextBuild(w, p); const pr = projectOf(w, p.id); if (pr && !pr.job) tryFinish(w, pr); });
on('works_short', (w, { project: pr }) => { const p = pr.kind === 'planet' && w.get('planet', pr.planet); if (!p || !p.settled_at) return; const made = hourly(w, p).made; if (!pr.told && p.owner) { pr.told = true; alert(w, p.owner, `The crews on ${p.name} are done and wait for material. Put in what you have.`, { kind: 'warn', screen: 'planet' }); } lookAgain(w, p, Object.keys(pr.needs).filter(g => pr.needs[g] - (pr.got[g] ?? 0) > 1e-6).map(g => [pr.needs[g] - (pr.got[g] ?? 0), (made[g] ?? 0) * p.send / 100])); });
/** A step that only waited for its governor's level ends the moment the level comes, not at the turn of the hour. */
on('level_up', (w, { player }) => { for (const pr of w.where('project', x => x.kind === 'planet' && x.owner === player && !x.job)) tryFinish(w, pr); });
export function nextBuild(w: World, p: Rec) {
  const q = p.queue[0]; if (!q || q.job || p.autopilot) return; const b = w.D.row('buildings', q.row), { bill, ms } = work(w, p, b), short = Object.entries(bill).filter(([g, n]) => (p.stock[g] ?? 0) < n);
  if (short.length) { const pr = projectOf(w, p.id), made = hourly(w, p).made; lookAgain(w, p, short.map(([g, n]) => [n - (p.stock[g] ?? 0), (made[g] ?? 0) * (pr && pr.needs[g] > (pr.got[g] ?? 0) ? 1 - p.send / 100 : 1)])); q.waits = 'Waiting for ' + short.map(([g, n]) => `${Math.ceil(n - (p.stock[g] ?? 0))} ${w.D.good(g).name.toLowerCase()}`).join(', '); return; }
  for (const [g, n] of Object.entries(bill)) p.stock[g] -= n; q.paid = bill; q.waits = null; q.job = w.job('build', w.now() + ms, { planet: p.id, player: p.owner, row: b.id, title: `${b.name} on ${p.name}` }).id;
}
onJob('build', (w, j) => {
  const p = w.get('planet', j.planet); if (!p) return; settle(w, p); p.queue = p.queue.filter((q: any) => q.job !== j.id); p.buildings[j.row] = built(p, j.row) + 1; const me = w.get('player', p.owner), b = w.D.row('buildings', j.row);
  if (me) { xp(w, me, 'build', j.row, clamp(b.materials / 500, 0.6, 2)); alert(w, me.id, `${b.name} finished on ${p.name}.`, { kind: 'good', screen: 'industry' }); } w.emit('built', { player: me, planet: p, row: j.row }); nextBuild(w, p);
});
on('hour', w => { for (const p of w.where('planet', p => p.settled_at && p.status !== 'npc')) { settle(w, p); if (p.queue.length && !p.queue[0].job) nextBuild(w, p); if (p.disease && p.disease < w.now()) p.disease = 0; if (p.boost && p.boost_until < w.now()) p.boost = 1; if (p.mood && p.mood_until < w.now()) p.mood = 0; } });

// ---- the next tier
export function nextStep(w: World, p: Rec): Rec | undefined { return w.D.t.tiers.steps.find((s: any) => s.kind === 'planet' && s.to === p.tier + 1); }
order('tier_start', (w, me) => { const p = myWorld(w, me), s = nextStep(w, p) ?? refuse('One world cannot go further than Type I. Beyond that takes a company and a whole system.'); if (level(w, me) < s.to - 1) refuse(`You need to be level ${s.to - 1} to start that.`); if (p.autopilot) refuse('The colony is on autopilot.'); begin(w, s, { place: p.id, owner: me.id, company: p.company, planet: p.id, title: `${p.name}: ${s.name}` }); return `Begun. ${span(s.days * DAY)} of work at the normal pace, and ${s.materials.toLocaleString('en-US')} materials.`; });
order('tier_deliver', (w, me) => { const p = myWorld(w, me), pr = projectOf(w, p.id) ?? refuse('No step is under way.'), keep: Record<string, number> = {}; for (const q of p.queue) if (!q.job) for (const [g, n] of Object.entries(work(w, p, w.D.row('buildings', q.row)).bill)) keep[g] = (keep[g] ?? 0) + n; const free = Object.fromEntries(Object.entries(p.stock as Record<string, number>).map(([g, n]) => [g, Math.max(0, n - (keep[g] ?? 0))])), out = deliver(w, pr, p.stock, me, free), n = Object.values(out).reduce((a, b) => a + b, 0); if (!n) refuse(missing(pr) ? Object.keys(keep).length ? 'What is in store is promised to the building queue.' : 'There is nothing in store that it needs.' : 'It has all the materials it needs.'); xp(w, me, 'deliver', pr.id, clamp(n / 500, 0.2, 1)); return `${Math.ceil(n).toLocaleString('en-US')} materials went into the works.${Object.keys(keep).length ? ' What the building queue needs was kept back.' : ''}`; });

// ---- selling, people, probes, sides
order('policy', (w, me, a) => {
  const p = 'policyOf' in a ? refuse('No.') : planetOf(w, me) ?? w.get('station', me.station) ?? refuse('You have nowhere to trade from.'), g = w.D.good(String(a.good)).id, price = a.price ? wholeNumber(a.price, 'price', 100000) : 0;
  p.policy ??= {}; p.policy[g] = { sell: a.mode === 'sell' || a.mode === 'both', buy: a.mode === 'buy' || a.mode === 'both', keep: num(a.keep, 0, 1e7, 0), upto: num(a.upto, 0, 1e7, 0), price }; return `${w.D.good(g).name}: set.`;
});
order('recruit', (w, me, a) => { const p = myWorld(w, me), n = wholeNumber(a.qty, 'troops'); if (p.troops + n > troopCap(w, p)) refuse(`Barracks hold ${troopCap(w, p)}.`); if (n / 1000 > p.pop * 0.05) refuse('Not that many will sign up at once.'); spend(w, me, n * 12, `Recruited ${n} troops`); p.troops += n; p.pop -= n / 1000; return `${n} new troops.`; });
order('name_planet', (w, me, a) => { const n = String(a.name ?? '').trim().slice(0, 28); if (n.length < 2) refuse('Give it a longer name.'); myWorld(w, me).name = n; return 'The charts are being redrawn.'; });
order('probe', (w, me, a) => { const p = myWorld(w, me); if (p.tier < 3) refuse('Probes open at tier 3.'); const b = w.get('point', p.point)!.bodies.find((b: any) => b.id === a.body) ?? refuse('There is no such body.'); if (p.probed.includes(b.id)) refuse('Already probed.'); if ((p.stock.circuitry ?? 0) < 20) refuse('A probe takes 20 circuitry.'); p.stock.circuitry -= 20; w.job('probe', w.now() + 2 * HOUR, { planet: p.id, player: me.id, body: b.id, title: 'Probe under way' }); return 'Probe launched. Two hours.'; });
onJob('probe', (w, j) => { const p = w.get('planet', j.planet); if (!p || p.probed.includes(j.body)) return; p.probed.push(j.body); const me = w.get('player', j.player), b = w.get('point', p.point)!.bodies.find((b: any) => b.id === j.body); if (me) { xp(w, me, 'probe', j.body); alert(w, me.id, `Probe reports: ${b.name}.`, { kind: 'good', screen: 'survey' }); w.emit('probed', { player: me, planet: p }); } });
order('claim', (w, me, a) => { const p = myWorld(w, me), b = w.get('point', p.point)!.bodies.find((b: any) => b.id === a.body) ?? refuse('There is no such body.'); if (!p.probed.includes(b.id)) refuse('Probe it first.'); if (w.find('planet', x => x.claims?.some((c: any) => c.id === b.id))) refuse('Somebody already holds that.'); const own = b.kind === 'moon' && b.of === p.id; if (b.kind === 'moon' && !own) refuse('That moon belongs to another world.'); if (!own && p.tier < 4) refuse('Going past your own moons opens at Geothermal, tier 4.'); p.claims.push({ id: b.id, kind: own ? 'moon' : 'outpost' }); w.emit('claimed', { player: me, planet: p, own }); return `${b.name} is yours to build on.`; });
order('switch_world', (w, me, a) => { const p = w.need('planet', a.id, 'planet'); if (p.owner !== me.id) refuse('That is not yours.'); me.planet = p.id; return `You are looking after ${p.name}.`; });
/** Worlds a governor may settle next: in the home system, or close by when nothing at home is free. */
export function inReach(w: World, from: Rec): Rec[] { const open = (p: Rec) => p.status === 'free' || p.status === 'caretaker', home = w.where('planet', p => p.point === from.point && open(p)); if (home.length) return home; const d = distances(w, from.point); return freeWorlds(w).filter(p => (d.get(p.point) ?? 99) <= w.D.t.levels.second_world_jumps).sort((a, b) => d.get(a.point)! - d.get(b.point)!).slice(0, 6); }
order('second_world', (w, me, a) => { const L = w.D.t.levels.second_world_level; if (level(w, me) < L) refuse(`A second world opens at level ${L}.`); const from = myWorld(w, me), p = w.need('planet', a.id, 'planet'); if (p.status !== 'free' && p.status !== 'caretaker') refuse('That world is not free.'); if(p.sponsor&&p.sponsor!==me.id&&(!p.company||p.company!==company(w,me)?.id))refuse(w.D.t.charter.taken); if (!inReach(w, from).includes(p)) refuse('Pick a world in your own system. If none is free there, the nearest systems will do.'); if (w.where('planet', x => x.owner === me.id).length >= (w.D.t.levels.rows[level(w, me) - 1].worlds ?? 1)) refuse('You already hold as many worlds as your level allows.'); const bill = w.D.bill(8000); for (const [g, n] of Object.entries(bill)) { if ((from.stock[g] ?? 0) < n) refuse(`That takes 8,000 materials from ${from.name}; it is short of ${w.D.good(g).name.toLowerCase()}.`); } for (const [g, n] of Object.entries(bill)) from.stock[g] -= n; colonize(w, p, { owner: me, company: company(w, me)?.id ?? null, origin: 'founded_by_player', gov: from.gov }); p.sponsor=null;me.planet = from.id; w.emit('second_world', { player: me }); return `${p.name} is settled.`; });
order('leave_republic', (w, me) => { const p = myWorld(w, me); if (p.gov !== 'republic') refuse('You are already independent.'); if (p.leaving) refuse('Notice has been given.'); const t = w.now() + w.D.rules.planet.leave_notice_days * DAY; p.leaving = w.job('leave_republic', t, { planet: p.id, player: me.id, title: `${p.name} leaves the Republic` }).id; return 'Notice given. Thirty days. The Republic will take back its gear, and it will not be friendly for a while.'; });
onJob('leave_republic', (w, j) => { const p = w.get('planet', j.planet); if (!p || p.gov !== 'republic') return; p.gov = 'independent'; p.leaving = null; p.quota = null; p.republic_angry_until = w.now() + w.D.rules.planet.leave_raid_days * DAY; const me = w.get('player', p.owner); if (me) { recallGear(w, me); alert(w, me.id, `${p.name} is independent.`, { screen: 'planet' }); } news(w, `${p.name} has left the Republic.`, p.point, 'politics'); });
order('join_republic', (w, me) => { const p = myWorld(w, me), P = w.D.rules.planet; if (p.gov === 'republic') refuse('You are already in the Republic.'); if (me.trust < P.join_trust) refuse(`They want trust of ${P.join_trust}; yours is ${Math.round(me.trust)}.`); if (me.alignment <= 0) refuse('They want better manners first: alignment above zero.'); if (!p.trial) { p.trial = { need: P.join_quotas, met: 0 }; newQuota(w, p); return 'They want two months of voluntary quota first. The first one is on your planet screen.'; } return refuse(`Voluntary quotas met so far: ${p.trial.met} of ${p.trial.need}.`); });

// ---- quotas
export function newQuota(w: World, p: Rec) { const P = w.D.rules.planet, t = w.D.row('planet_types', p.type), best = Object.keys(t.out).filter(g => g !== 'food').sort((a, b) => t.out[b] - t.out[a]).slice(0, 2), good = w.pick(best); p.quota = { good, need: Math.round(P.base_ore_per_hour * P.tier_growth ** (p.tier - 1) * 24 * P.quota_days * P.quota_share * 0.35), given: 0, due_at: w.now() + P.quota_days * DAY }; w.job('quota', p.quota.due_at, { planet: p.id, player: p.owner, title: `Quota due on ${p.name}` }); }
order('quota_give', (w, me) => { const p = myWorld(w, me), q = p.quota ?? refuse('No quota is due.'), n = Math.floor(Math.min(q.need - q.given, p.stock[q.good] ?? 0)); if (n < 1) refuse(q.given >= q.need ? 'This month is already met.' : `There is no ${w.D.good(q.good).name.toLowerCase()} in store.`); p.stock[q.good] -= n; q.given += n; if (q.given >= q.need) { trust(w, me, 2); align(w, me, 4); xp(w, me, 'deliver', 'quota'); w.emit('quota_met', { player: me, planet: p }); return 'Quota met. The Republic will remember it.'; } return `${n} loaded for the Republic. ${q.need - q.given} to go.`; });
onJob('quota', (w, j) => {
  const p = w.get('planet', j.planet); if (!p?.quota || p.quota.due_at !== j.ends_at) return; const me = w.get('player', p.owner), q = p.quota, short = q.need - q.given;
  if (p.trial) { if (short <= 0) p.trial.met++; if (p.trial.met >= p.trial.need) { p.trial = null; p.gov = 'republic'; if (me) alert(w, me.id, `${p.name} is now a Republic colony.`, { kind: 'good', screen: 'planet' }); } }
  else if (short > 0 && me && p.gov === 'republic') { const fine = Math.round(short * w.D.good(q.good).price * w.D.rules.planet.quota_fine_share); w.emit('fine', { player: me, amount: fine, why: 'A missed quota' }); }
  if (p.gov === 'republic' || p.trial) newQuota(w, p); else p.quota = null;
});
on('fine', (w, { player: me, amount, why }) => { if (me.credits >= amount) spend(w, me, amount, `Republic fine: ${why}`); else { me.debts ??= {}; me.debts.republic = (me.debts.republic ?? 0) + amount; } alert(w, me.id, `Republic fine of ${cr(amount)}: ${why.toLowerCase()}.`, { kind: 'warn', screen: 'record' }); });
export { stepRow, HOUR };
