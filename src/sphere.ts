// The end of the climb: joint works for a company's system, the five sphere stages, the paid attack and the win (spec 6.2, 13).
import { World, refuse, clamp, on, onJob, DAY, HOUR, type Rec } from './world.ts';
import { order, earn, spend, cr, xp, level, alert, alertCompany, company, idle, mates, news, shipOf, planetOf, stationOf, cue, pointName, trust } from './people.ts';
import { begin, projectOf, deliver, missing, stepRow, burn, yardRoom, finishers, tryFinish, tierName } from './project.ts';
import { mine_ } from './company.ts';
import { has } from './station.ts';
import { settle } from './planet.ts';
import { shipStats, addCargo, room } from './ship.ts';
import { locks } from './screens.ts';
import { placeGuns, placeLevel } from './fight.ts';
import { wreck } from './siege.ts';

const S = (w: World) => w.D.rules.sphere;
export const worksId = (c: Rec) => 'works:' + c.id;
export const worksOf = (w: World, c: Rec | undefined): Rec | undefined => c && projectOf(w, worksId(c));
/** Who may know about the sphere: members once their system has reached tier 7, and anybody who has taken work on somebody else's. */
export const knows = (w: World, me: Rec) => (company(w, me)?.tier ?? 0) >= S(w).known_tier || !!me.sphere_seen;
locks.set('sphere', knows);
const worksScreen = (c: Rec, w: World) => ((c.tier ?? 0) >= S(w).known_tier ? 'dyson' : 'company');
const active = (w: World, c: Rec) => mates(w, c.id).filter(m => idle(w, m) < S(w).active_days * DAY);
/** The system a company builds in: where it holds a main station above a world of tier 6. */
export function homeSystem(w: World, c: Rec): { station: Rec; planet: Rec } | null {
  const all = w.where('station', s => s.company === c.id && !!s.main && w.get('point', s.point)?.kind === 'system').flatMap(station => w.where('planet', p => p.company === c.id && p.point === station.point && p.status !== 'ruin').map(planet => ({ station, planet })));
  return all.sort((a, b) => Number(b.station.id === c.home) - Number(a.station.id === c.home) || b.planet.tier - a.planet.tier)[0] ?? null;
}
export const nextWorks = (w: World, c: Rec): Rec | undefined => { const st = w.D.t.tiers.steps, t = Math.max(6, c.tier ?? 0); return t < 8 ? st.find((s: any) => s.kind === 'system' && s.to === t + 1) : (c.stages ?? 0) < S(w).stages ? st.find((s: any) => s.kind === 'sphere' && s.to === (c.stages ?? 0) + 1) : undefined; };
/** Everything the next step still wants. Empty means it can begin. Each line is [done, words]. */
export function wants(w: World, c: Rec, s: Rec): [boolean, string][] {
  const h = homeSystem(w, c), act = active(w, c), top = Math.max(0, ...act.map(m => level(w, m))), out: [boolean, string][] = [[!!h, 'A main station of the company above one of its own worlds (a captain can build one there)']];
  if (s.kind === 'system') { out.push([(h?.planet.tier ?? 0) >= 6, 'That world at tier 6, Type I'], [top >= s.to - 1, `An active member at level ${s.to - 1}`]); return out; }
  out.push([(c.tier ?? 0) >= S(w).first_system_tier, `The system at tier ${S(w).first_system_tier}`], [!!h && has(h.station, 'sphere_assembly'), 'A Sphere Assembly module on the main station']); for (const r of S(w).roles_needed) out.push([act.some(m => m.role === r || (r === 'captain' && m.role === 'pirate')), `An active ${r}`]); return out;
}
order('works_start', (w, me) => {
  const { c } = mine_(w, me, true), s = nextWorks(w, c) ?? refuse('There is nothing left to build. You did it.'), no = wants(w, c, s).filter(x => !x[0]); if (worksOf(w, c)) refuse('A step is already under way.'); if (no.length) refuse(`Still missing: ${no.map(x => x[1][0].toLowerCase() + x[1].slice(1)).join('; ')}.`); startStep(w, c, s); return { msg: `Begun: ${s.name}. It wants ${s.materials.toLocaleString('en-US')} materials, and it is done when they are there.`, clip: s.kind === 'sphere' ? { event: 'sphere', stage: s.to } : { event: 'build' }, open: worksScreen(c, w) };
});
export function startStep(w: World, c: Rec, s: Rec): Rec {
  const h = homeSystem(w, c)!; c.home = h.station.id; const p = begin(w, s, { place: worksId(c), company: c.id, title: `${c.name}: ${s.name}`, point: h.station.point }); p.place_station = h.station.id; for (const m of mates(w, c.id)) alert(w, m.id, `${s.name} has begun at ${pointName(w, h.station.point)}. Bring materials.`, { kind: 'good', screen: worksScreen(c, w) });
  if (s.kind === 'sphere') { news(w, s.to === 1 ? `${c.name} has begun building a sphere around the star at ${pointName(w, h.station.point)}.` : `${c.name} has begun stage ${s.to} of its sphere: ${s.name}.`, h.station.point, 'sphere'); w.emit('sphere_stage_start', { project: p, company: c, stage: s.to }); } return p;
}
/** Anybody who stands at the works with something useful may hand it over, member or not. */
order('works_give', (w, me, a) => {
  const c = a.company ? w.need('company', a.company, 'company') : company(w, me) ?? refuse('You are not in a company.'); if (c.id !== company(w, me)?.id && !knows(w, me)) refuse('You have no work there.'); const p = worksOf(w, c) ?? refuse('Nothing is being built there.'), s = shipOf(w, me), h = planetOf(w, me) ?? stationOf(w, me); let from: Record<string, number>;
  if (me.seat === 'ship') { if (!s) refuse('You have no ship.'); if (s!.docked !== p.place_station) refuse(`Dock at ${w.get('station', p.place_station)?.name ?? 'the main station'} first.`); from = s!.cargo; } else { if (!h || h.point !== p.point) refuse('Your place is in another system. A captain has to carry it.'); if (h!.settled_at) settle(w, h!); from = h!.stock; }
  const out = deliver(w, p, from, me), n = Object.values(out).reduce((x, y) => x + y, 0); if (s) for (const g of Object.keys(out)) { if (!(s.cargo[g] > 0)) { delete s.cargo[g]; delete s.cost[g]; } if (s.stolen?.[g]) { s.stolen[g] = Math.min(s.stolen[g], s.cargo[g] ?? 0); if (!s.stolen[g]) delete s.stolen[g]; } } if (!n) refuse(missing(p) && yardRoom(w, p) < 2 ? 'The yard has all it can place for now. Try again in an hour.' : missing(p) ? 'You have nothing it needs.' : 'It has all the materials it needs. The crews are putting it together.'); xp(w, me, 'deliver', p.id, clamp(n / 2000, 0.3, 1.5)); return `${n.toLocaleString('en-US')} materials went into the works.`;
});
order('works_feed', (w, me, a) => { const p = planetOf(w, me) ?? refuse('You have no planet.'); p.feed = !!a.on; return p.feed ? 'Everything the works can use goes there each hour, above what you keep for sale.' : 'The works will wait for you to send things by hand.'; });
on('hour', w => { for (const p of w.where('planet', p => p.feed && p.owner && p.company)) { const c = w.get('company', p.company), pr = worksOf(w, c); if (!pr || pr.point !== p.point) continue; settle(w, p); const want = Object.fromEntries(Object.keys(pr.needs).map(g => [g, Math.max(0, Math.floor((p.stock[g] ?? 0) - (p.policy?.[g]?.keep ?? 0)))])); deliver(w, pr, p.stock, w.get('player', p.owner)!, want); } });
order('works_ask', (w, me, a) => { const { c } = mine_(w, me, true), p = worksOf(w, c) ?? refuse('Nothing is being built.'), m = w.need('player', a.id, 'player'); if (company(w, m)?.id !== c.id) refuse('They are not in your company.'); const g = w.D.good(String(a.good)), q = Math.max(1, Math.round(Number(a.qty) || 0)); (p.asked ??= {})[m.id] = { good: g.id, qty: q }; alert(w, m.id, `${me.name} asks you to bring ${q.toLocaleString('en-US')} ${g.name.toLowerCase()} to the works.`, { kind: 'warn', screen: worksScreen(c, w) }); return `Asked. ${m.name} has been told.`; });
/** The last stage can swallow a world: 40% of its cost saved, and the world is gone for good. */
order('sacrifice', (w, me, a) => {
  const { c } = mine_(w, me, true), p = worksOf(w, c); if (!p || p.kind !== 'sphere' || stepRow(w, p.step).to !== S(w).stages) refuse('Only the last stage can use a world.'); if (p!.sacrificed) refuse('One world is enough.'); const x = w.need('planet', a.id, 'planet'); if (x.company !== c.id || x.status === 'ruin') refuse('That world is not yours to give.'); if (x.owner && x.owner !== me.id) refuse('Somebody still runs it. Take it back first.'); if (x.point === p!.point && x.id === homeSystem(w, c)?.planet.id) refuse('The station needs a world to stand above. Pick another.');
  p!.sacrificed = x.name; for (const g of Object.keys(p!.needs)) p!.needs[g] = Math.round(p!.needs[g] * (1 - S(w).sacrifice_saves)); news(w, `${c.name} has given up ${x.name} to finish its sphere. Nobody will live there again.`, x.point, 'sphere'); const lost = [...(c.lost ?? [])]; wreck(w, x, []); c.lost = lost; tryFinish(w, p!); return `${x.name} is gone. The stage needs ${Math.round(S(w).sacrifice_saves * 100)}% less.`;
});

finishers.set('system', (w, p) => { const c = w.get('company', p.company)!, s = stepRow(w, p.step), h = homeSystem(w, c), top = Math.max(0, ...active(w, c).map(m => level(w, m))); if (!h) return 'The works are ready, but the company no longer holds a main station above its own world.'; if (top < s.to) return `The works are ready, and wait for an active member to reach level ${s.to}.`; c.tier = s.to; news(w, `${c.name} has raised its system to tier ${s.to}, ${tierName(w, s.to)}.`, p.point, 'building'); for (const m of mates(w, c.id)) { xp(w, m, 'tier', c.id + s.to); alert(w, m.id, `The system is now tier ${s.to}, ${tierName(w, s.to)}.`, { kind: 'good', screen: 'dyson' }); cue(m, { event: 'tier' }); } return null; });
finishers.set('sphere', (w, p) => {
  const c = w.get('company', p.company)!, s = stepRow(w, p.step), h = homeSystem(w, c); if (!h || !has(h.station, 'sphere_assembly')) return 'The stage is ready, but there is no main station with a Sphere Assembly to finish it.'; c.stages = s.to; if (s.to === S(w).swarm_after_stage) c.tier = 9; const M = mates(w, c.id); for (const m of M) { xp(w, m, 'sphere', c.id + s.to); cue(m, { event: 'sphere', stage: s.to }); alert(w, m.id, `Stage ${s.to} is finished: ${s.name}.`, { kind: 'good', screen: 'dyson' }); } news(w, `${c.name} has finished stage ${s.to} of its sphere: ${s.name}.`, p.point, 'sphere'); if (s.to === S(w).stages) win(w, c, p); return null;
});
/** The universe goes on after a win. The winners are simply richer, stronger and easier to find. */
function win(w: World, c: Rec, p: Rec) { c.tier = 10; c.won = w.now(); const M = mates(w, c.id); for (const m of M) { m.sphere_done = true; m.stats.spheres = (m.stats.spheres ?? 0) + 1; alert(w, m.id, 'The light comes on. You built a sphere around a star.', { kind: 'good', screen: 'dyson' }); } news(w, `${c.name} has finished its sphere. The star at ${pointName(w, p.point)} belongs to somebody now.`, p.point, 'sphere'); w.emit('sphere_done', { players: M, company: c }); }
on('step_done', (w, { project: p }) => { for (const k of w.where('fund', f => f.company === p.company && f.state === 'open' && f.key === p.step)) refundAll(w, k); });

// ---- how close a company is to beginning (0 to 1)
export function readiness(w: World, c: Rec): number {
  const R = S(w).ready_share, st = w.D.t.tiers.steps.filter((s: any) => s.kind === 'system'), all = st.reduce((a: number, s: any) => a + s.materials, 0), p = worksOf(w, c); let got = st.filter((s: any) => s.to <= (c.tier ?? 0)).reduce((a: number, s: any) => a + s.materials, 0); if (p?.kind === 'system') got += Object.values(p.got as Record<string, number>).reduce((a, b) => a + b, 0);
  const h = homeSystem(w, c), act = active(w, c), roles = S(w).roles_needed, have = roles.filter((r: string) => act.some(m => m.role === r || (r === 'captain' && m.role === 'pirate'))).length; return Math.min(1, R.works * Math.min(1, got / all) + (h ? R.station : 0) + (h && has(h.station, 'sphere_assembly') ? R.assembly : 0) + R.roles * have / roles.length);
}
// ---- material going up in smoke
/** Everybody in the company sees it, and so do the ones who did it. size is shipment, stockpile or stage. */
export function boom(w: World, c: Rec, size: 'shipment' | 'stockpile' | 'stage', also: Rec[] = []) { for (const m of new Set([...mates(w, c.id), ...also])) cue(m, { event: 'boom', result: size }); }
/** Puts part of what was taken into the holds of the ones who took it. The rest burned. */
export function carryOff(w: World, lost: Record<string, number>, who: Rec[]): number { let n = 0; for (const me of who) { const s = shipOf(w, me); if (!s) continue; for (const g of Object.keys(lost).sort((a, b) => w.D.good(b).price - w.D.good(a).price)) { const q = Math.min(Math.floor(lost[g] * S(w).steal_share / who.length), room(w, s)); if (q > 0) { addCargo(s, g, q, 0, true); n += q; } } } return n; }
/** A raid won on a place beside the works reaches the yard as well. Losing the main station costs far more. */
on('raided', (w, { place, goal, players, victim, point, npc, defendingCompany }) => {
  if (goal === 'protection') return; // Ownership may already have changed in the siege result.
  const c = defendingCompany !== undefined ? w.get('company',defendingCompany) :
    w.get('company',place.company) ?? company(w,victim);
  const p = c && worksOf(w, c); if (!p || p.point !== point) return;
  const big = place.id === p.place_station && goal !== 'sack', lost = burn(w, p, big ? S(w).raid_burns_station : S(w).raid_burns, `${players?.length ? players.map((x: Rec) => x.name).join(' and ') : npc ?? 'Raiders'} at ${place.name}`), n = Math.round(Object.values(lost).reduce((a, b) => a + b, 0)); if (n < 1) return;
  const took = carryOff(w, lost, players ?? []); boom(w, c!, big ? 'stage' : 'stockpile', players ?? []); alertCompany(w, c!.id, `The raid on ${place.name} reached the yard. ${n.toLocaleString('en-US')} materials are gone.`, { kind: 'danger', screen: worksScreen(c!, w) }); for (const m of players ?? []) alert(w, m.id, `${n.toLocaleString('en-US')} materials went up at their works.${took ? ` You got away with ${took.toLocaleString('en-US')}.` : ''}`, { kind: 'good', screen: 'raid' });
});
// ---- the paid attack
/** Which attack can be bought on this company now: one before the start, and one for each stage. */
export function attackKey(w: World, c: Rec): { key: string; price: number } | null {
  if (c.won) return null; const p = worksOf(w, c), s = p ? stepRow(w, p.step) : nextWorks(w, c); if (!s) return null; const key = s.kind === 'sphere' && (p || (c.stages ?? 0) > 0) ? s.id : 'before'; if (key === 'before' && readiness(w, c) < S(w).readiness_for_attack) return null; if (key !== 'before' && !p) return null; return { key, price: Math.round(s.materials * S(w).material_value * S(w).attack_price_share) };
}
export const fundFor = (w: World, c: Rec, key: string) => w.find('fund', f => f.company === c.id && f.key === key);
order('pay_attack', (w, me, a) => {
  const c = w.need('company', a.id, 'company'); if (company(w, me)?.id === c.id) refuse('That is your own company.'); const k = attackKey(w, c) ?? refuse('There is nobody willing to take that job yet.'), f = fundFor(w, c, k.key) ?? w.add('fund', { company: c.id, key: k.key, price: k.price, paid: {}, state: 'open', made_at: w.now() }); if (f.state !== 'open') refuse('That job has been done once already. They will not go back until the next stage.');
  const have = Object.values(f.paid as Record<string, number>).reduce((x, y) => x + y, 0), n = Math.min(Math.round(Number(a.amount)), f.price - have); if (!(n >= 1)) refuse('Put some money in.'); spend(w, me, n, 'Paid to people with no names'); f.paid[me.id] = (f.paid[me.id] ?? 0) + n; if (have + n < f.price) return `They took it. ${cr(f.price - have - n)} more and they will move. Your name stays out of it.`; f.state = 'waiting'; return 'That is enough. They will wait until somebody is home to see it coming. Your name stays out of it.';
});
const refundAll = (w: World, f: Rec) => { for (const [id, n] of Object.entries(f.paid as Record<string, number>)) { const p = w.get('player', id); if (p) { earn(w, p, n, 'Returned by people with no names'); alert(w, id, 'The job you paid for never happened. Your money is back.', { screen: 'news' }); } } w.drop('fund', f.id); };
// The 'before' key cannot accept contributions once Anchor starts.
on('sphere_stage_start',(w,{company:c,stage})=>{
  if(stage!==1) return;
  const f=fundFor(w,c,'before');
  if(f?.state==='open') refundAll(w,f);
});
/** The clock starts when a member shows up, once, and is the same for everybody. */
function stir(w: World, me: Rec) {
  const c = company(w, me); if (!c) return; const f = w.find('fund', f => f.company === c.id && f.state === 'waiting'); if (!f) return; const p = worksOf(w, c), h = homeSystem(w, c); if (!h) return; f.state = 'coming'; f.ends_at = w.now() + S(w).attack_hours * HOUR; f.point = p?.point ?? h.station.point; f.strength = S(w).attack_strength_base + S(w).attack_strength_per_stage * (p?.kind === 'sphere' ? stepRow(w, p.step).to : 0); w.job('paid_attack', f.ends_at, { fund: f.id });
  for (const m of mates(w, c.id)) { alert(w, m.id, 'Incoming fleet. I have never seen anything like it. It is huge. Mayday. That clock is how long we have until we can no longer defend the project.', { kind: 'danger', screen: 'dyson', ends_at: f.ends_at, key: 'fleet-' + f.id }); cue(m, { event: 'mayday' }); } w.emit('fleet_coming', { company: c, fund: f });
}
on('login', (w, { player }) => stir(w, player)); on('order', (w, { player }) => stir(w, player));
/** What stands in the way of the fleet, line by line, so the screen can say what would help. */
export function defence(w: World, c: Rec, point: string): { total: number; lines: [string, number][] } {
  const X = S(w), lines: [string, number][] = [], friends = new Set(mates(w, c.id).map(m => m.id)); for (const t of w.where('treaty', t => t.signed && (t.a === c.id || t.b === c.id))) for (const m of mates(w, t.a === c.id ? t.b : t.a)) friends.add(m.id);
  for (const s of w.where('ship', s => s.owner && s.point === point && !s.moving && friends.has(s.owner))) lines.push([s.name, Math.round(shipStats(w, s).level * X.defence_per_ship_level * clamp(s.hp / w.D.row('ships', s.hull).hull, 0.1, 1))]); for (const p of [...w.where('station', s => s.company === c.id && s.point === point), ...w.where('planet', p => p.company === c.id && p.point === point && p.status !== 'ruin')]) lines.push([p.name, Math.round(placeLevel(p) * X.defence_per_place_level + (placeGuns(w, p).guns ?? 0) * X.defence_per_gun)]); return { total: lines.reduce((a, l) => a + l[1], 0), lines };
}
onJob('paid_attack', (w, j) => {
  const f = w.get('fund', j.fund), c = f && w.get('company', f.company); if (!f || f.state !== 'coming') return; f.state = 'done'; if (!c) return; const X = S(w), d = defence(w, c, f.point), held = d.total * (1 + (w.rand() * 2 - 1) * X.defence_luck) >= f.strength, M = mates(w, c.id), p = worksOf(w, c), share = Math.round(X.loss_share * 100); f.held = held;
  if (held) { news(w, `A huge fleet came for ${c.name}, and went home smaller.`, f.point, 'sphere'); for (const m of M) { alert(w, m.id, 'The fleet broke. The project is safe.', { kind: 'good', screen: 'dyson' }); cue(m, { event: 'fight', result: 'escape' }); xp(w, m, 'defend', f.id); } return; }
  if (p) { burn(w, p, X.loss_share, 'The paid fleet'); boom(w, c, 'stage', Object.keys(f.paid).map(id => w.get('player', id)!).filter(Boolean)); }
  else for (const x of [...w.where('station', s => s.company === c.id && s.point === f.point), ...w.where('planet', q => q.company === c.id && q.point === f.point)]) for (const g of Object.keys(x.stock ?? {})) x.stock[g] = Math.floor(x.stock[g] * (1 - X.loss_share));
  (c.raided ??= []).unshift(w.now()); news(w, `A huge fleet has mauled the works of ${c.name}. The finished stages still stand.`, f.point, 'sphere'); for (const m of M) { alert(w, m.id, `The fleet got through. ${share}% of ${p ? 'what lay at the works' : 'the stockpile'} is gone. Everything you had finished still stands.`, { kind: 'danger', screen: 'dyson' }); if (!p) cue(m, { event: 'boom', result: 'stockpile' }); } w.emit('sphere_hurt', { players: Object.keys(f.paid).map(id => w.get('player', id)).filter(Boolean), company: c });
});
export { trust };
