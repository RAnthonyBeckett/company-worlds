// Stations: modules, docking rules, supplies, approach lanes, buoys, and looking after an empty world below.
import { World, refuse, clamp, onJob, on, DAY, HOUR, type Rec } from './world.ts';
import { order, earn, spend, cr, xp, level, alert, alertCompany, company, membership, stationOf, shipOf, news, sameSide, trust, align, pointName } from './people.ts';
import { moduleWork } from './pace.ts';
import { links, openLinks } from './map.ts';
import { starters } from './join.ts';
import { startExtras } from './start_info.ts';
import { open } from './screens.ts';
import { dockHooks, mine as myShip, mustBeFree, remember, tryDock, takeCargo, shipStats } from './ship.ts';
import { isPort, wholeNumber } from './market.ts';
import { placeAll, placesFor, freePlace, fits, groupOf, cornerOf, taken, isPlace, CORNERS } from './places.ts';
import { colonize, settled, built, canBuild, nextBuild, settle as settlePlanet } from './planet.ts';

export function modEffects(w: World, s: Rec): Record<string, number> {
  const o: Record<string, number> = {}, M = w.D.t.modules, add = (e: any) => { for (const [k, v] of Object.entries(e)) o[k] = (o[k] ?? 0) + (v as number); };
  for (const m of s.modules ?? []) add(w.D.row('modules', m.row).effects); for (const x of s.satellites ?? []) add(M.satellites.find((r: any) => r.id === x.row).effects); for (const x of s.defences ?? []) add(M.defences.find((r: any) => r.id === x.row).effects); return o;
}
/** What fights at one corner. Guns count for most at their own corner and for little elsewhere, the shield for most where it points. Fighters, lane works and everything else reach any corner. */
export function cornerEffects(w: World, s: Rec, c: number): Record<string, number> {
  placeAll(s); const o = modEffects(w, s), K = w.D.t.battle.corner, D = w.D.t.modules.defences; o.guns ??= 0; o.defence ??= 0;
  for (const x of [...(s.modules ?? []), ...(s.defences ?? [])]) {
    const at = cornerOf(x.at), g = groupOf(x.row), k = at >= 0 ? (at === c ? K.near : K.far) : g === 'ring' ? (x.at === 'ring0' ? (s.shield_aim === c ? K.aimed : K.side) : K.spare) : 1; if (k === 1) continue;
    const e = (w.D.t.modules.byId.get(x.row) ?? D.find((r: any) => r.id === x.row)).effects; o.guns += (e.guns ?? 0) * (k - 1); o.defence += (e.defence ?? 0) * (k - 1);
  }
  return o;
}
/** What a captain in orbit can see of the four corners. Mines never show. */
export function corners(w: World, s: Rec) {
  placeAll(s); const at = (id: string, row: string) => [...s.modules, ...s.defences].some((x: any) => x.at === id && x.row === row), shield = s.modules.some((m: any) => m.at === 'ring0' && m.row === 'shield');
  const l = CORNERS.map((name, c) => { const e = cornerEffects(w, s, c), turret = at('gun' + c, 'turret'), sat = at('sat' + c, 'sat_turret'), aimed = shield && s.shield_aim === c, by = [turret && 'gun turret', sat && 'satellite turret', aimed && 'shield pointed here'].filter(Boolean) as string[]; return { corner: c, name, by, strength: (1 + e.defence) * (1 + e.guns), weak: false }; });
  const low = Math.min(...l.map(x => x.strength)); for (const x of l) x.weak = x.strength < low + 1e-9; return l;
}
/** Where an attacker comes in who does not choose: the weakest corner they can see. */
export const weakest = (w: World, s: Rec, roll: () => number): number => { const l = corners(w, s).filter(x => x.weak); return l.length > 1 ? l[Math.floor(roll() * l.length)].corner : l[0].corner; };
export function stationPower(w: World, s: Rec) { let make = w.D.rules.station.power_base, use = 0; for (const m of s.modules) { const p = w.D.row('modules', m.row).power; if (p > 0) make += p; else use -= p; } return { make, use }; }
export const has = (s: Rec, row: string) => !!s.modules?.some((m: any) => m.row === row);
export const slotsFor = (w: World, lv: number): number => w.D.t.levels.rows[lv - 1].slots;
export function sizeUp(w: World, s: Rec) { const n = s.modules.length; let l = 1; for (const r of w.D.t.levels.rows) if (n > (w.D.t.levels.rows[r.level - 2]?.slots ?? 0)) l = r.level; s.level = clamp(l, 1, 10); }
export const berths = (w: World, s: Rec) => (modEffects(w, s).docks ?? 0);
export const dockedAt = (w: World, s: Rec) => w.where('ship', x => x.docked === s.id);
export const storage = (w: World, s: Rec) => w.D.rules.station.storage_base + (modEffects(w, s).storage ?? 0);

export function settleStation(w: World, s: Rec, to = w.now()) {
  if (s.modules) placeAll(s);
  if (s.npc || s.open || !s.settled_at) return; const h = (to - s.settled_at) / HOUR; if (h <= 0) return; s.settled_at = to;
  const R = w.D.rules.station, e = modEffects(w, s), S = s.stock, pw = stationPower(w, s), k = (s.starved ? 0.4 : 1) * (pw.use > pw.make ? pw.make / pw.use : 1), cap = storage(w, s), put = (g: string, q: number) => { S[g] = Math.min(Math.max(cap, S[g] ?? 0), (S[g] ?? 0) + q); };
  if (e.extra_ore) { const b = w.get('point', s.point)!.bodies.find((b: any) => b.kind === 'belt' || b.kind === 'giant'), T = w.D.t.bodies, y = b ? (T.asteroids.find((x: any) => x.id === b.cls) ?? T.giants.find((x: any) => x.id === b.cls)).yield : { silicates: 0.5, metals: 0.5 }; for (const [g, v] of Object.entries(y)) put(g, e.extra_ore * h * k * (v as number)); }
  if (e.refine) { const ores = w.D.rows('goods').filter(g => g.becomes && (S[g.id] ?? 0) > 1); for (const g of ores) { const q = Math.min(S[g.id], e.refine * h * k / ores.length); S[g.id] -= q; put(g.becomes, q / 2); } }
  let short = false; for (const [g, per] of [['fuel', R.upkeep_fuel_per_level_day], ['food', R.upkeep_food_per_level_day]] as const) { const q = per * s.level * h / 24; if ((S[g] ?? 0) < q) short = true; S[g] = Math.max(0, (S[g] ?? 0) - q); }
  if (short && !s.starved) alert(w, s.owner, `${s.name} has run out of fuel or food. Everything slows down until you buy more.`, { kind: 'warn', screen: 'station', key: 'starved' }); s.starved = short;
  s.till = (s.till ?? 0) + (s.modules.filter((m: any) => m.row === 'storage').length * 60 + 30) * h / 24 * (0.5 + s.reputation / 100); s.reputation = clamp(s.reputation + ((short ? 25 : 50 + (e.reputation ?? 0) * 15 + (e.casino ?? 0) * 15) - s.reputation) * (1 - Math.exp(-h / 240)), 0, 100);
}
on('hour', w => { for (const s of w.where('station', s => !s.npc)) { settleStation(w, s); if (s.queue.length && !s.queue[0].job) nextModule(w, s); } });

// ---- starting
export function makeStation(w: World, o: any): Rec {
  const M = w.D.t.modules; return placeAll(w.add('station', { npc: false, kind: 'player', main: true, level: 1, modules: M.start[o.orbits ? 'orbital' : 'deep'].map((row: string, i: number) => ({ id: 'm' + i, row })), mod_n: 10, queue: [], satellites: [], defences: [], stock: { ...M.start_stock }, settled_at: w.now(), reputation: 50, till: 0, hp: 100, crew: 40, policy: { fuel: { buy: true, sell: true, keep: 150, upto: 1200 }, food: { buy: true, sell: true, keep: 150, upto: 1200 }, metals: { buy: true, sell: true, keep: 0, upto: 1500 }, ...Object.fromEntries(['alloy', 'composite', 'circuitry'].map(g => [g, { buy: true, sell: false, keep: 0, upto: 1500 }])) }, fees: { dock: 40, repair: 100, hull: 100 }, rules: { default: 'admit', min_alignment: -1000, refuse_bounty: false, refuse_flagged: false, refuse: [], allow: [] }, fire: { bounty: false, below: -1001, companies: [] }, ...o }));
}
export function openOrbits(w: World): Rec[] { return w.where('point', p => p.kind === 'system' && !p.hidden && p.id !== w.U.earth && !w.find('station', s => s.point === p.id) && !w.find('planet', x => x.point === p.id && (x.owner || x.company)) && !!w.find('planet', x => x.point === p.id && x.status === 'free')); }
export function openHubs(w: World): Rec[] { return w.where('point', p => p.kind === 'deep' && !p.hidden && openLinks(w, p.id).length >= w.D.rules.map.hub_links && !w.find('station', s => s.point === p.id) && !w.find('buoy', b => b.point === p.id && !b.secret)); }
starters.set('station', (w, me, a) => {
  if (!['orbital', 'deep'].includes(a.kind)) refuse('Choose an orbital or a deep-space station.'); const deep = a.kind === 'deep', list = deep ? openHubs(w) : openOrbits(w), left = w.find('station', s => s.open && !s.orbits === deep); if (left) { Object.assign(left, { owner: me.id, open: false, settled_at: w.now() }); for (const [g, q] of Object.entries(w.D.t.modules.start_stock)) left.stock[g] = Math.max(left.stock[g] ?? 0, q as number); me.station = left.id; settled(w, me, left); return; } if (!list.length) refuse(deep ? 'Every deep-space hub is taken. Start in orbit instead.' : 'No system is free for a new station. Start in deep space instead.');
  const p = w.pick(list), below = deep ? null : w.find('planet', x => x.point === p.id && x.status === 'free')!; const s = makeStation(w, { name: `${me.name}'s Station`, point: p.id, orbits: below?.id ?? null, owner: me.id, company: null, origin: 'founded_by_player' });
  me.station = s.id; settled(w, me, { name: s.name, point: p.id } as any); sizeUp(w, s);
});
startExtras.push(w => ({ station_starts: [{ id: 'orbital', name: 'Over a planet', text: 'Ore below you and one system to fortify. Less passing traffic.', off: openOrbits(w).length ? undefined : 'None left' }, { id: 'deep', name: 'Deep-space hub', text: 'Heavy traffic and high fees. No ore: everything has to be bought in.', off: openHubs(w).length ? undefined : 'None left' }] }));

export const myStation = (w: World, me: Rec): Rec => { const s = stationOf(w, me) ?? refuse('You have no station.'); settleStation(w, s); return s; };
order('station_collect', (w, me) => { const s = myStation(w, me), n = Math.floor(s.till); if (n < 1) refuse('Nothing in the till yet.'); s.till -= n; earn(w, me, n, `Rents from ${s.name}`); (s.income ??= {}).rent = (s.income.rent ?? 0) + n; return `Collected ${cr(n)}.`; });
order('fees', (w, me, a) => { const s = myStation(w, me), top = company(w, me)?.won ? w.D.rules.sphere.winner_fee_factor : 1, n = (v: any, hi: number, d: number) => (Number.isFinite(Number(v)) ? clamp(Math.round(Number(v)), 0, hi * top) : d); s.fees = { dock: n(a.dock, 5000, s.fees.dock), repair: n(a.repair, 400, s.fees.repair), hull: Math.max(50, n(a.hull, 400, s.fees.hull)) }; return 'Prices posted at the gate.'; });
order('name_station', (w, me, a) => { const n = String(a.name ?? '').trim().slice(0, 28); if (n.length < 2) refuse('Give it a longer name.'); myStation(w, me).name = n; return 'The beacon has been changed.'; });

// ---- modules, satellites and lane defences: one yard, one queue, three kinds of thing
type Kind = 'modules' | 'satellites' | 'defences';
const rowOf = (w: World, kind: Kind, id: string): Rec => (kind === 'modules' ? w.D.row('modules', id) : w.D.t.modules[kind].find((r: any) => r.id === id)) ?? refuse('There is no such thing to build.');
export function canAdd(w: World, me: Rec, s: Rec, kind: Kind, r: Rec): string | null {
  if (level(w, me) < r.level) return `Opens at level ${r.level}`; const waiting = s.queue.filter((q: any) => q.kind === kind);
  if (kind === 'modules') { if (s.modules.length + waiting.length >= slotsFor(w, level(w, me))) return 'Every slot is used'; if (r.unique && (has(s, r.id) || waiting.some((q: any) => q.row === r.id))) return 'One is enough'; if (r.where === 'orbital' && !s.orbits) return 'Needs a planet below'; if (r.needs && !has(s, r.needs)) return `Needs a ${w.D.row('modules', r.needs).name.toLowerCase()} first`; }
  if (kind === 'satellites') { const spots = w.where('planet', p => p.point === s.point).length + w.get('point', s.point)!.bodies.length; if (s.satellites.length + waiting.length >= Math.max(1, spots)) return 'No body left to build at'; }
  const g = groupOf(r); if (g && g !== 'bay' && !freePlace(s, r)) return { gun: 'Every corner is taken', sat: 'Every place outside is taken', ring: 'The shield mount is taken' }[g];
  return null;
}
order('module', (w, me, a) => {
  const s = myStation(w, me), kind: Kind = ['modules', 'satellites', 'defences'].includes(a.kind) ? a.kind : 'modules', r = rowOf(w, kind, String(a.id)), no = open(w, me, r) ? canAdd(w, me, s, kind, r) : 'There is no such thing to build'; if (no) refuse(no + '.'); if (s.queue.length >= 8) refuse('The work list is full.');
  const lane = kind === 'defences' && !groupOf(r) ? openLinks(w, s.point).find(l => w.get('point', l)!.n === Number(a.lane)) ?? refuse('Pick a lane.') : null; if (lane && s.defences.filter((d: any) => d.lane === lane).length + s.queue.filter((q: any) => q.lane === lane).length >= 3) refuse('Three works to a lane is the limit.');
  let at: string | null = lane ? 'lane' : 'away'; if (groupOf(r)) { at = freePlace(s, r); if (a.at) { const p = isPlace(a.at) && placesFor(w, s).find(p => p.id === a.at); if (!p) refuse('There is no such place.'); if (!fits(r, p.group)) refuse(`${r.name} does not go there.`); if (taken(s).has(p.id)) refuse('Something is already there.'); at = p.id; } }
  s.queue.push({ kind, row: r.id, lane, at }); nextModule(w, s); return { msg: s.queue[s.queue.length - 1].job ? `${r.name}: work has started.` : `${r.name} is on the list.`, clip: { event: 'build', seat: 'station' } };
});
export function nextModule(w: World, s: Rec) {
  const q = s.queue[0]; if (!q || q.job || s.autopilot) return; const r = rowOf(w, q.kind, q.row), { bill, ms } = moduleWork(w, s, r), short = Object.entries(bill).filter(([g, n]) => (s.stock[g] ?? 0) < n); if (short.length) { q.waits = 'Waiting for ' + short.map(([g, n]) => `${Math.ceil(n - (s.stock[g] ?? 0))} ${w.D.good(g).name.toLowerCase()}`).join(', '); return; }
  for (const [g, n] of Object.entries(bill)) s.stock[g] -= n; q.paid = bill; q.waits = null; q.job = w.job('module', w.now() + ms, { station: s.id, player: s.owner, title: `${r.name} on ${s.name}` }).id;
}
onJob('module', (w, j) => {
  const s = w.get('station', j.station); if (!s) return; settleStation(w, s); const i = s.queue.findIndex((q: any) => q.job === j.id); if (i < 0) return; const [q] = s.queue.splice(i, 1), r = rowOf(w, q.kind, q.row); s[q.kind].push({ id: 'm' + s.mod_n++, row: q.row, ...(q.kind === 'satellites' ? {} : { at: q.at }), ...(q.lane ? { lane: q.lane } : {}) }); sizeUp(w, s);
  const me = w.get('player', s.owner); if (me) { xp(w, me, 'module', q.row, clamp(r.materials / 2000, 0.6, 2.5)); alert(w, me.id, `${r.name} finished on ${s.name}.`, { kind: 'good', screen: 'modules' }); } w.emit('module_built', { player: me, station: s, row: q.row, kind: q.kind }); nextModule(w, s);
});
order('module_cancel', (w, me, a) => { const s = myStation(w, me), q = s.queue[Number(a.i)] ?? refuse('That is not on the list.'); if (q.job) { w.drop('job', q.job); for (const [g, n] of Object.entries(q.paid ?? {})) s.stock[g] = (s.stock[g] ?? 0) + Math.floor((n as number) / 2); } s.queue.splice(Number(a.i), 1); nextModule(w, s); return 'Cancelled. Half the materials came back.'; });
order('module_scrap', (w, me, a) => { const s = myStation(w, me); for (const k of ['modules', 'satellites', 'defences'] as Kind[]) { const i = s[k].findIndex((m: any) => m.id === a.id); if (i < 0) continue; const r = rowOf(w, k, s[k][i].row); if (r.id === 'spacedock' && has(s, 'shipyard')) refuse('The shipyard stands on it.'); if (r.id === 'dock' && s.modules.filter((m: any) => m.row === 'dock').length < 2) refuse('A station needs at least one docking arm.'); s[k].splice(i, 1); for (const [g, n] of Object.entries(w.D.bill(r.materials))) s.stock[g] = (s.stock[g] ?? 0) + Math.floor(n * 0.4); sizeUp(w, s); return `${r.name} taken apart. Some of the materials were saved.`; } return refuse('That is not there.'); });

order('aim_shield', (w, me, a) => { const s = myStation(w, me), c = Number(a.corner); if (!Number.isInteger(c) || c < 0 || c > 3 || a.corner === null || a.corner === '') refuse('Pick a corner.'); if (!s.modules.some((m: any) => m.at === 'ring0')) refuse('There is no shield to point yet.'); s.shield_aim = c; return `The strong side of the shield now covers the ${CORNERS[c]} corner.`; });

// ---- docking control
export function verdict(w: World, s: Rec, who: { id?: string; name: string; alignment: number; company?: string; bounty: boolean; flagged: boolean }): { answer: 'admit' | 'ask' | 'refuse'; why: string } {
  const R = s.rules, low = (x: string) => x.toLowerCase(); if (R.allow.some((n: string) => low(n) === low(who.name))) return { answer: 'admit', why: '' };
  if (R.refuse.some((n: string) => low(n) === low(who.name) || (who.company && low(n) === low(who.company)))) return { answer: 'refuse', why: 'You are not welcome here.' }; if (who.alignment < R.min_alignment) return { answer: 'refuse', why: `They do not take ships with your reputation. They want alignment of ${R.min_alignment} or better, and yours is ${who.alignment}.` };
  if (R.refuse_bounty && who.bounty) return { answer: 'refuse', why: 'They do not take ships with a bounty on them.' }; if (R.refuse_flagged && who.flagged && modEffects(w, s).scan) return { answer: 'refuse', why: 'Their scanner has seen flagged goods in your hold.' }; return R.default === 'refuse' ? { answer: 'refuse', why: 'They are not taking visitors.' } : { answer: R.default, why: '' };
}
export const hasBounty = (w: World, me: Rec) => !!w.find('contract', k => k.type === 'bounty' && k.target === me.id && ['open', 'taken'].includes(k.state));
dockHooks.push((w, me, ship, s) => {
  if (isPort(s) || !s.modules) return null; settleStation(w, s); const owner = w.get('player', s.owner); if (owner && sameSide(w, owner, me)) return null; if (!owner && s.company && company(w, me)?.id === s.company) return null;
  const pass = s.passes?.[me.id]; if (!(pass && pass.until > w.now())) {
    const v = verdict(w, s, { name: me.name, alignment: me.alignment, company: company(w, me)?.name, bounty: hasBounty(w, me), flagged: Object.keys(ship.stolen ?? {}).length > 0 && !shipStats(w, ship).hide_cargo }); if (v.answer === 'refuse') { w.emit('refused', { player: me, station: s }); return v.why; }
    if (v.answer === 'ask') { if (!w.find('dock_request', r => r.station === s.id && r.player === me.id)) { w.add('dock_request', { station: s.id, player: me.id, ship: ship.id, t: w.now(), cargo: { ...ship.cargo } }); alert(w, s.owner, `${me.name} asks to dock at ${s.name}.`, { screen: 'docking' }); } return 'They have your request. You will hear when they answer.'; }
  }
  if (dockedAt(w, s).length >= berths(w, s)) return 'Every berth is full. Try again soon.'; const fee = pass?.fee ?? s.fees.dock; if (fee) { if (me.credits < fee) return `The docking fee is ${cr(fee)}, and you do not have it.`; earn(w, me, -fee, `Docking at ${s.name}`); payStation(w, s, fee, 'dock', `${me.name} docked`); } if (s.passes) delete s.passes[me.id];
  if (owner) { xp(w, owner, 'dock', me.id); if (me.alignment < -300 && w.chance(0.1)) w.emit('fine', { player: owner, amount: 400, why: `Harbouring ${me.name}` }); } w.emit('ship_docked', { player: owner, station: s, visitor: me }); return null;
});
export function payStation(w: World, s: Rec, n: number, kind: string, why: string) { const o = w.get('player', s.owner) ?? w.get('company', s.company); if (o) earn(w, o, n, why); (s.income ??= {})[kind] = (s.income[kind] ?? 0) + n; }
order('dock_rules', (w, me, a) => { const s = myStation(w, me), names = (v: any) => String(v ?? '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 40).map(x => x.slice(0, 40)); s.rules = { default: ['admit', 'ask', 'refuse'].includes(a.default) ? a.default : s.rules.default, min_alignment: clamp(Math.round(Number(a.min_alignment)) || 0, -1000, 1000), refuse_bounty: !!a.refuse_bounty, refuse_flagged: !!a.refuse_flagged, refuse: names(a.refuse), allow: names(a.allow) }; return 'Standing rules set. They work while you are away.'; });
order('answer_dock', (w, me, a) => {
  const s = myStation(w, me), r = w.need('dock_request', a.id, 'request'); if (r.station !== s.id) refuse('That request is not yours.'); const him = w.get('player', r.player), ship = w.get('ship', r.ship); if (!him || !ship || ship.point !== s.point || ship.moving) { w.drop('dock_request', r.id); return 'They have already left.'; }
  if (a.answer === 'inspect') { const e = modEffects(w, s).scan ?? 0; if (!e) refuse('You need a traffic scanner to look inside.'); r.seen = shipStats(w, ship).hide_cargo && w.chance(0.7) ? {} : { ...(ship.stolen ?? {}) }; return Object.keys(r.seen).length ? 'Flagged goods in the hold.' : 'The scan shows nothing wrong.'; }
  if (a.answer === 'seize') { const flagged = Object.entries(r.seen ?? {}) as [string, number][]; if (!flagged.length) refuse('You can only seize flagged goods that an inspection has shown.'); let n = 0; for (const [g, q] of flagged) { const k = Math.min(q, ship.cargo[g] ?? 0); takeCargo(ship, g, k); s.stock[g] = (s.stock[g] ?? 0) + k; n += k; } w.drop('dock_request', r.id); align(w, me, 4); alert(w, him.id, `${s.name} seized ${n} units of flagged cargo.`, { kind: 'warn', screen: 'ship' }); return `${n} units seized.`; }
  w.drop('dock_request', r.id); if (a.answer === 'refuse') { alert(w, him.id, `${s.name} will not let you dock.`, { kind: 'warn', screen: 'map' }); return 'Refused.'; }
  const fee = a.answer === 'extra' ? Math.min(wholeNumber(a.fee, 'fee'), 100000) : s.fees.dock; (s.passes ??= {})[him.id] = { until: w.now() + HOUR, fee }; if (!ship.trip && !ship.busy && !ship.battle && fee <= s.fees.dock) { const no = tryDock(w, him, ship, s.id); if (!no) { alert(w, him.id, `${s.name} has let you in.`, { kind: 'good', screen: 'market' }); return 'Admitted. They are docked.'; } } alert(w, him.id, `${s.name} will let you dock for ${cr(fee)}. The offer holds for an hour.`, { screen: 'map' }); return 'They have your answer.';
});

// NPC ships use player stations too, under the same standing rules.
on('npc_arrive', (w, { ship, point }) => {
  const s = w.find('station', s => s.point === point && !s.npc && (s.owner || s.company)); if (!s) return; const side = w.D.t.factions.npc_ships.find((n: any) => n.id === ship.npc); if (!side || ship.side === 'republic') return; settleStation(w, s);
  if (s.starved || !w.chance(w.D.rules.npc.station_calls)) return; if (!w.chance(0.25 + s.reputation / 200 + (has(s, 'casino_link') ? 0.15 : 0) - Math.min(0.3, s.fees.dock / 1500))) return; const v = verdict(w, s, { name: ship.name, alignment: ship.align, bounty: !!ship.bounty, flagged: ship.side === 'wanted' }); const o = w.get('player', s.owner);
  if (v.answer !== 'admit') { w.emit('refused', { npc: ship, station: s }); return; } const hull = w.D.row('ships', ship.hull); payStation(w, s, s.fees.dock + Math.round(hull.level * 6), 'dock', `${ship.name} docked`); if (has(s, 'repair') && w.chance(0.2)) { payStation(w, s, Math.round(hull.level * 40 * s.fees.repair / 100), 'repair', `Repairs for ${ship.name}`); w.emit('repaired', { place: s, npc: true, owner: o }); }
  const g = Object.keys(ship.cargo ?? {})[0], P = g && s.policy?.[g]; if (has(s, 'market') && P?.buy && o && (s.stock[g] ?? 0) < P.upto) { const q = Math.min(60, ship.cargo[g], P.upto - (s.stock[g] ?? 0)) | 0, cost = Math.round(q * w.D.good(g).price * 0.95); if (q > 0 && o.credits >= cost) { earn(w, o, -cost, `Bought ${q} ${g} from ${ship.name}`); s.stock[g] = (s.stock[g] ?? 0) + q; ship.cargo[g] -= q; if (ship.cargo[g] < 1) ship.cargo[g] = Math.round(hull.hold * 0.5); } }
  const out = w.D.goods().find(g => s.policy?.[g]?.sell && (s.stock[g] ?? 0) > (s.policy[g].keep ?? 0) + 20); if (has(s, 'market') && out && w.chance(0.5)) { const q = Math.min(80, s.stock[out] - (s.policy[out].keep ?? 0)) | 0, got = Math.round(q * w.D.good(out).price * 1.05); s.stock[out] -= q; payStation(w, s, got, 'trade', `${ship.name} bought ${q} ${out}`); }
  if (o) xp(w, o, 'dock', ship.npc, 0.7); if (ship.side === 'wanted' && o && w.chance(0.08)) w.emit('fine', { player: o, amount: 300, why: 'Harbouring wanted ships' }); w.emit('ship_docked', { player: o, station: s, npc: ship });
});

// ---- the empty world below
export const careOf = (w: World, s: Rec): Rec | undefined => w.find('planet', p => p.caretaker === s.id && p.status === 'caretaker');
order('caretake', (w, me) => { const s = myStation(w, me); if (!s.orbits) refuse('There is no planet below you.'); const p = w.get('planet', s.orbits)!; if (p.status !== 'free') refuse('Somebody is already down there.'); colonize(w, p, { company: s.company, origin: s.company ? 'granted_by_company' : 'founded_by_player', gov: 'independent', status: 'caretaker' }); p.caretaker = s.id; p.pop = Math.min(p.pop, 25); return `A crew has gone down to ${p.name}. It will work the ground until a governor arrives.`; });
const care = (w: World, me: Rec) => { const p = careOf(w, myStation(w, me)) ?? refuse('You are not looking after a world.'); settlePlanet(w, p); return p; };
order('care_build', (w, me, a) => { const p = care(w, me), b = w.D.row('buildings', String(a.id)); if (!['mines', 'defence', 'factories'].includes(b.column)) refuse('A caretaker crew can only dig, refine and defend.'); const no = canBuild(w, p, b, me); if (no) refuse(no + '.'); p.queue.push({ row: b.id }); nextBuild(w, p); return `${b.name} is in hand.`; });
order('care_lift', (w, me) => { const s = myStation(w, me), p = care(w, me); let n = 0; const cap = storage(w, s); for (const g of w.D.goods()) { const keep = g === 'food' ? 400 : g === 'medicine' ? 40 : 0, q = Math.floor(Math.min((p.stock[g] ?? 0) - keep, cap - (s.stock[g] ?? 0))); if (q > 0) { p.stock[g] -= q; s.stock[g] = (s.stock[g] ?? 0) + q; n += q; } } if (!n) refuse('Nothing worth lifting yet.'); return `${n.toLocaleString('en-US')} units brought up to the station.`; });
order('care_send', (w, me, a) => { const s = myStation(w, me), p = care(w, me), g = w.D.good(String(a.good)).id, q = wholeNumber(a.qty); if ((s.stock[g] ?? 0) < q) refuse('The station does not have that much.'); s.stock[g] -= q; p.stock[g] = (p.stock[g] ?? 0) + q; nextBuild(w, p); return 'Sent down.'; });

// ---- deep-space stops and corp buoys
export const buoyAt = (w: World, point: string): Rec | undefined => w.find('buoy', b => b.point === point && !b.secret);
const mineToo = (w: World, me: Rec, b: Rec) => b.player === me.id || (!!b.company && company(w, me)?.id === b.company);
order('hold_stop', (w, me) => {
  const s = myShip(w, me); mustBeFree(w, s); const p = w.get('point', s.point)!; if (p.kind !== 'deep') refuse('Only deep-space stops can be held this way.'); if (w.find('station', x => x.point === p.id)) refuse('There is a station here. You would have to take that first.'); const b = buoyAt(w, p.id); if (b && mineToo(w, me, b)) refuse('Your side already holds this stop.');
  if (b) { const o = b.company ? w.where('membership', m => m.company === b.company).map(m => m.player) : [b.player]; for (const x of o) alert(w, x, `${me.name} is trying to take your stop at ${pointName(w, p.id)}.`, { kind: 'danger', screen: 'map', ends_at: w.now() + w.D.rules.station.capture_hours * HOUR }); }
  s.docked = null; s.busy = w.job('hold_stop', w.now() + w.D.rules.station.capture_hours * HOUR, { ship: s.id, player: me.id, point: p.id, title: `Holding ${p.name}` }).id; return 'Hold here without leaving for a day and the stop is yours.';
});
onJob('hold_stop', (w, j) => { const s = w.get('ship', j.ship); if (!s || s.busy !== j.id) return; s.busy = null; if (s.point !== j.point) return; const me = w.get('player', j.player)!, old = buoyAt(w, j.point); if (old) w.drop('buoy', old.id); const c = company(w, me); w.add('buoy', { point: j.point, company: c?.id ?? null, player: c ? null : me.id, on: true, since: w.now() }); xp(w, me, 'event', j.point, 3); alert(w, me.id, `${pointName(w, j.point)} is yours. A buoy marks it.`, { kind: 'good', screen: 'map' }); news(w, `${c?.name ?? me.name} now holds ${pointName(w, j.point)}.`, j.point, 'politics'); w.emit('stop_taken', { player: me, point: j.point }); });
export const BUOY = { alloy: 60, circuitry: 40 };
order('place_buoy', (w, me) => {
  const s = myShip(w, me), c = company(w, me), m = membership(w, me); if (!c || m!.rank !== 'officer') refuse('Only a company officer can place a buoy.'); if (s.moving) refuse('You are between jumps.'); if (buoyAt(w, s.point)) refuse('There is already a buoy here.'); if (!w.find('planet', p => p.point === s.point && p.company === c!.id) && !w.find('station', x => x.point === s.point && x.company === c!.id)) refuse('Your company needs a world or station here first. In deep space, hold the stop for a day instead.');
  for (const [g, n] of Object.entries(BUOY)) if ((s.cargo[g] ?? 0) < n) refuse(`A buoy takes 60 alloy and 40 circuitry from your hold.`); for (const [g, n] of Object.entries(BUOY)) takeCargo(s, g, n); w.add('buoy', { point: s.point, company: c!.id, player: null, on: true, since: w.now() }); return 'Buoy placed. It watches every ship that comes in.';
});
order('buoy_switch', (w, me, a) => { const b = w.need('buoy', a.id, 'buoy'); if (b.secret || !mineToo(w, me, b)) refuse('That is not yours.'); b.on = !b.on; return b.on ? 'Defences meet arrivals.' : 'Defences stand down.'; });
/** Yellow alert: a buoy tells its owners who has just come in. */
export function buoySees(w: World, point: string, name: string, who: Rec | null, side = '') {
  const b = buoyAt(w, point); if (!b || (who && mineToo(w, who, b))) return; const t = side === 'dark' ? `Unidentified warship at ${pointName(w, point)}. No known route.` : `Yellow alert at ${pointName(w, point)}: ${name} has come in.`, o = { kind: side === 'dark' ? 'danger' : 'warn', screen: 'map', key: 'buoy-' + point } as any; if (b.company) alertCompany(w, b.company, t, o); else alert(w, b.player, t, o);
}
on('arrive', (w, { player, ship, point }) => buoySees(w, point, `${player.name} in a ${w.D.row('ships', ship.hull).name}`, player)); on('npc_arrive', (w, { ship, point }) => buoySees(w, point, `${ship.name}, ${ship.side === 'republic' ? 'a Republic patrol' : 'an NPC ship'}`, null, ship.side));
export { links, built, trust, remember, spend, DAY, shipOf };
