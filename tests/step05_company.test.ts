import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens } from './util.ts';
import { DAY } from '../src/world.ts';
import { startInfo } from '../src/start_info.ts';
import { membership, company } from '../src/people.ts';

/** A company with a lead officer who runs a station, and one empty world under it. */
function firm(seed = 5) {
  const { w, c } = makeWorld({ seed }), boss = person(w, 'commander', { start: { kind: 'orbital' } }); w.tx(() => { w.get('player', boss.id)!.credits += 9000; }); doIt(w, boss, 'found_company', { name: 'Slow Lantern' });
  const co = () => company(w, fresh(w, 'player', boss))!, st = () => w.get('station', fresh(w, 'player', boss).station)!, code = (role: string, place?: string) => doIt(w, boss, 'gen_code', { role, place }).q.code as string;
  const alive = (...who: any[]) => (days: number) => pass(w, c, 0) ?? void Array.from({ length: days }, () => { pass(w, c, DAY); for (const p of who) doIt(w, p, 'settings', {}); }); return { w, c, boss, co, st, code, alive };
}
const P = (w: any, id: string) => w.get('planet', id)!;

test('a code works once, runs out after seven days, and is stored only as a hash', () => {
  const { w, c, boss, st, code } = firm(), world = st().orbits, k = code('governor', world); assert.ok(!JSON.stringify([...w.table('invite_code').values()]).includes(k.replace('-', '')));
  const info = startInfo(w, { picture: () => null } as any, k); assert.equal(info.invite.company, 'Slow Lantern'); assert.equal(info.invite.needs_start, false); refuses(() => person(w, 'captain', { code: k }), /for a Planetary Governor/);
  const g = person(w, 'governor', { code: k.toLowerCase() }); assert.equal(g.planet, world); assert.equal(P(w, world).origin, 'granted_by_company'); refuses(() => person(w, 'governor', { code: k }), /does not work/); assert.equal(w.where('player', p => p.role === 'governor').length, 1);
  const k2 = code('captain'); pass(w, c, 7.1 * DAY, DAY); refuses(() => person(w, 'captain', { code: k2 }), /does not work/); allScreens(w, boss.id); allScreens(w, g.id);
  refuses(() => doIt(w, g, 'gen_code', { role: 'captain' }), /officer/);
});
test('4.2 row 1: a granted holding can be taken back at any time', () => {
  const { w, boss, st, code } = firm(), world = st().orbits, g = person(w, 'governor', { code: code('governor', world) }); doIt(w, boss, 'take_back', { id: world }); assert.equal(P(w, world).owner, null); assert.equal(fresh(w, 'player', g).planet, null); assert.equal(P(w, world).status, 'caretaker'); assert.equal(company(w, fresh(w, 'player', g))!.name, 'Slow Lantern');
  doIt(w, boss, 'assign', { id: world, to: g.name }); assert.equal(P(w, world).owner, g.id);
});
test('4.2 row 2: leaving or being kicked costs a granted holding, but not money or level, and they can start again', () => {
  for (const how of ['leave', 'kick']) { const { w, boss, st, code } = firm(), world = st().orbits, g = person(w, 'governor', { code: code('governor', world) }), before = fresh(w, 'player', g).credits; w.tx(() => { w.get('player', g.id)!.xp = 900; });
    how === 'leave' ? doIt(w, g, 'leave_company') : doIt(w, boss, 'kick', { id: g.id }); const now = fresh(w, 'player', g); assert.equal(now.planet, null); assert.equal(now.credits, before); assert.equal(now.xp, 900); assert.equal(P(w, world).company, fresh(w, 'player', boss) && company(w, fresh(w, 'player', boss))!.id); allScreens(w, g.id);
    doIt(w, g, 'start_again', { gov: 'independent', type: w.find('planet', p => p.status === 'free' && !w.find('station', s => s.point === p.point && s.owner))!.type }); assert.ok(fresh(w, 'player', g).planet); assert.equal(fresh(w, 'player', g).credits, before, 'no second starting grant'); }
});
test('4.2 rows 3 and 4: a founder keeps their holding while active, and the company may take it after a month of silence', () => {
  const { w, boss, code, alive } = firm(), g = person(w, 'governor'), world = g.planet; doIt(w, g, 'use_code', { code: code('governor') }); assert.equal(P(w, world).company, company(w, fresh(w, 'player', boss))!.id); assert.equal(P(w, world).origin, 'founded_by_player');
  refuses(() => doIt(w, boss, 'take_back', { id: world }), /founded/); doIt(w, g, 'leave_company'); assert.equal(P(w, world).owner, g.id); assert.equal(P(w, world).company, null); doIt(w, g, 'use_code', { code: code('governor') });
  alive(boss)(29); refuses(() => doIt(w, boss, 'take_back', { id: world }), /30 days/); alive(boss)(2); doIt(w, boss, 'take_back', { id: world }); assert.equal(P(w, world).owner, null); assert.equal(P(w, world).origin, 'founded_by_player', 'the origin never changes');
});
test('4.2 rows 5 and 6: autopilot after two weeks, and a loner’s holding opens to new players after a month', () => {
  const { w, c } = makeWorld({ seed: 3 }), g = person(w, 'governor'), world = g.planet, com = person(w, 'commander', { start: { kind: 'deep' } }), post = com.station; doIt(w, g, 'build', { id: 'housing' }); doIt(w, g, 'build', { id: 'farm' });
  pass(w, c, 13 * DAY, DAY); assert.ok(!P(w, world).autopilot); assert.equal(P(w, world).buildings.farm, 1); pass(w, c, 1.5 * DAY, DAY); assert.ok(P(w, world).autopilot); const food = P(w, world).stock.metals; pass(w, c, DAY); assert.ok(P(w, world).stock.metals !== food, 'work goes on'); w.tx(() => { P(w, world).queue.push({ row: 'housing' }); }); pass(w, c, 2 * DAY, DAY); assert.ok(!P(w, world).queue[0].job, 'nothing new is built');
  doIt(w, g, 'settings', {}); assert.ok(!P(w, world).autopilot, 'coming back ends it'); pass(w, c, 13.5 * DAY, DAY); assert.equal(P(w, world).owner, g.id); assert.ok(w.get('station', post)!.open); const n = person(w, 'commander', { start: { kind: 'deep' } }); assert.equal(n.station, post, 'a newcomer gets the empty station');
  pass(w, c, 18 * DAY, DAY); assert.equal(P(w, world).owner, null); assert.equal(P(w, world).status, 'free'); assert.equal(fresh(w, 'player', g).planet, null); doIt(w, g, 'start_again', { gov: 'republic', type: P(w, world).type }); assert.ok(fresh(w, 'player', g).planet);
});
test('4.2 row 7: when the only officer is gone a month, rank passes to the longest-serving active member', () => {
  const { w, boss, code, alive } = firm(), quiet = person(w, 'captain', { code: code('captain') }), a = person(w, 'captain', { code: code('captain') }); alive(a)(1); const b = person(w, 'captain', { code: code('captain') });
  alive(a, b)(28); assert.equal(membership(w, fresh(w, 'player', a))!.rank, 'member'); alive(a, b)(3); assert.equal(membership(w, fresh(w, 'player', a))!.rank, 'officer'); assert.equal(membership(w, fresh(w, 'player', b))!.rank, 'member'); assert.equal(membership(w, fresh(w, 'player', quiet))!.rank, 'member'); assert.equal(company(w, fresh(w, 'player', boss))!.lead, a.id);
});
test('planned time away pauses the clocks, up to 60 days', () => {
  const { w, c } = makeWorld({ seed: 3 }), g = person(w, 'governor'); doIt(w, g, 'away', { days: 400 }); pass(w, c, 59 * DAY, DAY); assert.ok(!P(w, g.planet).autopilot); pass(w, c, 13 * DAY, DAY); assert.ok(!P(w, g.planet).autopilot); pass(w, c, 3 * DAY, DAY); assert.ok(P(w, g.planet).autopilot);
});
test('treasury, requests, treaties and closing down', () => {
  const { w, boss, co } = firm(), x = person(w, 'captain'), y = person(w, 'captain'); doIt(w, x, 'ask_join', { id: co().id }); allScreens(w, boss.id); doIt(w, boss, 'answer_join', { id: w.all('join_request')[0].id, yes: true }); doIt(w, x, 'donate', { qty: 500 }); assert.equal(co().treasury, 500); refuses(() => doIt(w, x, 'pay_member', { id: x.id, qty: 5 }), /officer/); doIt(w, boss, 'pay_member', { id: x.id, qty: 200 }); assert.equal(co().treasury, 300);
  doIt(w, y, 'found_company', { name: 'Other Lot' }); const o = company(w, fresh(w, 'player', y))!; doIt(w, boss, 'treaty', { id: o.id }); doIt(w, y, 'treaty', { id: co().id }); assert.ok(w.all('treaty')[0].signed); allScreens(w, y.id); doIt(w, boss, 'end_treaty', { id: w.all('treaty')[0].id }); assert.equal(co().trust, 35);
  doIt(w, y, 'leave_company'); assert.ok(!w.get('company', o.id)); doIt(w, boss, 'leave_company'); assert.equal(membership(w, fresh(w, 'player', x))!.rank, 'officer');
});
