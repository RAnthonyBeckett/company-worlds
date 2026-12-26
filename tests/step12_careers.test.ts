import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, pass, person, doIt, fresh, allScreens } from './util.ts';
import { DAY, HOUR, MIN, type World } from '../src/world.ts';
import { shipOf, level, title } from '../src/people.ts';
import { newShip, danger } from '../src/ship.ts';
import { isPort } from '../src/market.ts';
import { npcContract } from '../src/contracts.ts';
import { deliver, projectOf } from '../src/project.ts';
import { distances, openLinks } from '../src/map.ts';

// One player, alone in the smallest universe, with the experience of level 10 already earned. Goods, credits and hulls are handed over,
// so the clock is short. The chapters themselves are finished only by the player's own orders and what the engine does next.
function solo(role: string, seed = 5) {
  const { w, c } = makeWorld({ seed, size: 'small' }), p = person(w, role); w.tx(() => { Object.assign(w.get('player', p.id)!, { xp: 25000, credits: 1e7, trust: 60, protected_until: 0 }); });
  const me = () => w.get('player', p.id)!, ship = () => shipOf(w, me())!, n = () => me().main.n as number, done: number[] = [];
  const on = (chapter: number) => { assert.equal(n(), chapter, `${role}: chapter ${chapter} should be next`); allScreens(w, p.id); }, go = (ms: number, step = HOUR) => { w.tx(() => { me().last_seen = w.now(); }); pass(w, c, ms, step); };
  const until = (chapter: number, ms: number, step = HOUR, each = () => {}) => { for (let t = 0; t < ms && n() === chapter; t += step) { each(); go(step, step); } assert.ok(n() > chapter, `${role}: chapter ${chapter} never finished`); done.push(chapter); };
  const hull = (h = 'battleship') => w.tx(() => { const m = me(); if (!m.ship) { m.pod = null; newShip(w, m, h, w.U.earth); } Object.assign(ship(), { hull: h, hp: w.D.row('ships', h).hull, shield: 1e6, parts: { shields: 100, weapons: 100, engines: 100, hold: 100 }, tank: 999, busy: null }); m.heat = {}; m.wanted_until = 0; });
  const at = (place: any, cargo: any = {}) => w.tx(() => { const s = ship(); Object.assign(s, { point: place.point, docked: place.id, trip: null, cargo, cost: Object.fromEntries(Object.keys(cargo).map(g => [g, 0])), stolen: {} }); });
  const fight = (o: any = {}) => { for (let i = 0; i < 80; i++) { const b = w.get('battle', me().battle); if (!b || b.over) break; const u = b.units.find((x: any) => x.owner === p.id); if (!u || u.gone) break; if (!u.order) doIt(w, p, 'fight', { posture: 'hold', target: 'shields', ...o }); else go(MIN, MIN); if (o.special !== 'jump') o = { ...o, special: 'none' }; } if (me().battle) try { doIt(w, p, 'fight_done'); } catch { go(MIN, MIN); } };
  const prey = (o: any) => { let id = ''; w.tx(() => { const s = ship(); s.docked = null; s.cool_until = 0; id = w.add('ship', { npc: 'raider', temp: true, name: 'Prey', owner: null, corp: null, side: 'wanted', align: -400, point: s.point, hull: 'scout', hp: 40, shield: 10, cargo: { alloy: 5 }, bounty: 100, ...o }).id; }); return id; };
  return { w, c, p, me, ship, n, on, go, until, hull, at, fight, prey, done };
}
type Solo = ReturnType<typeof solo>;
/** Flies a real route with goods aboard, fighting off whatever turns up. */
function fly(S: Solo, to: string) { for (let i = 0; i < 40 && S.ship()?.point !== to; i++) { if (S.me().battle) S.fight(); if (!S.ship()) return false; if (!S.ship().trip) try { doIt(S.w, S.p, 'travel', { to: S.w.get('point', to)!.n }); } catch { /* the drive is cooling, or somebody is shooting */ } S.go(5 * MIN, MIN); } return S.ship()?.point === to; }

test('a lone captain finishes all ten chapters in the smallest universe', { timeout: 120_000 }, () => {
  const S = solo('captain'), { w, p } = S, ports = w.where('station', s => isPort(s)), sellAt = (st: any) => { S.at(st, { [st.buys[0]]: 10 }); doIt(w, p, 'sell', { good: st.buys[0], qty: 10 }); }, take = (type: string) => { let id = ''; w.tx(() => { const k = npcContract(w, type)!; k.trust_needed = 0; id = k.id; }); doIt(w, p, 'contract_take', { id }); return id; };
  S.hull(); S.on(1); sellAt(ports[0]); S.on(2); for (const x of ports.filter(x => x.buys.length).slice(0, 3)) sellAt(x);
  S.on(3); const sick = w.find('planet', x => x.status === 'npc')!; for (let i = 0; i < 6 && S.n() === 3; i++) { w.tx(() => { w.get('planet', sick.id)!.stock.medicine = 0; }); S.at(sick, { medicine: 20 }); doIt(w, p, 'sell', { good: 'medicine', qty: 20 }); }
  S.on(4); for (let i = 0; i < 5 && S.n() === 4; i++) { S.hull(); const k = w.get('contract', take('escort'))!; w.tx(() => { S.ship().docked = null; }); if (fly(S, k.from)) fly(S, k.to); }
  S.on(5); w.tx(() => { Object.assign(S.me(), { alignment: 500, trust: 90 }); }); doIt(w, p, 'refuse_commission');
  S.on(6); const feed = (id: string) => { const k = w.get('contract', id)!; S.at(w.get('station', k.place)!, { [k.good]: k.qty }); doIt(w, p, 'contract_deliver', { id }); }; let id = take('supply'); for (let i = 0; i < 4; i++) { feed(id); S.go(5 * DAY, 6 * HOUR); }
  S.on(7); for (let i = 0; i < 6 && S.n() === 7; i++) { S.hull('scout'); S.at(ports.find(x => x.kind === 'republic')!); w.tx(() => { S.me().helped_at = null; }); const x = S.prey({ hull: 'freighter', hp: 120, shield: 40 }); doIt(w, p, 'attack', { ship: x }); S.fight({ special: 'help', posture: 'evade' }); }
  S.on(8); S.hull(); id = take('privateer'); for (let i = 0; i < 4 && S.n() === 8; i++) { S.hull(); doIt(w, p, 'attack', { ship: S.prey({}) }); S.fight(); }
  S.on(9); S.go(3 * HOUR); for (let i = 0; i < 40 && S.n() === 9; i++) {
    S.hull(); if (S.me().battle) S.fight(); const s = S.ship(), bad = w.where('point', x => danger(w, x.id) > 0 && x.id !== s.point), d = distances(w, s.point); if (!bad.length) { S.go(6 * HOUR); continue; } const q = Math.ceil(w.D.row('ships', 'battleship').hold * 0.3), to = bad.sort((a, b) => d.get(a.id)! - d.get(b.id)!)[0]; w.tx(() => { const x = S.ship(); x.docked = null; x.cargo = { alloy: q }; x.cost = { alloy: 1 }; x.stolen = {}; }); if (!fly(S, to.id)) continue; if (S.me().battle) S.fight(); if (!S.ship() || !S.ship().ran) continue; const port = ports.find(x => x.buys.includes('alloy'))!, cargo = { ...S.ship().cargo }; if (cargo.alloy) { S.at(port, cargo); doIt(w, p, 'sell', { good: 'alloy', qty: 1 }); } }
  S.on(10); S.until(10, 60 * DAY, 12 * HOUR, () => { // only from the board, and only what the board keeps open
    const mine = w.where('contract', k => k.type === 'supply' && k.taker === p.id && k.state === 'taken'); if (mine.length < 4) { const k = w.find('contract', k => k.type === 'supply' && k.state === 'open' && k.trust_needed === 0); if (k) doIt(w, p, 'contract_take', { id: k.id }); } for (const k of mine) if (k.ends_at - w.now() < 2 * DAY) { S.hull(); feed(k.id); } });
  assert.equal(S.n(), 11); assert.equal(w.all('company').length, 0); assert.equal(level(w, S.me()), 10); allScreens(w, p.id);
});

test('a lone pirate finishes all ten chapters in the smallest universe', { timeout: 120_000 }, () => {
  const S = solo('pirate'), { w, p } = S, rob = (o: any) => { S.hull(); doIt(w, p, 'attack', { ship: S.prey({ side: 'corp', align: 50, npc: 'freighter', cargo: { alloy: 40 }, ...o }) }); S.fight(); }; w.tx(() => { S.me().alignment = -400; });
  S.hull(); S.on(1); for (let i = 0; i < 3 && S.n() === 1; i++) rob({ npc: 'raider', hull: 'freighter', hp: 20, shield: 0 }); S.on(2); const den = w.find('station', s => s.kind === 'independent' && isPort(s))!; S.at(den, { alloy: 10 }); w.tx(() => { S.ship().stolen = { alloy: 10 }; }); doIt(w, p, 'sell', { good: 'alloy', qty: 10 });
  const worlds = w.where('planet', x => x.status === 'npc'), over = (x: any) => { S.hull(); w.tx(() => { Object.assign(S.ship(), { point: x.point, docked: null, trip: null, siege: null, battle: null, cool_until: 0 }); S.me().battle = null; }); };
  S.on(3); for (let i = 0; i < 20 && S.n() === 3; i++) { over(worlds[i % 3]); doIt(w, p, 'demand_tribute', { id: worlds[i % 3].id }); S.go(DAY, 6 * HOUR); }
  S.on(4); for (let i = 0; i < 3 && S.n() === 4; i++) rob({}); // the Republic may turn up to object, and that can settle chapter 5 as well
  for (let i = 0; i < 3 && S.n() === 5; i++) rob({ side: 'republic', npc: 'patrol' });
  // Real sieges, with protection as the result. Four weekly payments from each, and the next one signed before the last runs out.
  const squeeze = () => { const paid = new Set(w.where('contract', k => k.type === 'protection' && k.state === 'active').map(k => k.place)), t = worlds.find(x => !paid.has(x.id)); if (!t || S.me().battle) { if (S.me().battle) S.fight(); return; } const sg = w.find('siege', s => s.lead === p.id); if (sg) { if (sg.phase === 'choice') doIt(w, p, 'siege_goal', { goal: 'protection' }); return; } over(t); w.tx(() => { const x = w.get('planet', t.id)!; x.sacked_until = 0; x.troops = 5; }); try { doIt(w, p, 'siege', { id: t.id, goal: 'protection' }); } catch { /* not today */ } };
  S.on(6); S.until(6, 60 * DAY, 2 * HOUR, squeeze); const calm = () => w.tx(() => { const m = S.me(); for (const s of w.all('siege')) w.drop('siege', s.id); if (S.ship()) S.ship().siege = null; m.battle = null; m.debts = {}; });
  calm(); S.on(7); for (let i = 0; i < 6 && S.n() === 7; i++) { S.hull('scout'); w.tx(() => { S.me().helped_at = null; S.me().backed_until = 0; S.me().debts = {}; }); doIt(w, p, 'pay_backing'); doIt(w, p, 'attack', { ship: S.prey({ hull: 'freighter', hp: 120, shield: 40 }) }); S.fight({ special: 'help', posture: 'evade' }); }
  S.on(8); for (let i = 0; i < 30 && S.n() === 8; i++) { S.hull(); doIt(w, p, 'attack', { ship: S.prey({ hull: 'cruiser', hp: 900, shield: 400 }) }); S.fight({ special: 'jump', posture: 'evade' }); w.tx(() => { S.me().battle = null; }); }
  S.on(9); const armed = () => { if (!w.find('gear_item', g => g.ship === S.ship().id)) for (const row of ['siege_gun', 'siege_gun', 'siege_gun', 'aegis', 'aegis', 'aegis']) w.add('gear_item', { row, owner: p.id, ship: S.ship().id, from: 'bought', t: w.now() }); }; // nobody goes after a bigger ship in a bare hull
  S.until(9, 60 * DAY, HOUR, () => { if (S.me().battle) return S.fight(); if (!S.ship() || !S.ship().battle) { S.hull('cruiser'); w.tx(() => { S.ship().docked = null; armed(); }); } });
  calm(); if (S.n() === 10) { S.on(10); S.until(10, 60 * DAY, 2 * HOUR, squeeze); } /* the deals from chapter 6 may still be paying, and then both end in the same hour */ assert.equal(S.n(), 11); assert.equal(w.all('company').length, 0); allScreens(w, p.id);
});

for (const seed of [5, 6, 7]) test(`a lone governor finishes all ten chapters in the smallest universe (seed ${seed})`, { timeout: 240_000 }, () => {
  const S = solo('governor', seed), { w, p } = S, all = () => w.where('planet', x => x.owner === p.id), here = () => w.get('planet', S.me().planet)!; (w.D.rules.combat as any).npc_raid_chance = 0;
  const care = () => w.tx(() => { for (const x of all()) { for (const g of w.D.goods()) x.stock[g] = 9000; Object.assign(x, { unrest: Math.min(x.unrest, 20), morale: Math.max(x.morale, 65), disease: 0 }); if (x.quota) x.quota = null; } for (const m of w.where('mission', m => m.player === p.id && m.card)) { w.drop('event_card', m.card); w.drop('mission', m.id); } });
  /** Works on every world until each is at the wanted tier, with the ordinary buttons. */
  const climb = (to: number) => { for (const x of all()) { if (x.tier >= to || projectOf(w, x.id)) continue; doIt(w, p, 'switch_world', { id: x.id }); doIt(w, p, 'tier_start'); } w.tx(() => { for (const x of all()) { const pr = projectOf(w, x.id); if (pr) deliver(w, pr, Object.fromEntries(Object.keys(pr.needs).map(g => [g, 1e9])), S.me()); } }); };
  S.on(1); for (const id of ['farm', 'housing', 'powerplant']) doIt(w, p, 'build', { id }); S.until(1, HOUR, MIN); S.on(2); doIt(w, p, 'build', { id: 'factory' }); S.until(2, 2 * DAY, HOUR, () => { care(); climb(2); });
  S.on(3); S.until(3, 120 * DAY, 12 * HOUR, () => { care(); climb(3); if (here().tier >= 3) for (const b of w.get('point', here().point)!.bodies) { if (!here().probed.includes(b.id)) try { doIt(w, p, 'probe', { body: b.id }); } catch { /* already out */ } } });
  if (S.n() === 4) S.until(4, 120 * DAY, 12 * HOUR, () => { care(); climb(4); }); S.on(5); care();
  for (const b of w.get('point', here().point)!.bodies) try { doIt(w, p, 'claim', { body: b.id }); } catch { /* held, or a neighbour's moon */ } doIt(w, p, 'build', { id: 'outpost' }); S.until(5, 10 * DAY, 6 * HOUR, care);
  S.on(6); S.until(6, 200 * DAY, DAY, () => { care(); climb(6); }); const settleNext = () => { doIt(w, p, 'switch_world', { id: all().sort((a, b) => b.tier - a.tier)[0].id }); care(); const o = (allScreens(w, p.id).survey as any).panels.find((panel:any)=>panel.rows?.some((row:any)=>row[3]?.some?.((a:any)=>a.do==='second_world'))).rows.flatMap((r: any) => r[3]).find((x: any) => x?.do === 'second_world' && !x.off); if (!o) return false; doIt(w, p, 'second_world', o.args); return true; };
  S.on(7); assert.ok(settleNext(), 'the survey screen offers a second world'); S.on(8); S.until(8, 200 * DAY, DAY, () => { care(); climb(4); }); S.on(9); S.until(9, 40 * DAY, DAY, care);
  S.on(10); S.until(10, 400 * DAY, DAY, () => { care(); if (all().length < 4) try { settleNext(); } catch { /* full */ } climb(6); }); assert.equal(w.all('company').length, 0); allScreens(w, p.id);
});

test('a lone commander finishes all ten chapters in the smallest universe', { timeout: 120_000 }, () => {
  const S = solo('commander'), { w, p } = S, st = () => w.get('station', S.me().station)!, stock = () => w.tx(() => { for (const g of w.D.goods()) st().stock[g] = Math.max(st().stock[g] ?? 0, 9000); for (const m of w.where('mission', m => m.player === p.id && m.card && m.row !== 'dispute')) { w.drop('event_card', m.card); w.drop('mission', m.id); } }), fit = (kind: string, id: string, lane?: number) => { stock(); doIt(w, p, 'module', { kind, id, lane }); };
  S.on(1); S.until(1, 20 * DAY, 6 * HOUR, stock); S.on(2); fit('modules', 'repair'); S.until(2, 30 * DAY, 6 * HOUR, stock);
  S.on(3); S.until(3, 20 * DAY, HOUR, () => { const c = w.find('event_card', c => c.row === 'dispute' && c.player === p.id); if (c) { const r = w.D.t.events.byId.get('dispute'); doIt(w, p, 'choose', { id: c.id, choice: r.choices[0].id }); } });
  const arm = () => { stock(); w.tx(() => { st().troops = 3000; }); }; S.on(4); for (let i = 0; i < 2; i++) try { fit('modules', 'turret'); } catch { /* named otherwise */ } S.until(4, 30 * DAY, HOUR, arm);
  S.on(5); fit('satellites', w.D.rows('modules').length ? (w.D.t.modules.satellites[0].id as string) : ''); S.until(5, 10 * DAY, 6 * HOUR, stock); S.on(6); fit('modules', 'spacedock'); S.until(6, 10 * DAY, 6 * HOUR, stock); S.on(7); fit('modules', 'casino_link'); S.until(7, 10 * DAY, 6 * HOUR, stock);
  S.on(8); for (const l of openLinks(w, st().point)) fit('defences', w.D.t.modules.defences[0].id, w.get('point', l)!.n); S.until(8, 20 * DAY, 6 * HOUR, stock);
  S.on(9); S.until(9, 60 * DAY, HOUR, arm); S.on(10); S.until(10, 60 * DAY, 6 * HOUR, stock); assert.equal(w.all('company').length, 0); allScreens(w, p.id);
});

test('level 10 comes from experience alone, and Type II is a title for people who finished a sphere', () => {
  const { w } = makeWorld({ seed: 5 }), p = person(w, 'captain'), T = w.D.t.levels.rows; assert.equal(T[9].xp, 25000); assert.ok(!/sphere|company/i.test(JSON.stringify(T))); w.tx(() => { w.get('player', p.id)!.xp = 24999; }); assert.equal(level(w, fresh(w, 'player', p)), 9); w.tx(() => { w.get('player', p.id)!.xp = 25000; }); assert.equal(level(w, fresh(w, 'player', p)), 10);
  assert.ok(!title(w, fresh(w, 'player', p)).includes('Type II')); w.tx(() => { w.get('player', p.id)!.sphere_done = true; }); assert.ok(title(w, fresh(w, 'player', p)).endsWith('Type II'));
});
test('no chapter mentions or needs a sphere or a company, and each count fits every map size', () => {
  for (const size of ['small', 'medium', 'large']) { const { w } = makeWorld({ seed: 5, size }), rows = w.D.rows('missions').filter((r: any) => r.main); assert.equal(rows.length, 40); for (const r of rows) { assert.ok(!/sphere/i.test(JSON.stringify(r)), r.id); assert.ok(!r.sphere); } assert.ok(w.where('planet', x => x.status === 'npc').length >= (size === 'small' ? 2 : 6), `${size}: enough worlds to pay a pirate`); }
});
