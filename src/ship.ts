import { observe } from './observations.ts';
// The captain's half of the game: ships, jumps, docks, trade, mining, wrecks, shipyards.
import { World, refuse, clamp, HOUR, MIN, span, onJob, on, type Rec } from './world.ts';
import { dockTags, mineTags, arrivalTags } from './clip_tags.ts';
import { cue, order, orders, earn, spend, cr, xp, align, trust, level, shipOf, alert, owe, profitToDebt, company, pointName, news, sameSide, debtOf } from './people.ts';
import { jumpSeconds } from './pace.ts';
import { path, visible, links, distances, placesAt } from './map.ts';
import { quote, refreshStock, capOf, isPort, wholeNumber, unitPrice } from './market.ts';

export function shipStats(w: World, s: Rec) {
  const h = w.D.row('ships', s.hull), o: any = { attack: h.attack, shield: h.shield, hull: h.hull, hold: h.hold, troops: h.troops, scan: 0, evade: 0, jump: 0, mining: 0, fighters: 0, siege: 0, hide_cargo: 0, tank: h.tank, fuel: h.fuel_per_jump, level: h.level, slots: h.slots };
  let share = 0;
  for (const g of w.where('gear_item', g => g.ship === s.id)) for (const [k, v] of Object.entries(w.D.row('gear', g.row).effects)) if (k === 'hold_share') share += v as number; else o[k] = (o[k] ?? 0) + (v as number);
  const c = w.get('player', s.owner)?.crew; let att = 0; if (c && c.until > w.now()) for (const [k, v] of Object.entries(w.D.t.casino.crew.find((x: any) => x.id === c.id)?.effects ?? {})) if (k === 'hold_share') share += v as number; else if (k === 'attack_share') att += v as number; else o[k] = (o[k] ?? 0) + (v as number);
  o.attack *= 1 + att; o.hold = Math.round(o.hold * (1 + share)); return o;
}
export const used = (s: Rec) => Object.values(s.cargo ?? {}).reduce((a: number, b: any) => a + b, 0) as number;
export const room = (w: World, s: Rec) => shipStats(w, s).hold - used(s);
export function newShip(w: World, me: Rec, hull: string, point: string, name?: string): Rec {
  const h = w.D.row('ships', hull), s = w.add('ship', { owner: me.id, name: name ?? `${me.name}'s ${h.name}`, hull, point, docked: null, hp: h.hull, parts: { shields: 100, weapons: 100, engines: 100, hold: 100 }, tank: h.tank, cargo: {}, cost: {}, stolen: {}, trip: null, busy: null, cool_until: 0, standing: [], avoid: [] });
  me.ship = s.id; learn(w, me, point); return s;
}
export function surveyStop(w:World,me:Rec,point:string,t:number|null) {
  const T=w.D.t.bodies;
  const rock=w.need('point',point).bodies.filter((b:any)=>b.kind!=='moon').map((b:any)=>({
    name:b.name,goods:Object.keys([...T.asteroids,...T.giants].find(x=>x.id===b.cls)?.yield??{})
  }));
  const places=placesAt(w,point).map(p=>({id:p.id,name:p.name,kind:w.get('planet',p.id)?'planet':'station',empty:!canDock(p)}));
  const wrecks=w.where('derelict',d=>d.point===point && d.found_by.includes(me.id)).map(d=>d.name);
  return {t,rock,places,wrecks,...(t?{board:observe(w,point)}:{})};
}
export function learn(w: World, me: Rec, point: string) {
  if(!me.visits) me.oldCharts=Object.keys(me.known);
  me.known[point]=1;
  (me.visits??={})[point]=surveyStop(w,me,point,w.now());
}
export const mine = (w: World, me: Rec): Rec => shipOf(w, me) ?? refuse('You have no ship.');
const inTrip = (s: Rec) => !!s.trip;
export function mustBeFree(w: World, s: Rec) {
  if (s.hail || s.chase) refuse(w.D.t.pursuit.answer);
  if (s.trip) refuse('Your ship is between jumps. Stop the autopilot first.');
  if (s.battle && w.get('battle', s.battle)) refuse('You are in a fight.');
  if (s.siege && w.get('siege', s.siege)) refuse('Your ship is part of an attack on a world or station. Break off first.');
  if (s.busy) refuse('Your ship is already working. Finish or cancel that job first.');
}
export function addCargo(s: Rec, g: string, q: number, cost: number, stolen = false) {
  const had = s.cargo[g] ?? 0; s.cost[g] = had + q ? ((s.cost[g] ?? 0) * had + cost) / (had + q) : 0; s.cargo[g] = had + q; if (stolen) s.stolen[g] = (s.stolen[g] ?? 0) + q;
}
export function takeCargo(s: Rec, g: string, q: number) {
  s.cargo[g] = (s.cargo[g] ?? 0) - q; if (s.cargo[g] <= 0) { delete s.cargo[g]; delete s.cost?.[g]; }
  if (s.stolen?.[g]) { s.stolen[g] = Math.min(s.stolen[g], s.cargo[g] ?? 0); if (!s.stolen[g]) delete s.stolen[g]; }
}

// ---- travel
/** Danger is what a player could know: fights and raids seen in that sector lately. */
export function danger(w: World, point: string): number {
  const s = w.get('sector', 'sector-' + point); if (!s) return 0; const t = w.now() - 7 * 24 * HOUR;
  return Math.min(5, (s.incidents ?? []).filter((x: number) => x > t).length);
}
export function sector(w: World, point: string): Rec { return w.get('sector', 'sector-' + point) ?? w.add('sector', { id: 'sector-' + point, point, incidents: [], kills: [] }); }
export function incident(w: World, point: string) { const s = sector(w, point); s.incidents = [w.now(), ...s.incidents].slice(0, 20); }

export function plan(w: World, me: Rec, to: string, mode = 'fastest', from = mine(w, me).point): string[] {
  const s = mine(w, me), avoid = new Set<string>(s.avoid ?? []);
  const good = (id: string) => w.find('station', x => x.point === id && isPort(x)) ? -0.6 : 0;
  const cost = mode === 'safest' ? (id: string) => danger(w, id) * 1.5 : mode === 'profitable' ? good : () => 0;
  return path(w, from, to, cost, avoid) ?? refuse('No route reaches that point without crossing one you marked to avoid.');
}
function fuelNeed(w: World, s: Rec) { return shipStats(w, s).fuel; }

export function launch(w: World, me: Rec, pts: string[], dockAt: Record<number, string> = {}, loop = false) {
  const s = mine(w, me); mustBeFree(w, s);
  if (pts.length < 2) refuse('You are already there.');
  if (s.cool_until > w.now()) refuse(`The jump drive is still cooling down: ${Math.ceil((s.cool_until - w.now()) / 1000)} seconds left.`);
  const need = fuelNeed(w, s) * (pts.length - 1), heavy = heavyLaunch(w, s);
  if (s.tank < fuelNeed(w, s) + heavy) refuse('Not enough fuel for even one jump. Buy fuel at a dock, or ask for a tow.');
  if (!loop && s.tank < need + heavy) refuse(`That trip needs ${need + heavy} fuel and the tank holds ${s.tank}. Refuel, or pick a nearer stop.`);
  s.tank -= heavy; s.docked = null; s.trip = { path: pts, i: 0, dock: dockAt, loop }; jump(w, s, 0);
}
export function heavyLaunch(w: World, s: Rec) { const p = w.get('planet', s.docked); return p && w.D.row('planet_types', p.type).launch > 1 ? w.D.rules.travel.launch_fuel_heavy : 0; }
export function jump(w: World, s: Rec, wait: number) {
  const f = fuelNeed(w, s); if (s.tank < f) { s.trip = null; alert(w, s.owner, 'Autopilot stopped: the tank is empty. Buy fuel or ask for a tow.', { kind: 'warn', screen: 'map' }); return; }
  if(s.owner) learn(w,w.need('player',s.owner),s.point);
  s.tank -= f; s.moving = true;
  w.job('jump', w.now() + (wait + jumpSeconds(w, s)) * 1000, { ship: s.id, player: s.owner, title: `Jump to ${pointName(w, s.trip.path[s.trip.i + 1])}` });
}
onJob('jump', (w, j) => {
  const s = w.get('ship', j.ship); if (!s?.trip) { if (s) s.moving = false; return; }
  const T = s.trip; T.i++; s.point = T.path[T.i]; s.moving = false; s.fromPoint=T.path[T.i-1]; const me = w.get('player', s.owner)!; learn(w, me, s.point);
  w.emit('arrive', { ship: s, player: me, point: s.point, last: T.i === T.path.length - 1 });
  if (!s.trip || s.chase || s.hail) return;
  finishArrival(w,s);
});
export function finishArrival(w:World,s:Rec) {
  const T=s.trip, me=w.need('player',s.owner);
  const cool = s.cool_until > w.now() ? Math.ceil((s.cool_until - w.now()) / 1000) : w.D.rules.travel.cooldown_quiet_seconds;
  const dock = T.dock[T.i]; if (dock) tryDock(w, me, s, dock, true);
  if (T.stop || T.i === T.path.length - 1) {
    if (T.loop && !T.stop) { const back = [...T.path].reverse(), d: any = {}; for (const [k, v] of Object.entries(T.dock)) d[T.path.length - 1 - Number(k)] = v; s.trip = { path: back, i: 0, dock: d, loop: true }; s.docked = null; return jump(w, s, cool); }
    s.trip = null; cue(me, arrivalTags(w,s)); alert(w, me.id, `Arrived at ${pointName(w, s.point)}.`, { screen: 'market', key: 'trip' }); return;
  }
  s.docked = null; jump(w, s, cool);
}

order('travel', (w, me, a) => {
  const s = mine(w, me); let pts: string[], docks: Record<number, string> = {};
  if (a.route) {
    const r = w.find('route', r => r.n === Number(a.route)) ?? refuse('There is no route with that number.');
    const i = r.points.indexOf(s.point); let leg = r.points;
    if (i > 0 && i === r.points.length - 1) leg = [...r.points].reverse(); else if (i > 0) leg = r.points.slice(i);
    pts = i >= 0 ? leg : [...plan(w, me, r.points[0], a.mode), ...r.points.slice(1)];
  } else {
    const stops = [...(Array.isArray(a.stops) ? a.stops : String(a.stops ?? '').split(/[ ,]+/).filter(Boolean)).map((n: any) => toPoint(w, n)), toPoint(w, a.to)];
    pts = [s.point]; for (const p of stops) { if (p === pts[pts.length - 1]) continue; pts.push(...plan(w, me, p, a.mode, pts[pts.length - 1]).slice(1)); const d = defaultDock(w, p); if (d) docks[pts.length - 1] = d; }
  }
  const end = pts.length - 1; const atEnd=(id:string)=>{ const p=w.get('station',id)??w.get('planet',id); return p && p.point===pts[end] && canDock(p); };
  if(a.dock && !atEnd(a.dock)) refuse(w.D.t.job_routes.stale);
  const mission=w.find('mission',m=>m.player===me.id && m.state==='active' && atEnd(m.data.place??m.data.works));
  const d=a.dock ?? mission?.data.place ?? mission?.data.works ?? defaultDock(w,pts[end]);
  if(d) docks[end]=d;
  if (a.loop) docks[0] = defaultDock(w, pts[0])!;
  launch(w, me, pts, docks, !!a.loop);
  const secs = end * jumpSeconds(w, s);
  return { msg: `Charging for ${end} jump${end > 1 ? 's' : ''}. About ${Math.max(1, Math.round(secs / 60))} minute${Math.round(secs / 60) > 1 ? 's' : ''}.`, clip: [{ event: 'jump', phase: 'charge' }, { event: 'jump', phase: 'spike' }], open: 'map' };
});
export function toPoint(w: World, v: any): string {
  const p = w.get('point', v) ?? w.find('point', p => !p.hidden && (p.n === Number(v))); return p && visible(w, p.id) ? p.id : refuse('There is no such jump point on the map.');
}
export function defaultDock(w: World, point: string): string | undefined {
  const s = w.where('station', s => s.point === point && !s.satellite_of); return (s.find(x => x.kind === 'republic') ?? s.find(x => !x.npc) ?? s[0])?.id;
}
order('stop', (w, me) => { const s = mine(w, me); if (s.chase) refuse(w.D.t.pursuit.running); if (!s.trip) refuse('The autopilot is not running.'); s.trip.stop = true; return 'The ship will hold at the next stop.'; });
order('avoid', (w, me, a) => { const s = mine(w, me), p = toPoint(w, a.point); s.avoid = s.avoid.includes(p) ? s.avoid.filter((x: string) => x !== p) : [...s.avoid, p]; return s.avoid.includes(p) ? 'Marked. Routes will go around it.' : 'Mark removed.'; });
order('tow', (w, me) => {
  const s = mine(w, me); mustBeFree(w, s); const d = distances(w, s.point);
  const port = w.where('station', x => x.npc && x.kind === (me.alignment < 0 ? 'independent' : 'republic')).sort((a, b) => (d.get(a.point) ?? 99) - (d.get(b.point) ?? 99))[0], n = d.get(port.point) ?? 1;
  const fee = Math.max(1, n) * w.D.rules.travel.tow_fee_per_jump; if (me.credits >= fee) spend(w, me, fee, 'Tow'); else owe(w, me, 'republic', fee);
  s.point = port.point; s.docked = port.id; s.tank = Math.max(s.tank, fuelNeed(w, s) * 3); learn(w, me, port.point); remember(w, me, port);
  return `Towed to ${port.name} for ${cr(fee)}, with fuel for three jumps.`;
});

// ---- docking
export const dockHooks: ((w: World, me: Rec, s: Rec, place: Rec) => string | null)[] = [];
export const canDock = (p:Rec) => isPort(p) || !!p.owner || !!p.sponsor || p.status === 'npc' || p.status === 'caretaker';
export function tryDock(w: World, me: Rec, s: Rec, id: string, auto = false): string {
  const place = w.get('station', id) ?? w.get('planet', id); if (!place || place.point !== s.point) return refuse('That dock is not here.');
  if (!canDock(place)) return refuse(w.D.t.navigation.noDock);
  for (const h of dockHooks) { const no = h(w, me, s, place); if (no) { if (!auto) alert(w, me.id, no, { kind: 'warn', screen: 'map', key: 'dock' }); else alert(w, me.id, `${place.name}: ${no}`, { kind: 'warn', screen: 'map' }); s.refused = { at: id, why: no, t: w.now() }; return no; } }
  s.docked = id; s.refused = null; remember(w, me, place); w.emit('dock', { player: me, ship: s, place }); standing(w, me, s, place); return '';
}
order('dock', (w, me, a) => { const s = mine(w, me); if (s.moving) refuse('You are between jumps.'); mustBeFree(w, s); const no = tryDock(w, me, s, String(a.at)); return no ? { msg: no } : { msg: 'Docked.', clip: dockTags(w,placeOf(w,s)), open: 'market' }; });
order('undock', (w, me) => { const s = mine(w, me); mustBeFree(w, s); s.docked = null; return 'You are clear of the dock.'; });

export function placeOf(w: World, s: Rec): Rec { return w.get('station', s.docked) ?? w.get('planet', s.docked) ?? refuse('You are not docked anywhere.'); }
/** What a place buys and sells, in one shape for ports, planets and stations. */
export function deals(w: World, p: Rec): { sells: string[]; buys: string[] } {
  if (isPort(p)) return { sells: p.sells, buys: p.buys };
  if (p.status === 'npc') return { sells: Object.keys(p.stock).filter(g => p.stock[g] > 400 && g !== 'food'), buys: ['food', 'medicine'] };
  const P = p.policy ?? {}; return { sells: w.D.goods().filter(g => P[g]?.sell && (p.stock[g] ?? 0) > (P[g].keep ?? 0)), buys: w.D.goods().filter(g => P[g]?.buy && (p.stock[g] ?? 0) < (P[g].upto ?? 0)) };
}
export function remember(w: World, me: Rec, p: Rec) {
  refreshStock(w, p); const d = deals(w, p), prices: any = {};
  for (const g of d.sells) prices[g] = { ...(prices[g] ?? {}), buy: quote(w, p, g, 1, 'buy') }; for (const g of d.buys) prices[g] = { ...(prices[g] ?? {}), sell: quote(w, p, g, 1, 'sell') };
  learn(w,me,p.point);
  me.ports[p.id] = { t: w.now(), prices, point:p.point, name:p.name };
}

// ---- trade
export function buy(w: World, me: Rec, s: Rec, g: string, qty: number): string {
  const p = placeOf(w, s); refreshStock(w, p); w.D.good(g);
  if (!deals(w, p).sells.includes(g)) refuse(`${p.name} does not sell ${w.D.good(g).name.toLowerCase()}.`);
  const stock = Math.floor((p.stock[g] ?? 0) - (p.policy?.[g]?.keep ?? 0)); if (qty > stock) refuse(`${p.name} only has ${stock} to sell.`);
  if (qty > room(w, s)) refuse(`Your hold has room for ${room(w, s)} more.`);
  const cost = quote(w, p, g, qty, 'buy'); spend(w, me, cost, `Bought ${qty} ${g} at ${p.name}`);
  p.stock[g] -= qty; addCargo(s, g, qty, cost); payPlace(w, p, cost, `${me.name} bought ${qty} ${g}`); remember(w, me, p);
  w.emit('bought', { player: me, place: p, good: g, qty, cost }); return `Bought ${qty} ${w.D.good(g).name.toLowerCase()} for ${cr(cost)}.`;
}
function payPlace(w: World, p: Rec, n: number, why: string) { const o = w.get('player', p.owner); if (o) { earn(w, o, n, why); (p.income ??= {}).trade = (p.income.trade ?? 0) + n; } else if (p.company && w.get('company', p.company)) earn(w, w.get('company', p.company)!, n, why); }
export function sell(w: World, me: Rec, s: Rec, g: string, qty: number): string {
  const p = placeOf(w, s); refreshStock(w, p); w.D.good(g);
  if ((s.cargo[g] ?? 0) < qty) refuse(`You only carry ${s.cargo[g] ?? 0}.`);
  if (!deals(w, p).buys.includes(g)) refuse(`${p.name} is not buying ${w.D.good(g).name.toLowerCase()}.`);
  const hot = Math.max(0, qty - ((s.cargo[g] ?? 0) - (s.stolen?.[g] ?? 0)));
  if (hot && p.kind === 'republic' && !shipStats(w, s).hide_cargo) refuse('The Republic scanner shows flagged goods in that lot. Sell those somewhere that asks no questions.');
  if (!isPort(p) && p.status !== 'npc') { const want = Math.max(0, Math.floor((p.policy[g].upto ?? 0) - (p.stock[g] ?? 0))); if (qty > want) refuse(`${p.name} only wants ${want} more.`); }
  let got = quote(w, p, g, qty, 'sell'); if (hot) got = Math.round(got * (1 - hot / qty * (1 - w.D.rules.market.stolen_price)));
  const buyer = w.get('player', p.owner) ?? w.get('company', p.company); if (!isPort(p) && buyer) { const k = 'treasury' in buyer ? 'treasury' : 'credits'; if (buyer[k] < got) refuse(`${p.name} cannot afford that much right now.`); earn(w, buyer, -got, `Bought ${qty} ${g} from ${me.name}`); }
  const cost = (s.cost[g] ?? 0) * qty, fuel = Math.min(got * 0.1, fuelNeed(w, s) * 2 * w.D.good('fuel').price * qty / Math.max(1, shipStats(w, s).hold)), profit = got - cost - fuel;
  p.stock[g] = (p.stock[g] ?? 0) + qty; takeCargo(s, g, qty); earn(w, me, got, `Sold ${qty} ${g} at ${p.name}`);
  taxProfit(w, me, profit, shipStats(w, s).level, isPort(p) && p.kind === 'republic'); if (profit > 0) profitToDebt(w, me, profit);
  if (hot) { align(w, me, -5); w.emit('fenced', { player: me, place: p, good: g, qty: hot }); }
  if (profit > 0) xp(w, me, 'trade', p.id + g, clamp(profit / (350 * shipStats(w, s).level ** 1.6), 0.15, 1));
  remember(w, me, p); w.emit('sold', { player: me, place: p, good: g, qty, profit, clean: !hot }); return `Sold ${qty} ${w.D.good(g).name.toLowerCase()} for ${cr(got)}${profit > 0 ? `, a profit of ${cr(profit)}` : ''}.`;
}
/** Republic tax: 2% + 1% per level of profit. Skipped tax turns into a fine that grows. */
export function taxProfit(w: World, me: Rec, profit: number, lvl: number, applies = true) {
  if (!applies || profit <= 0) return; const M = w.D.rules.money, c = company(w, me); if (c?.won) lvl = M.winner_level_rate;
  const tax = Math.round(profit * (M.republic_tax_base + M.republic_tax_per_level * lvl)); if (!tax) return;
  if (me.settings.pay_taxes && me.credits >= tax) { spend(w, me, tax, 'Republic tax on profit'); me.stats.tax = (me.stats.tax ?? 0) + tax; if (c) c.taxes_paid = (c.taxes_paid ?? 0) + tax; } else owe(w, me, 'republic', tax);
}
order('buy', (w, me, a) => buy(w, me, mine(w, me), String(a.good), wholeNumber(a.qty)));
order('sell', (w, me, a) => sell(w, me, mine(w, me), String(a.good), wholeNumber(a.qty)));
order('sell_all', (w, me) => {
  const s = mine(w, me), p = placeOf(w, s), d = deals(w, p), out: string[] = []; for (const g of Object.keys(s.cargo)) if (d.buys.includes(g)) try { out.push(sell(w, me, s, g, s.cargo[g])); } catch (e: any) { out.push(e.message); }
  return out.length ? out.join(' ') : refuse('Nothing you carry is wanted here.');
});
order('standing_add', (w, me, a) => { const s = mine(w, me); w.D.good(String(a.good)); if (s.standing.length >= 10) refuse('Ten standing orders is the limit.'); s.standing.push({ side: a.side === 'buy' ? 'buy' : 'sell', good: String(a.good), qty: wholeNumber(a.qty), limit: wholeNumber(a.limit, 'price limit') }); return 'Standing order set. It runs at every dock.'; });
order('standing_drop', (w, me, a) => { mine(w, me).standing.splice(Number(a.i) || 0, 1); return 'Standing order removed.'; });
function standing(w: World, me: Rec, s: Rec, p: Rec) {
  const d = deals(w, p);
  if (s.trip && s.tank < shipStats(w, s).tank / 2) try { orders.get('refuel')!(w, me, {auto:true}); } catch { /* no fuel here: the next stop may have some */ }
  for (const o of [...s.standing].sort((a: any, b: any) => (a.side === 'sell' ? 0 : 1) - (b.side === 'sell' ? 0 : 1))) try {
    if (o.side === 'sell' && d.buys.includes(o.good) && s.cargo[o.good] && quote(w, p, o.good, 1, 'sell') >= o.limit) sell(w, me, s, o.good, Math.min(o.qty, s.cargo[o.good]));
    if (o.side === 'buy' && d.sells.includes(o.good)) { const u = quote(w, p, o.good, 1, 'buy'); const q = Math.min(o.qty, room(w, s), Math.floor(me.credits / (u * 1.05)), Math.floor(p.stock[o.good])); if (u <= o.limit && q > 0) buy(w, me, s, o.good, q); }
  } catch { /* a standing order that no longer fits is skipped, never fatal */ }
}
export function pump(w:World,me:Rec,s:Rec,p:Rec,qty?:number) {
  const T=w.D.t.fill, want=Math.min(qty??Infinity,shipStats(w,s).tank-s.tank);
  if(want<=0) return {off:T.full};
  refreshStock(w, p); const have = Math.floor(p.stock.fuel ?? 0), q = Math.min(want, have); if (!q || (isPort(p) && !p.sells.includes('fuel') && !p.buys.includes('fuel'))) return {off:T.none};
  if (!isPort(p) && p.status !== 'npc' && !deals(w, p).sells.includes('fuel') && p.owner !== me.id) return {off:T.closed};
  const cost = p.owner === me.id ? 0 : quote(w, p, 'fuel', q, 'buy');
  const confirm=cost>0 && cost>=me.credits*T.share && cost<=me.credits
    ? T.warn.replace('{cost}',cr(cost)).replace('{rest}',cr(me.credits-cost)) : undefined;
  return {q,cost,confirm};
}
order('refuel', (w, me, a) => {
  const s=mine(w,me),p=placeOf(w,s), bill=pump(w,me,s,p,a.qty==null?undefined:wholeNumber(a.qty));
  if(bill.off) refuse(bill.off);
  const cost=bill.cost!,q=bill.q!;
  if(bill.confirm && (a.cost!==cost || a.balance!==me.credits || a.units!==q)){
    if(a.auto){alert(w,me.id,w.D.t.fill.auto,{screen:'market',kind:'warn',key:'pump'});return w.D.t.fill.auto;}
    refuse(w.D.t.fill.changed);
  }
  spend(w, me, cost, `Fuel at ${p.name}`); p.stock.fuel -= q; s.tank += q; if (cost) payPlace(w, p, cost, 'Fuel sale'); return `Took on ${q} fuel for ${cr(cost)}.`;
});
export function repairCost(w: World, s: Rec) { const st = shipStats(w, s), M = w.D.rules.money; return Math.round((st.hull - s.hp) * M.repair_per_hull_point + Object.values(s.parts as Record<string, number>).reduce((a, v) => a + 100 - v, 0) * M.repair_per_part_point); }
order('repair', (w, me) => {
  const s = mine(w, me), p = placeOf(w, s); let cost = repairCost(w, s); if (!cost) refuse('Nothing is broken.');
  if (!isPort(p) && p.status !== 'npc' && !p.modules?.some((m: any) => m.row === 'repair')) refuse('There is no repair bay here.');
  if (p.kind === 'independent') cost = Math.round(cost * w.D.rules.market.independent_markup); if (p.fees?.repair !== undefined) cost = Math.round(cost * p.fees.repair / 100);
  spend(w, me, cost, `Repairs at ${p.name}`); s.hp = shipStats(w, s).hull; s.parts = { shields: 100, weapons: 100, engines: 100, hold: 100 }; payPlace(w, p, cost, `Repairs for ${me.name}`); w.emit('repaired', { player: me, place: p }); return `Repaired for ${cr(cost)}.`;
});
order('jettison', (w, me, a) => { const s = mine(w, me), g = String(a.good), q = Math.min(wholeNumber(a.qty), s.cargo[g] ?? 0); if (!q) refuse('You are not carrying that.'); takeCargo(s, g, q); return `${q} ${g} out of the airlock.`; });
order('name_ship', (w, me, a) => { const n = String(a.name ?? '').trim().slice(0, 30); if (n.length < 2) refuse('Give the ship a longer name.'); mine(w, me).name = n; return 'Name painted on.'; });

// ---- mining and wrecks
/** Units an hour. A plain ship fills its hold in rules.mining.fill_minutes at level 1, and a little slower with each level. */
export const mineRate = (w: World, s: Rec, rich: number) => { const st = shipStats(w, s), M = w.D.rules.mining; return w.D.row('ships', s.hull).hold / (M.fill_minutes * M.fill_growth ** (st.level - 1)) * 60 * (10 + 16 * st.mining) / 26 * rich; };
export const fillMinutes = (w: World, s: Rec, rich: number) => clamp(Math.ceil(room(w, s) / mineRate(w, s, rich) * 60), 1, 720);
const bodyOf = (w: World, s: Rec, id: any) => w.get('point', s.point)?.bodies.find((b: any) => b.id === id && b.kind !== 'moon');
order('mine', (w, me, a) => {
  const s = mine(w, me); mustBeFree(w, s); const b = bodyOf(w, s, a.body) ?? refuse('There is nothing like that to mine here.'); if (room(w, s) < 1) refuse('Your hold is full.'); s.docked = null;
  const minutes = clamp(Number(a.minutes) || (Number(a.hours) || 0) * 60 || fillMinutes(w, s, b.rich), 1, 720);
  s.busy = w.job('mine', w.now() + minutes * MIN, { ship: s.id, player: me.id, body: b.id, hours: minutes / 60, title: `Mining ${b.name}` }).id; return { msg: `Mining for ${span(minutes * MIN)}. Stop whenever you like and keep what you have.`, clip: mineTags(b) };
});
/** Puts what was dug into the hold, and says what it was. */
function dig(w: World, me: Rec, s: Rec, b: any, hours: number): string {
  const T = w.D.t.bodies, y = (T.asteroids.find((x: any) => x.id === b.cls) ?? T.giants.find((x: any) => x.id === b.cls)).yield, total = Math.min(room(w, s), Math.round(mineRate(w, s, b.rich) * hours * (0.85 + w.rand() * 0.3)));
  const got: string[] = []; for (const [g, share] of Object.entries(y)) { const q = Math.floor(total * (share as number)); if (q > 0) { addCargo(s, g, q, 0); got.push(`${q} ${g}`); } }
  if (got.length) { xp(w, me, 'mine', b.id, clamp(total / shipStats(w, s).hold, 0.1, 1.2)); w.emit('mined', { player: me, qty: total }); } return got.join(' and ') || 'nothing';
}
onJob('mine', (w, j) => {
  const s = w.get('ship', j.ship); if (!s || s.busy !== j.id) return; s.busy = null; const me = w.get('player', j.player)!, b = bodyOf(w, s, j.body); if (!b) return;
  alert(w, me.id, `Mining finished: ${dig(w, me, s, b, j.hours)} in the hold.`, { kind: 'good', screen: 'scan' });
});
order('cancel_ship_job', (w, me) => {
  const s = mine(w, me), j = s.busy && w.get('job', s.busy); if (!j) refuse('Your ship has no job running.'); w.drop('job', j.id); s.busy = null;
  const b = j.kind === 'mine' && bodyOf(w, s, j.body); return b ? `Mining stopped: ${dig(w, me, s, b, Math.min(j.hours, (w.now() - j.started_at) / HOUR))} in the hold.` : 'Job stopped. Nothing gained.';
});
order('scan_deep', (w, me) => { const s = mine(w, me); mustBeFree(w, s); s.busy = w.job('scan_deep', w.now() + 3 * MIN, { ship: s.id, player: me.id, title: 'Deep scan' }).id; return 'Scanning. Three minutes.'; });
onJob('scan_deep', (w, j) => {
  const s = w.get('ship', j.ship); if (!s || s.busy !== j.id) return; s.busy = null; const me = w.get('player', j.player)!, st = shipStats(w, s); let n = 0;
  for (const d of w.where('derelict', d => d.point === s.point)) { n++; const c = clamp(0.35 + st.scan * 0.15, 0, 0.95); (d.reads ??= {})[me.id] = { sure: Math.round(c * 100), trap: w.chance(c) ? !!d.trap : !d.trap }; if (!d.found_by.includes(me.id)) d.found_by.push(me.id); w.emit('derelict_found', { player: me, derelict: d }); }
  learn(w,me,s.point);
  w.emit('creature_scan',{player:me});
  s.scanned = { point: s.point, t: w.now() }; alert(w, me.id, n ? `Scan finished: ${n} wreck${n > 1 ? 's' : ''} found.` : 'Scan finished. Nothing hidden here.', { screen: 'scan' });
});
order('board', (w, me, a) => {
  const s = mine(w, me); mustBeFree(w, s); const d = w.need('derelict', a.id, 'wreck'); if (d.point !== s.point) refuse('That wreck is somewhere else.');
  w.drop('derelict', d.id); learn(w,me,s.point);
  if (d.trap) { const loss = Math.round(shipStats(w, s).hull * (0.2 + w.rand() * 0.25)); s.hp = Math.max(1, s.hp - loss); s.cool_until = w.now() + w.D.rules.travel.cooldown_hot_seconds * 1000; w.emit('trap', { player: me, ship: s, by: d.trap }); return { msg: `It was a trap. The wreck blew as you came alongside: ${loss} hull damage, and somebody now knows where you are.`, clip: { event: 'fight', result: 'hit' } }; }
  earn(w, me, d.value, `Salvage from ${d.name}`); xp(w, me, 'salvage', d.id); const q = Math.min(room(w, s), w.int(5, 40)); if (q) addCargo(s, 'alloy', q, 0);
  const cheap = w.D.rows('gear').filter(g => g.level <= level(w, me) && !g.commission); let extra = ''; if (w.chance(0.3) && cheap.length) { const g = w.pick(cheap); w.add('gear_item', { row: g.id, owner: me.id, ship: null, from: 'salvaged', t: w.now() }); extra = ` and a working ${g.name}`; }
  w.emit('salvaged', { player: me, value: d.value, id: d.id }); return { msg: `Stripped: ${cr(d.value)} in parts, ${q} alloy${extra}.`, clip: { event: 'salvage' } };
});
order('tow_wreck', (w, me, a) => { const s = mine(w, me); mustBeFree(w, s); if (s.towing) refuse('You are already towing a wreck.'); const d = w.need('derelict', a.id, 'wreck'); if (d.point !== s.point) refuse('That wreck is somewhere else.'); w.drop('derelict', d.id); learn(w,me,s.point); s.towing = { id: d.id, name: d.name, value: Math.round(d.value * 1.8), trap: d.trap }; return `${d.name} is on the line. The Boneyard pays best for it.`; });
on('dock', (w, { player: me, ship: s, place: p }) => { if (p.junkyard && s.towing) { const t = s.towing; s.towing = null; earn(w, me, t.value, `Sold wreck ${t.name}`); xp(w, me, 'salvage', t.name); w.emit('salvaged', { player: me, value: t.value, id: t.id }); alert(w, me.id, `The Boneyard paid ${cr(t.value)} for ${t.name}.`, { kind: 'good', screen: 'market' }); } });
order('marker', (w, me, a) => { const s = mine(w, me), t = String(a.text ?? '').trim().slice(0, 80); if (!t) refuse('Write something on the marker.'); const old = w.find('marker', m => m.by === me.id && m.point === s.point); if (old) old.text = t; else w.add('marker', { by: me.id, point: s.point, text: t, t: w.now() }); return 'Marker left. You and your company can see it.'; });

// ---- shipyards and gear
export function yard(w: World, s: Rec | undefined): Rec { const p = s ? placeOf(w, s) : refuse('You are not docked.'); if (!isPort(p) && !p.modules?.some((m: any) => m.row === 'shipyard')) refuse('There is no shipyard here.'); return p; }
export function hullPrice(w: World, p: Rec, h: Rec) { const M = w.D.rules.money; return Math.round(h.price * (p.kind === 'independent' ? M.independent_ship_markup : p.junkyard ? 0.75 : p.fees?.hull ? p.fees.hull / 100 : 1)); }
export const tradeIn = (w: World, s: Rec) => Math.round(w.D.row('ships', s.hull).price * w.D.rules.money.trade_in_share * clamp(s.hp / shipStats(w, s).hull, 0.1, 1));
order('buy_ship', (w, me, a) => {
  const old = shipOf(w, me), p = old ? yard(w, old) : podPort(w, me), h = w.D.row('ships', String(a.hull)); if (h.level > level(w, me)) refuse(`That hull opens at captain level ${h.level}.`); if (old) mustBeFree(w, old);
  const price = hullPrice(w, p, h), off = old ? tradeIn(w, old) : 0, due = Math.max(0, price - off);
  if (me.credits >= due) spend(w, me, due, `Bought a ${h.name}`); else if (h.basic) { const part = me.credits; spend(w, me, part, `Part payment on a ${h.name}`); owe(w, me, 'ship', due - part); } else refuse(`That needs ${cr(due)} in hand. Only the basic ship can be bought on credit.`);
  if (off > price) earn(w, me, off - price, 'Change from trade-in');
  if (!isPort(p)) payPlace(w, p, Math.round(due * 0.2), `Hull sold to ${me.name}`);
  const cargo = old?.cargo ?? {}, cost = old?.cost ?? {}, stolen = old?.stolen ?? {}, gear = old ? w.where('gear_item', g => g.ship === old.id) : []; if (old) { for (const g of gear) g.ship = null; w.drop('ship', old.id); }
  const s = newShip(w, me, h.id, p.point, old && !old.name.includes(' is ') && old.named ? old.name : undefined); s.docked = p.id; me.pod = null; s.standing = old?.standing ?? []; s.avoid = old?.avoid ?? [];
  for (const g of Object.keys(cargo)) { const q = Math.min(cargo[g], room(w, s)); if (q > 0) { addCargo(s, g, q, cost[g] * q); if (stolen[g]) s.stolen[g] = Math.min(stolen[g], q); } }
  for (const g of gear) if (w.where('gear_item', x => x.ship === s.id).length < h.slots) g.ship = s.id;
  w.emit('ship_bought', { player: me, hull: h.id, level: h.level }); return { msg: `The ${h.name} is yours.${debtOf(me) ? ` You owe ${cr(debtOf(me))}, taken from profit.` : ''}`, open: 'ship' };
});
export function podPort(w: World, me: Rec): Rec { return w.get('station', me.pod?.at) ?? refuse('You have no ship and no escape pod on record.'); }
export const junkStock = (w: World) => { const day = Math.floor(w.now() / (24 * HOUR)), g = w.D.rows('gear').filter(g => !g.commission); return [0, 1, 2, 3, 4].map(i => g[(day * 7 + i * 3) % g.length]).filter((x, i, a) => a.indexOf(x) === i); };
export function gearFor(w: World, p: Rec): { g: Rec; price: number; from: string }[] {
  if (p.junkyard) return junkStock(w).map(g => ({ g, price: Math.round(g.price * 0.6), from: 'salvaged' }));
  return w.D.rows('gear').filter(g => !g.commission || p.kind === 'republic').map(g => ({ g, price: Math.round(g.price * (p.kind === 'independent' ? w.D.rules.money.independent_ship_markup : 1)), from: g.commission ? 'commissioned' : 'bought' }));
}
order('buy_gear', (w, me, a) => {
  const s = mine(w, me), p = yard(w, s), o = gearFor(w, p).find(x => x.g.id === a.gear) ?? refuse('They do not have that.'); if (o.g.level > level(w, me)) refuse(`That opens at level ${o.g.level}.`);
  if (o.g.commission && !me.commission) refuse('That is for commissioned captains.'); spend(w, me, o.price, `Bought ${o.g.name}`);
  const item = w.add('gear_item', { row: o.g.id, owner: me.id, ship: null, from: o.from, t: w.now() }); return fits(w, me, s, o.g) ? fit(w, me, s, item) : `${o.g.name} bought. It is in storage until you make room for it.`;
});
/** Below level 5 a ship may carry one item of each slot type; from level 5 anything goes. */
function fits(w: World, me: Rec, s: Rec, g: Rec): boolean { const on = w.where('gear_item', x => x.ship === s.id); return on.length < shipStats(w, s).slots && (level(w, me) >= w.D.t.levels.mix_gear_level || !on.some(x => w.D.row('gear', x.row).slot === g.slot)); }
function fit(w: World, me: Rec, s: Rec, item: Rec): string { const g = w.D.row('gear', item.row); if (!fits(w, me, s, g)) refuse(`No room for that. Below level ${w.D.t.levels.mix_gear_level} a ship takes one of each kind; remove something first.`); item.ship = s.id; return `${g.name} fitted.`; }
order('fit', (w, me, a) => { const s = mine(w, me); mustBeFree(w, s); const i = w.need('gear_item', a.id, 'item'); if (i.owner !== me.id) refuse('That is not yours.'); return fit(w, me, s, i); });
order('unfit', (w, me, a) => { const s = mine(w, me); mustBeFree(w, s); const i = w.need('gear_item', a.id, 'item'); if (i.owner !== me.id) refuse('That is not yours.'); i.ship = null; if (used(s) > shipStats(w, s).hold) refuse('Your cargo would not fit without it.'); return 'Removed and stored.'; });
order('pay_debt', (w, me, a) => { const k = String(a.to) as any; if (!['ship', 'republic', 'dark'].includes(k)) refuse('Which debt?'); const n = Math.min(wholeNumber(a.qty), me.debts?.[k] ?? 0); if (!n) refuse('You owe nothing there.'); spend(w, me, n, 'Debt paid'); owe(w, me, k, -n); return `Paid ${cr(n)}.`; });

// ---- NPC traffic: moves on its own, trades a little, never builds up a backlog while the host is off
onJob('npc_move', (w, j) => {
  const s = w.get('ship', j.ship); if (!s || s.manual) return; const N = w.D.rules.npc;
  if (!w.skipping && w.realNow() - w.now() > N.lag_skip_hours * HOUR) { w.job('npc_move', w.realNow() + w.int(1, N.jump_minutes) * MIN, { ship: s.id }); return; }
  if (!s.battle) { const o = links(w).get(s.point)!.filter(x => visible(w, x)); if (o.length) s.point = w.pick(o); w.emit('npc_arrive', { ship: s, point: s.point }); }
  if (w.get('ship', s.id)) w.job('npc_move', w.now() + w.int(Math.ceil(N.jump_minutes / 2), N.jump_minutes * 2) * MIN, { ship: s.id });
});
export { placesAt, unitPrice, capOf, trust, news, sameSide };
