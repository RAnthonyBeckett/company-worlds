import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens, Clock } from './util.ts';
import { DAY, HOUR, World } from '../src/world.ts';
import { Data } from '../src/data.ts';
import { stationOf, shipOf, protectedNow } from '../src/people.ts';
import { placesFor, fits } from '../src/places.ts';
import { cornerEffects, modEffects, corners, weakest } from '../src/station.ts';
import { siegeOf, breakHours, begin } from '../src/siege.ts';
import { scouted } from '../src/drill.ts';

const setup = (seed = 4) => { const { w, c } = makeWorld({ seed, numbers: { 'combat.npc_raid_chance': 0 } }), com = person(w, 'commander', { start: { kind: 'orbital' } }), S = () => stationOf(w, fresh(w, 'player', com))!; w.tx(() => { w.get('player', com.id)!.xp = 3000; Object.assign(S().stock, { alloy: 9000, composite: 6000, fuel: 6000, circuitry: 5000, food: 4000 }); }); return { w, c, com, S }; };
/** Puts finished things straight onto the station, as [row, place]. */
const fit = (w: World, s: any, l: [string, string][]) => { let i = 0; for (const [row, at] of l) (w.D.t.modules.byId.has(row) ? s.modules : s.defences).push({ id: 'x' + i++ + row, row, at }); };
const GUNS: [string, string][] = [0, 1, 2, 3].map(i => ['turret', 'gun' + i]);
/** A pirate over a station whose owner is past the two weeks and has gone away. */
const attack = (l: [string, string][], o: { hull?: string; aim?: number; level?: number; seed?: number } = {}) => {
  const X = setup(o.seed), { w, c, S } = X, pir = person(w, 'pirate'), hull = o.hull ?? 'raider'; pass(w, c, 15 * DAY, DAY); const ship = () => shipOf(w, fresh(w, 'player', pir));
  w.tx(() => { fresh(w, 'player', pir).known[S().point] = true; for (const j of w.where('job', j => !['daily', 'scan'].includes(j.kind))) w.drop('job', j.id); for (const g of w.all('siege')) w.drop('siege', g.id); const s = S(); s.hp = 100; s.level = o.level ?? 4; s.shield_aim = o.aim ?? 0; s.queue = []; s.defences = []; fit(w, s, l); Object.assign(ship()!, { hull, hp: w.D.row('ships', hull).hull, parts: { shields: 100, weapons: 100, engines: 100, hold: 100 }, point: s.point, docked: null, trip: null, siege: null, battle: null, busy: null }); });
  return { ...X, pir, ship, go: (corner?: number) => doIt(w, pir, 'siege', { id: S().id, goal: 'sack', corner }) };
};

test('every place takes its own kind of thing, one each, and the place is kept from order to finish', () => {
  const { w, c, com, S } = setup(), P = placesFor(w, S()), n = (g: string) => P.filter(p => p.group === g).length; assert.deepEqual([n('gun'), n('sat'), n('ring')], [4, 4, 1]); assert.ok(n('bay') >= 12); assert.ok(P.every(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)); assert.equal(new Set(P.map(p => p.id)).size, P.length);
  assert.ok(fits('turret', 'gun') && fits('scanner', 'gun') && fits('shield', 'ring') && fits('mines', 'sat') && fits(w.D.row('modules', 'dock'), 'bay') && !fits('minefield', 'sat')); const go = (kind: string, id: string, at?: string) => doIt(w, com, 'module', { kind, id, at });
  go('modules', 'turret', 'gun2'); refuses(() => go('modules', 'scanner', 'gun2'), /already there/); refuses(() => go('modules', 'turret', 'bay3'), /does not go there/); refuses(() => go('modules', 'turret', 'gun9'), /no such place/); go('defences', 'sat_turret', 'sat1'); go('defences', 'sat_turret'); go('modules', 'shield'); refuses(() => go('modules', 'shield'), /mount is taken/);
  pass(w, c, 5 * DAY, DAY); assert.equal(S().modules.find((m: any) => m.row === 'turret').at, 'gun2'); assert.deepEqual(S().defences.map((d: any) => d.at).sort(), ['sat0', 'sat1']); assert.equal(S().modules.find((m: any) => m.row === 'shield').at, 'ring0');
  go('defences', 'mines'); go('defences', 'mines'); refuses(() => go('defences', 'sat_turret'), /outside is taken/); allScreens(w, com.id);
});
test('a new commander can afford a satellite turret and mines on the first day', () => { const { w, c } = makeWorld({ seed: 4 }), com = person(w, 'commander', { start: { kind: 'orbital' } }); for (const id of ['sat_turret', 'mines']) doIt(w, com, 'module', { kind: 'defences', id }); pass(w, c, 5 * HOUR); assert.equal(stationOf(w, fresh(w, 'player', com))!.defences.length, 2); });
test('an old save opens and everything gets a place; what has no mount left stands in a bay', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ks-old-')), 'old.db'), { w } = makeWorld({ seed: 4, path }), com = person(w, 'commander', { start: { kind: 'orbital' } });
  w.tx(() => { const s = w.get('station', com.station)!; fit(w, s, [...GUNS, ['turret', ''], ['shield', ''], ['shield', ''], ['scanner', '']]); s.defences.push({ id: 'l', row: 'lane_turret', lane: 'z' }); s.queue = [{ kind: 'modules', row: 'housing', lane: null }]; for (const x of [...s.modules, ...s.defences, ...s.queue]) delete x.at; delete s.shield_aim; }); w.close();
  const w2 = new World(new Data(), path, new Clock().now), s = w2.get('station', com.station)!; assert.ok(!s.modules[0].at); allScreens(w2, com.id); const all = [...s.modules, ...s.queue], at = all.map((x: any) => x.at); assert.ok(at.every(Boolean)); assert.equal(new Set(at).size, at.length); assert.equal(s.shield_aim, 0); assert.equal(s.defences[0].at, 'lane');
  assert.deepEqual(s.modules.filter((m: any) => m.row === 'turret').map((m: any) => m.at.slice(0, 3)).sort(), ['bay', 'gun', 'gun', 'gun', 'gun']); assert.deepEqual(s.modules.filter((m: any) => m.row === 'shield').map((m: any) => m.at.replace(/\d/g, '')).sort(), ['bay', 'ring']); w2.close();
});
test('four turrets are as strong at each corner as they were, and one alone leaves the others thin', () => {
  const { w, S } = setup(); w.tx(() => fit(w, S(), GUNS)); for (const c of [0, 1, 2, 3]) assert.ok(Math.abs(cornerEffects(w, S(), c).guns - modEffects(w, S()).guns) < 1e-9);
  w.tx(() => { S().modules = S().modules.filter((m: any) => !/^gun[123]/.test(m.at)); fit(w, S(), [['hangar', 'bay9']]); }); const g = [0, 1].map(c => cornerEffects(w, S(), c).guns); assert.ok(Math.abs(g[0] - 1.25) < 1e-9 && Math.abs(g[1] - 0.45) < 1e-9, `${g}: fighters reach every corner in full`);
});
test('the shield is strongest where it points, and can be pointed', () => {
  const { w, com, S } = setup(); refuses(() => doIt(w, com, 'aim_shield', { corner: 1 }), /no shield/); w.tx(() => fit(w, S(), [['shield', 'ring0']])); doIt(w, com, 'aim_shield', { corner: 3 }); assert.equal(S().shield_aim, 3); refuses(() => doIt(w, com, 'aim_shield', { corner: 7 }), /Pick a corner/); const d = [0, 1, 2, 3].map(c => cornerEffects(w, S(), c).defence); assert.ok(d[3] > d[0] * 2 && d[0] === d[1] && d[0] >= 0.3); assert.ok(weakest(w, S(), () => 0.99) !== 3);
});
test('an attack on a bare corner goes better than one on a guarded corner, with the owner away', () => {
  const l: [string, string][] = [['turret', 'gun0'], ['sat_turret', 'sat0'], ['shield', 'ring0']], run = (corner: number) => { const A = attack(l, { hull: 'raider' }), seen = fresh(A.w, 'player', A.com).last_seen; A.go(corner); const sg = siegeOf(A.w, A.S().id)!, hours = breakHours(A.w, sg.attackers, A.S()); assert.equal(sg.corner, corner); pass(A.w, A.c, 4 * HOUR, HOUR); const hp = A.ship()?.hp ?? 0, shield = A.S().hp; assert.equal(fresh(A.w, 'player', A.com).last_seen, seen, 'the commander never came back'); allScreens(A.w, A.pir.id); allScreens(A.w, A.com.id); return { hours, hp, shield }; };
  const hard = run(0), soft = run(3); assert.ok(hard.hours > soft.hours * 1.3, `${hard.hours} against ${soft.hours}`); assert.ok(hard.hp < soft.hp, 'the guarded corner shoots harder'); assert.ok(hard.shield > soft.shield);
});
test('with no corner picked, players and computer pirates both come in at the weakest they can see', () => {
  const l: [string, string][] = [['turret', 'gun0'], ['turret', 'gun1'], ['sat_turret', 'sat2'], ['mines', 'sat3']]; for (const seed of [4, 5, 6]) { const A = attack(l, { seed }); A.go(); assert.equal(siegeOf(A.w, A.S().id)!.corner, 3); }
  const B = attack(l); B.w.tx(() => begin(B.w, B.S(), [{ player: null, ship: null, name: 'Raiders', level: 4, troops: 60, siege: 0, hp: 100 }], { lead: null, goal: 'sack', npc: 'Raiders' })); assert.equal(siegeOf(B.w, B.S().id)!.corner, 3); assert.ok(B.S().defences.every((d: any) => d.row !== 'mines')); pass(B.w, B.c, 3 * DAY, HOUR); assert.equal(siegeOf(B.w, B.S().id), undefined); assert.equal(B.S().raids[0].corner, 3);
});
test('scouting shows the weak corners and never the mines', () => {
  const A = attack([['turret', 'gun0'], ['mines', 'sat1']], { hull: 'raider' }), bare = scouted(A.w, A.S()); assert.match(bare, /Top right: nothing, looks weak/); assert.ok(!/mine/i.test(bare)); const page = () => JSON.stringify(allScreens(A.w, A.pir.id).raid); assert.match(page(), /Scan here/); A.w.tx(() => { A.ship()!.scanned = { point: A.S().point, t: A.w.now() }; }); assert.match(page(), /Top right: nothing, looks weak/); assert.ok(!/mines/i.test(page()));
  const a = corners(A.w, A.S()); A.w.tx(() => { A.S().defences = []; }); assert.deepEqual(corners(A.w, A.S()), a, 'the same with and without them');
});
test('mines hurt the first ship in, once, and only at their own corner', () => {
  const A = attack([['mines', 'sat2']]); A.go(1); assert.equal(A.ship()!.hp, A.w.D.row('ships', 'raider').hull); assert.equal(A.S().defences.length, 1); const B = attack([['mines', 'sat2']]); assert.match(B.go(2).msg, /mines/); assert.ok(B.ship()!.hp < B.w.D.row('ships', 'raider').hull * 0.8); assert.equal(B.S().defences.length, 0); assert.equal(B.ship()!.siege, siegeOf(B.w, B.S().id)!.id);
  const C = attack([['mines', 'sat2']], { hull: 'runabout', level: 8 }); assert.match(C.go(2).msg, /Your ship is gone/); assert.equal(C.ship(), undefined); assert.equal(siegeOf(C.w, C.S().id), undefined); assert.ok(fresh(C.w, 'player', C.pir).pod); assert.deepEqual([C.S().raids[0].killed, C.S().raids[0].got_in], [1, false]); allScreens(C.w, C.pir.id); allScreens(C.w, C.com.id);
});
const KINDS = ['shot', 'boom', 'lost', 'mine', 'shield', 'launch', 'hull'], sound = (r: any) => { assert.ok(r.log.length > 0 && r.log.length <= 80); let t = 0; for (const x of r.log) { assert.ok(x.t >= t); t = x.t; assert.ok(KINDS.includes(x.kind)); for (const who of [x.who, x.to]) assert.match(who, /^(gun[0-3]|sat[0-3]|ring0|bay\d+|r\d+|f[0-2])$/); } };
test('real raids are kept for playback, the latest three only, and a satellite turret is lost when they break through', () => {
  const A = attack([['sat_turret', 'sat1'], ['hangar', 'bay5']], { hull: 'cruiser' }); for (let i = 0; i < 5; i++) { A.w.tx(() => { const s = A.S(); s.hp = 100; s.sacked_until = 0; const h = A.ship()!; h.hp = A.w.D.row('ships', 'cruiser').hull; h.siege = null; h.battle = null; h.docked = null; h.point = s.point; fresh(A.w, 'player', A.pir).battle = null; }); A.go(1); pass(A.w, A.c, 2 * DAY, HOUR); assert.equal(siegeOf(A.w, A.S().id), undefined); }
  assert.equal(A.S().raids.length, 3); for (const r of A.S().raids) { sound(r); assert.equal(r.corner, 1); assert.ok(r.got_in); assert.ok(r.log.some((x: any) => x.kind === 'launch')); } assert.equal(A.S().defences.length, 0); allScreens(A.w, A.com.id);
});
test('a drill changes nothing, works in the grace period and does not end it', () => {
  const { w, com, S } = setup(); w.tx(() => fit(w, S(), [['turret', 'gun0'], ['shield', 'ring0'], ['mines', 'sat3'], ['sat_turret', 'sat1']])); allScreens(w, com.id); doIt(w, com, 'drill'); assert.ok(protectedNow(w, fresh(w, 'player', com)));
  const look = () => { const d = S().last_drill; S().last_drill = null; const f = w.fingerprint(), me = JSON.stringify(fresh(w, 'player', com)); S().last_drill = d; return f + me; }, before = look(), led = w.ledger(com.id).length; for (let i = 0; i < 5; i++) assert.match(doIt(w, com, 'drill').msg, /Nothing was harmed/); assert.equal(look(), before, 'no experience, money, stock, mines, dice or grace period used'); assert.equal(w.ledger(com.id).length, led); assert.equal(w.all('siege').length + w.all('battle').length, 0);
  const d = S().last_drill; sound(d); assert.equal(d.wave, 3); assert.ok([2, 3].includes(d.corner)); assert.ok(S().defences.some((x: any) => x.row === 'mines')); allScreens(w, com.id);
});
test('a drill shows the way in on a bare station and holds on a good one, at any level', () => {
  const { w, c, com, S } = setup(); for (const lv of [1, 4, 10]) { w.tx(() => { S().level = lv; S().modules = S().modules.filter((m: any) => m.at.startsWith('bay')); S().defences = []; }); doIt(w, com, 'drill'); assert.ok(S().last_drill.got_in, `bare, level ${lv}`); w.tx(() => fit(w, S(), [...GUNS, ['shield', 'ring0'], ...[0, 1, 2, 3].map(i => ['sat_turret', 'sat' + i] as [string, string])])); c.add(1000); doIt(w, com, 'drill'); assert.ok(!S().last_drill.got_in, `armed, level ${lv}`); assert.equal(S().last_drill.killed, 3); }
  w.tx(() => begin(w, S(), [{ player: null, ship: null, name: 'Raiders', level: 4, troops: 60, siege: 0, hp: 100 }], { lead: null, goal: 'sack', npc: 'Raiders' })); refuses(() => doIt(w, com, 'drill'), /under attack/);
});
test('a first practice raid beats a bare station and loses to a satellite turret on every corner', () => {
  const { w, c, com, S } = setup(); w.tx(() => { S().level = 1; S().modules = S().modules.filter((m: any) => m.at.startsWith('bay')); S().defences = []; }); const lv = fresh(w, 'player', com); w.tx(() => { w.get('player', lv.id)!.xp = 0; });
  doIt(w, com, 'drill'); assert.ok(S().last_drill.got_in); w.tx(() => fit(w, S(), [0, 1, 2, 3].map(i => ['sat_turret', 'sat' + i] as [string, string]))); c.add(1000); doIt(w, com, 'drill'); assert.ok(!S().last_drill.got_in);
});
