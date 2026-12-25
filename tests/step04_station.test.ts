import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens } from './util.ts';
import { DAY, HOUR } from '../src/world.ts';
import { shipOf, stationOf } from '../src/people.ts';
import { openLinks } from '../src/map.ts';

const setup = (kind = 'orbital', seed = 4) => { const { w, c } = makeWorld({ seed }), com = person(w, 'commander', { start: { kind } }), cap = person(w, 'captain'); const S = () => stationOf(w, fresh(w, 'player', com))!, H = () => shipOf(w, fresh(w, 'player', cap))!; const put = () => w.tx(() => { H().point = S().point; H().docked = null; }); return { w, c, com, cap, S, H, put }; };

test('a captain is refused, then admitted, by standing rules with the commander offline', () => {
  const { w, c, com, cap, S, H, put } = setup(); doIt(w, com, 'dock_rules', { default: 'admit', min_alignment: 50, refuse_bounty: true, refuse: '', allow: '' }); const seen = fresh(w, 'player', com).last_seen; pass(w, c, 2 * DAY, DAY); put();
  assert.match(doIt(w, cap, 'dock', { at: S().id }).msg, /reputation/); assert.equal(H().docked, null);
  w.tx(() => { w.get('player', cap.id)!.alignment = 60; }); const was = fresh(w, 'player', com).firsts?.s_hail ?? 0, money = fresh(w, 'player', com).credits, his = fresh(w, 'player', cap).credits; assert.equal(doIt(w, cap, 'dock', { at: S().id }).msg, 'Docked.'); assert.equal(H().docked, S().id);
  const first = w.D.row('firsts', 's_hail'); assert.equal(fresh(w, 'player', com).credits, money + 40 + (was ? 0 : first.credits), 'the fee, and the one payment for a first ship'); assert.equal(fresh(w, 'player', cap).credits, his - 40); assert.equal(fresh(w, 'player', com).last_seen, seen, 'the commander never came back'); allScreens(w, com.id); allScreens(w, cap.id);
});
test('the commander can be asked, can inspect, seize and charge extra', () => {
  const { w, com, cap, S, H, put } = setup(); doIt(w, com, 'dock_rules', { default: 'ask', min_alignment: -1000 }); put(); w.tx(() => { H().cargo = { food: 20 }; H().stolen = { food: 12 }; S().modules.push({ id: 'x', row: 'scanner' }); });
  const ask = () => { doIt(w, cap, 'dock', { at: S().id }); return w.all('dock_request')[0].id; }; let id = ask(); assert.match(doIt(w, com, 'answer_dock', { id, answer: 'inspect' }).msg, /Flagged/); allScreens(w, com.id); doIt(w, com, 'answer_dock', { id, answer: 'seize' }); assert.equal(H().cargo.food, 8); assert.equal(H().docked, null);
  id = ask(); doIt(w, com, 'answer_dock', { id, answer: 'extra', fee: 500 }); const m = fresh(w, 'player', cap).credits; doIt(w, cap, 'dock', { at: S().id }); assert.equal(fresh(w, 'player', cap).credits, m - 500); assert.equal(H().docked, S().id);
});
test('modules, lane defences and the caretaker crew work', () => {
  const { w, c, com, S } = setup(); w.tx(() => { w.get('player', com.id)!.xp = 3000; Object.assign(S().stock, { alloy: 9000, composite: 6000, fuel: 6000, circuitry: 5000, food: 4000 }); });
  doIt(w, com, 'module', { id: 'repair' }); doIt(w, com, 'module', { id: 'turret' }); refuses(() => doIt(w, com, 'module', { id: 'market' }), /One is enough/); refuses(() => doIt(w, com, 'module', { id: 'casino_link' }), /level 7/);
  const lane = w.get('point', openLinks(w, S().point)[0])!.n; doIt(w, com, 'module', { kind: 'defences', id: 'minefield', lane }); pass(w, c, 4 * DAY, DAY); assert.ok(S().modules.some((m: any) => m.row === 'turret')); assert.equal(S().defences.length, 1); assert.equal(S().level, 1, 'five modules are still a small station');
  doIt(w, com, 'caretake'); pass(w, c, 3 * DAY, DAY); const m0 = S().stock.metals; doIt(w, com, 'care_lift'); assert.ok(S().stock.metals > m0); doIt(w, com, 'care_build', { id: 'powerplant' }); refuses(() => doIt(w, com, 'care_build', { id: 'housing' }), /only dig/); allScreens(w, com.id);
  const money = fresh(w, 'player', com).credits; pass(w, c, 6 * DAY, 2 * HOUR); assert.ok(fresh(w, 'player', com).credits !== money || (S().income?.dock ?? 0) > 0);
});
test('deep-space stations start at a hub, and an empty stop can be held for a day', () => {
  const { w, c, com, cap, S, H } = setup('deep', 8); assert.ok(openLinks(w, S().point).length >= 3); assert.equal(S().orbits, null); refuses(() => doIt(w, com, 'caretake'), /no planet/);
  const stop = w.find('point', p => p.kind === 'deep' && !p.hidden && !w.find('station', s => s.point === p.id))!; w.tx(() => { H().point = stop.id; H().docked = null; }); doIt(w, cap, 'hold_stop'); refuses(() => doIt(w, cap, 'travel', { to: 1 }), /already working/); pass(w, c, 23 * HOUR); assert.ok(!w.find('buoy', b => b.point === stop.id && !b.secret)); pass(w, c, 2 * HOUR); assert.ok(w.find('buoy', b => b.point === stop.id && b.player === cap.id));
});
