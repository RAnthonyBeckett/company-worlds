import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens } from './util.ts';
import { DAY, HOUR } from '../src/world.ts';
import { shipOf, planetOf } from '../src/people.ts';
import { hourly, settle } from '../src/planet.ts';
import { projectOf } from '../src/project.ts';

test('a planet goes from tier 1 to 2 using goods a second player delivered', () => {
  const { w, c } = makeWorld({ seed: 4 }); const gov = person(w, 'governor', { start: { gov: 'independent', type: 'lava' } }), cap = person(w, 'captain'); const P = () => planetOf(w, fresh(w, 'player', gov))!;
  // Lava worlds have next to no volatiles, so the fuel has to come by ship.
  w.tx(() => { P().stock = { food: 6000, medicine: 500 }; w.get('player', gov.id)!.credits = 200000; w.get('player', cap.id)!.credits = 100000; }); doIt(w, gov, 'tier_start'); doIt(w, gov, 'policy', { good: 'fuel', mode: 'buy', upto: 1000, keep: 0 }); doIt(w, gov, 'mix', { volatiles: 0, metals: 45, silicates: 30, rares: 10, food: 10, send: 100, r_metals: 100, r_silicates: 100, r_rares: 100 });
  let trips = 0, hauled = 0; const port = w.find('station', s => s.kind === 'republic' && s.sells.includes('fuel'))!, home = w.get('point', P().point)!.n;
  for (let day = 0; day < 45 && P().tier < 2; day++) {
    for (const g of [gov]) doIt(w, g, 'people', { hours: 9 }); w.tx(() => { w.get('player', gov.id)!.xp = Math.max(w.get('player', gov.id)!.xp, 100 * (day + 1)); });
    for (let k = 0; k < 4 && hauled < 150; k++) { const s = shipOf(w, fresh(w, 'player', cap))!; if (s.docked !== port.id) { if (s.point !== port.point) { doIt(w, cap, 'travel', { to: w.get('point', port.point)!.n, dock: port.id }); pass(w, c, 2 * HOUR); } else doIt(w, cap, 'dock', { at: port.id }); }
      doIt(w, cap, 'buy', { good: 'fuel', qty: 50 }); if (shipOf(w, fresh(w, 'player', cap))!.tank < 25) doIt(w, cap, 'refuel'); if (P().point !== port.point) { doIt(w, cap, 'travel', { to: home }); pass(w, c, 2 * HOUR); } doIt(w, cap, 'dock', { at: P().id }); doIt(w, cap, 'sell', { good: 'fuel', qty: 50 }); hauled += 50; trips++; }
    try { doIt(w, gov, 'tier_deliver'); } catch { /* nothing new in store today */ } pass(w, c, 8 * HOUR);
  }
  assert.equal(P().tier, 2, `after ${trips} trips; ${JSON.stringify(projectOf(w, P().id)?.got)}`); assert.ok(hauled >= 100); allScreens(w, gov.id); allScreens(w, cap.id);
});

test('output per hour matches the timeline table at every tier', () => {
  const { w } = makeWorld({ seed: 4 }); const gov = person(w, 'governor', { start: { gov: 'independent', type: 'rocky' } }), p = planetOf(w, gov)!; p.pop = 500; p.buildings = { mine: 1, factory: 2, powerplant: 4 };
  for (const [t, want] of [[1, 400], [2, 600], [3, 900], [4, 1350], [5, 2025], [6, 3037.5]]) { p.tier = t; assert.ok(Math.abs(hourly(w, p).base - want) <= 1.5); }
});

test('people suffer from hunger and long hours, and recover', () => {
  const { w, c } = makeWorld({ seed: 4 }); const gov = person(w, 'governor', { start: { gov: 'republic', type: 'iron' } }), P = () => { const p = planetOf(w, fresh(w, 'player', gov))!; settle(w, p); return p; };
  const m0 = P().morale; doIt(w, gov, 'people', { ration: 50, hours: 14, policing: 10, tax: 25 }); pass(w, c, 10 * DAY, DAY); assert.ok(P().morale < m0 - 25); assert.ok(P().unrest > 50); assert.ok(fresh(w, 'player', gov).alignment < 0);
  doIt(w, gov, 'people', { ration: 120, hours: 8, policing: 30, tax: 5 }); w.tx(() => { P().stock.food = 9000; }); pass(w, c, 14 * DAY, DAY); assert.ok(P().morale > 60); assert.ok(P().unrest < 40);
  assert.ok(P().quota.need > 0); refuses(() => doIt(w, gov, 'probe', { body: 'x' }), /tier 3/);
});

test('building queues, takes materials, and finishes while nobody watches', () => {
  const { w, c } = makeWorld({ seed: 4 }); const gov = person(w, 'governor'), P = () => planetOf(w, fresh(w, 'player', gov))!; w.tx(() => { Object.assign(P().stock, { alloy: 600, composite: 400, fuel: 400, circuitry: 300 }); });
  const alloy = P().stock.alloy; doIt(w, gov, 'build', { id: 'housing' }); doIt(w, gov, 'build', { id: 'powerplant' }); assert.ok(P().stock.alloy < alloy); refuses(() => doIt(w, gov, 'build', { id: 'shield' }), /tier 3/); pass(w, c, 2 * DAY, DAY);
  assert.equal(P().buildings.housing, 1); assert.equal(P().buildings.powerplant, 1); allScreens(w, gov.id); doIt(w, gov, 'collect');
});
