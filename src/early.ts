// Short work that is always there: a freighter a commander can call in, a lone trader for a pirate to rob, and a first trip worth making for a captain.
import { World, refuse, clamp, on, onJob, span, DAY, HOUR, MIN, type Rec } from './world.ts';
import { order, alert, clearAlert, idle, level, pointName, shipOf, xp, cr } from './people.ts';
import { distances } from './map.ts';
import { isPort, quote } from './market.ts';
import { myStation, settleStation, storage, payStation } from './station.ts';

const day = (w: World) => Math.floor(w.now() / DAY), times = (w: World, x: any) => (x?.day === day(w) ? x.n as number : 0), again = (w: World, x: any) => ({ day: day(w), n: times(w, x) + 1 });
const wait = (R: any, n: number) => Math.round(Math.min(R.most_minutes, R.minutes * R.time_growth ** n) * MIN);

// ---- a commander calls in a freighter: it pays the fee and leaves building material for the berth
export const hailOut = (w: World, s: Rec) => w.find('job', j => j.kind === 'hail' && j.station === s.id);
export const hailTime = (w: World, s: Rec) => wait(w.D.rules.station.hail, times(w, s.hail));
order('hail', (w, me) => {
  const s = myStation(w, me); if (hailOut(w, s)) refuse('One freighter is on its way already.'); const ms = hailTime(w, s); s.hail = again(w, s.hail);
  w.job('hail', w.now() + ms, { station: s.id, player: me.id, title: `Freighter coming to ${s.name}` }); return `A freighter has answered. It docks in ${span(ms)}.`;
});
onJob('hail', (w, j) => {
  const s = w.get('station', j.station), me = w.get('player', j.player); if (!s || !me || s.owner !== me.id) return; settleStation(w, s); const H = w.D.rules.station.hail, cap = storage(w, s), n = H.materials * H.level_growth ** (level(w, me) - 1) * (0.8 + w.rand() * 0.4), name = w.pick(w.D.t.factions.ship_names as string[]); let got = 0;
  for (const [g, q] of Object.entries({ ...w.D.bill(n), food: Math.round(n * H.food_share) })) { const put = Math.floor(Math.max(0, Math.min(q, cap - (s.stock[g] ?? 0)))); s.stock[g] = (s.stock[g] ?? 0) + put; got += put; }
  payStation(w, s, s.fees.dock, 'dock', `${name} docked`); xp(w, me, 'dock', 'hail', 1.5); if (s.modules.some((m: any) => m.row === 'repair') && w.chance(H.repair_chance)) { payStation(w, s, Math.round(H.repair_pays * s.fees.repair / 100), 'repair', `Repairs for ${name}`); w.emit('repaired', { place: s, npc: true, owner: me }); } alert(w, me.id, `${name} docked, paid ${cr(s.fees.dock)} and left ${got.toLocaleString('en-US')} units of material and food.`, { kind: 'good', screen: 'modules' }); w.emit('ship_docked', { player: me, station: s, npc: { name, npc: 'trader' } });
});
on('joined', (w, { player: me }) => { const s = me.seat === 'station' && w.get('station', me.station); if (s) s.till = Math.max(s.till ?? 0, w.D.rules.station.start_till); });

// ---- a pirate always hears of somebody travelling alone
const tag = (me: Rec) => 'prey-' + me.id;
export const preyOf = (w: World, me: Rec) => w.find('ship', s => s.tag === tag(me) && !s.robbed && Object.values(s.cargo).some((n: any) => n > 0));
const hunter = (me: Rec | undefined): me is Rec => !!me && me.role === 'pirate' && me.seat === 'ship' && !me.removed;
export function prey(w: World, me: Rec): boolean {
  const mine = shipOf(w, me), P = w.D.rules.prey; if (!mine || preyOf(w, me)) return false; const d = distances(w, mine.point), law = new Set(w.where('station', s => s.kind === 'republic').map(s => s.point)), ok = (n: number) => w.where('point', p => !p.hidden && !law.has(p.id) && p.id !== w.U.earth && d.get(p.id) === n), at = w.pick([1, 2, 3].map(ok).find(l => l.length) ?? []); if (!at) return false;
  const lv = w.D.row('ships', mine.hull).level, lone = lv <= P.unlisted_to, corp = lv >= P.corp_from, hull = w.D.rows('ships')[lv - 1], fences = w.where('station', s => s.kind === 'independent' && isPort(s)).sort((a, b) => (d.get(a.point) ?? 99) - (d.get(b.point) ?? 99))[0], buys = [...(fences?.buys ?? [])].filter((g: string) => w.D.good(g).price >= P.price_from).sort((a, b) => w.D.good(b).price - w.D.good(a).price).slice(0, 2), g = buys.length ? w.pick(buys as string[]) : 'alloy';
  const qty = clamp(Math.round(P.worth * lv ** P.worth_growth / w.D.good(g).price), 5, Math.round(hull.hold * 0.8)), x = w.add('ship', { npc: corp ? 'freighter' : 'trader', guest: true, tag: tag(me), name: w.pick(w.D.t.factions.ship_names as string[]), hull: hull.id, owner: null, corp: corp ? (w.pick(w.D.t.factions.megacorps as any[])).id : null, side: corp ? 'corp' : 'free', align: lone ? -50 : 0, point: at.id, hp: Math.round(hull.hull * (lv < 3 ? P.worn : 1)), shield: hull.shield, cargo: { [g]: qty }, bounty: 0, made: w.now() });
  me.known[at.id] = 1; me.prey = again(w, me.prey); alert(w, me.id, `${x.name}, travelling alone with ${qty} ${w.D.good(g).name.toLowerCase()}, is at ${pointName(w, at.id)}.${lone ? ' It has no papers, so the Republic will not come when it calls.' : ''}`, { screen: 'map', q: { sel: at.n }, key: 'prey' }); return true;
}
function nextPrey(w: World, me: Rec) { if (!w.find('job', j => j.kind === 'prey' && j.player === me.id)) w.job('prey', w.now() + wait(w.D.rules.prey, times(w, me.prey)), { player: me.id }); }
onJob('prey', (w, j) => { const me = w.get('player', j.player); if (hunter(me) && idle(w, me) < HOUR) prey(w, me); });
on('joined', (w, { player: me }) => { if (hunter(me)) prey(w, me); }); on('login', (w, { player: me }) => { if (hunter(me) && !preyOf(w, me)) nextPrey(w, me); });
on('looted', (w, { player: me, from: s }) => { if (s.tag === tag(me)) s.robbed = true; });
on('battle_over', (w, { battle: b }) => {
  for (const u of b.units) { const me = w.get('player', u.owner); if (!hunter(me) || !b.units.some((x: any) => x.side !== u.side && w.get('ship', x.ref)?.tag === tag(me) || x.side !== u.side && x.gone === 'destroyed')) continue; const x = preyOf(w, me);
    if (x) alert(w, me.id, `${x.name} got away to ${pointName(w, x.point)}. The cargo is still aboard.`, { screen: 'map', q: { sel: w.get('point', x.point)!.n }, key: 'prey' }); else { clearAlert(me, 'prey'); nextPrey(w, me); } }
});
on('hour', w => {
  for (const s of w.where('ship', s => String(s.tag ?? '').startsWith('prey-') && !s.battle)) { const gone = s.robbed || w.now() - s.made > w.D.rules.prey.stays_hours * HOUR; if (gone) { const me = w.get('player', String(s.tag).slice(5)); if (me) clearAlert(me, 'prey'); w.drop('ship', s.id); } }
  for (const me of w.where('player', p => hunter(p) && idle(w, p) < HOUR)) if (!preyOf(w, me)) nextPrey(w, me);
});

// ---- a captain's first trip: the best thing to buy here and where to take it
export function firstRun(w: World, me: Rec): { good: string; from: Rec; to: Rec; gain: number } | null {
  const here = w.get('station', shipOf(w, me)?.docked); if (!here || !isPort(here)) return null; const d = distances(w, here.point); let best: any = null;
  for (const to of w.where('station', s => isPort(s) && s.id !== here.id && (d.get(s.point) ?? 99) <= 3)) for (const g of here.sells) { if (!to.buys.includes(g)) continue; const gain = quote(w, to, g, 40, 'sell') - quote(w, here, g, 40, 'buy'), per = gain / (d.get(to.point)! + 0.5); if (gain > 0 && (!best || per > best.per)) best = { good: g, from: here, to, gain, per }; }
  return best;
}
on('joined', (w, { player: me }) => { if (me.role !== 'captain' || me.seat !== 'ship') return; const r = firstRun(w, me); if (!r) return; me.known[r.to.point] = 1; const p = w.get('point', r.to.point)!; alert(w, me.id, `A first trip: buy ${w.D.good(r.good).name.toLowerCase()} here and sell it at ${r.to.name}, ${pointName(w, p.id)}.`, { screen: 'market' }); });
