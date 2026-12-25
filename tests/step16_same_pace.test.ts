import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens } from './util.ts';
import { Hand, told } from './crew.ts';
import { DAY, HOUR, MIN } from '../src/world.ts';
import { xp } from '../src/people.ts';
import { moduleWork, jumpSeconds } from '../src/pace.ts';
import { preyOf } from '../src/early.ts';
import { distances } from '../src/map.ts';

const play = (role: string, seed: number, days: number, start: any = {}, size = 'medium') => { const { w, c } = makeWorld({ size, seed }), h = new Hand(w, c, role, start); h.play(days); console.log(`${role} ${start.kind ?? ''} seed ${seed}: ${told(h)}`); return h; };
/** The same moments for everybody: level 2 about ten minutes in, the first big step about half an hour in, level 3 before the first day is out, and then slower. */
function same(h: Hand, big: string) {
  const m = h.marks, t = told(h); assert.ok(m.L2 >= 4 && m.L2 <= 20, `level 2: ${t}`); assert.ok(m[big] >= 10 && m[big] <= 60, `first big step: ${t}`); assert.ok(m.L3 >= 45 && m.L3 <= 1440, `level 3: ${t}`); assert.ok(m.L4 >= 1440 && m.L4 <= 10 * 1440, `level 4: ${t}`); assert.ok(!(m.L5 < 5 * 1440), `level 5 takes most of a week or more: ${t}`);
  assert.ok(h.early >= 6, `${h.early} first times in the first sitting`); assert.equal(h.w.all('company').length, 0, 'alone all the way'); allScreens(h.w, h.id.id);
}
for (const seed of [11, 5, 7]) {
  test(`a lone captain, map ${seed}: the first half hour, the first day, the first ten`, { timeout: 120_000 }, () => { const h = play('captain', seed, 10); assert.ok(h.marks.gear <= 30); assert.ok(h.marks.move <= 6, 'the first trip is short'); same(h, 'ship2'); });
  test(`a lone pirate, map ${seed}: the first half hour, the first day, the first ten`, { timeout: 120_000 }, () => { const h = play('pirate', seed, 10); assert.ok(h.marks.robbed <= 5, 'somebody to rob within minutes'); assert.ok(h.marks.fenced <= 20); same(h, 'ship2'); });
  for (const kind of ['orbital', 'deep']) test(`a lone commander, ${kind}, map ${seed}: the first half hour, the first day, the first ten`, { timeout: 120_000 }, () => { const h = play('commander', seed, 10, { kind }); assert.ok(h.marks.module <= 1, 'the first module inside a minute'); assert.ok(h.marks.four <= 20); same(h, 'repair'); if (h.st.queue[0] && !h.st.queue[0].job) { const n = h.built; for (let d = 0; d < 2; d++) { h.can('hail'); h.till(h.min + 1440); } h.count(); assert.ok(h.built > n, `a wait for material ends in time: ${JSON.stringify(h.st.queue[0])} ${JSON.stringify(h.st.stock)}`); } assert.ok(!h.st.starved); });
}
test('something finishes inside the first minute for a captain and a pirate too', () => {
  for (const role of ['captain', 'pirate']) { const { w, c } = makeWorld({ size: 'medium', seed: 11 }), p = person(w, role), s = () => w.get('ship', fresh(w, 'player', p).ship)!; assert.ok(jumpSeconds(w, s()) < 60); const to = [...distances(w, s().point)].find(x => x[1] === 1 && !w.get('point', x[0])!.hidden)![0]; w.tx(() => { w.get('player', p.id)!.known[to] = 1; }); doIt(w, p, 'travel', { to: w.get('point', to)!.n }); pass(w, c, MIN, 10_000); assert.equal(s().point, to); assert.equal(fresh(w, 'player', p).firsts[role[0] + '_jump'], 1); }
  const { w } = makeWorld(), k = person(w, 'captain'); assert.match(JSON.stringify(fresh(w, 'player', k).alerts), /A first trip: buy/);
});
test('no daily limit until past level 4, and a gentler one after', () => {
  const { w } = makeWorld(), k = person(w, 'captain'), X = w.D.rules.xp, me = () => w.get('player', k.id)!, L = w.D.t.levels.rows; assert.ok(X.free_to_level >= 4);
  const day = () => { let sum = 0; for (let i = 0; i < 40; i++) sum += w.tx(() => xp(w, me(), 'mission', 'job' + i)); return sum; }; for (const lv of [1, 4]) { w.tx(() => { me().xp = L[lv - 1].xp; me().xp_day = null; }); w.tx(() => { X.act.mission = 5; }); assert.equal(Math.round(day()), 200, `level ${lv}: all of it counts`); }
  w.tx(() => { me().xp = L[4].xp; me().xp_day = null; }); const n = day(); assert.ok(n > X.daily_soft_cap && n < 200, `${n}`);
});
test('every role has its own list, and nobody is paid from another role’s', () => {
  const { w } = makeWorld(), lists = new Set(w.D.rows('firsts').map(r => r.who ?? 'governor')); assert.deepEqual([...lists].sort(), ['captain', 'commander', 'governor', 'pirate']); for (const r of w.D.rows('firsts')) if (r.where?.row) assert.ok(['buildings', 'modules'].some(t => w.D.t[t].byId.has(r.where.row)) || [...w.D.t.modules.satellites, ...w.D.t.modules.defences].some((x: any) => x.id === r.where.row), `${r.id} asks for something that exists`);
  for (const role of ['captain', 'pirate', 'commander', 'governor']) { const p = person(w, role); assert.match(JSON.stringify(allScreens(w, p.id).home), /First times, each paid once/); const own = role[0] === 'c' && role !== 'captain' ? 's_' : role[0] + '_'; w.tx(() => w.emit('mined', { player: w.get('player', p.id)!, qty: 5 })); for (const id of Object.keys(fresh(w, 'player', p).firsts ?? {})) assert.ok(id.startsWith(own), `${role} was paid for ${id}`); }
});
test('a freighter can always be called in, one at a time, a little slower each time in a day', () => {
  const { w, c } = makeWorld(), k = person(w, 'commander'), s = () => w.get('station', fresh(w, 'player', k).station)!, a0 = s().stock.alloy; doIt(w, k, 'hail'); refuses(() => doIt(w, k, 'hail'), /already/); pass(w, c, 61_000, 1000); assert.ok(s().stock.alloy > a0 + 30); assert.equal(fresh(w, 'player', k).firsts.s_hail, 1); let last = 0;
  for (let i = 0; i < 20; i++) { doIt(w, k, 'hail'); const j = w.find('job', j => j.kind === 'hail')!, ms = j.ends_at - w.now(); assert.ok(ms >= last && ms <= 45 * MIN); last = ms; pass(w, c, ms + 1000); } assert.equal(last, 45 * MIN); pass(w, c, DAY, HOUR); doIt(w, k, 'hail'); assert.ok(w.find('job', j => j.kind === 'hail')!.ends_at - w.now() <= MIN);
});
test('a pirate hears of a lone trader at once, the goods are flagged, and another turns up after', () => {
  const { w, c } = makeWorld({ size: 'medium', seed: 11 }), k = person(w, 'pirate'), me = () => w.get('player', k.id)!, x = preyOf(w, me())!; assert.ok(x); assert.ok(distances(w, w.get('ship', me().ship)!.point).get(x.point)! <= 3); assert.ok(!w.find('station', s => s.point === x.point && s.kind === 'republic')); assert.match(JSON.stringify(me().alerts), new RegExp(x.name)); const al = me().alignment;
  w.tx(() => { Object.assign(w.get('ship', me().ship)!, { point: x.point, docked: null }); w.get('ship', x.id)!.hp = 1; w.get('ship', x.id)!.shield = 0; }); doIt(w, k, 'attack', { ship: x.id }); for (let i = 0; i < 30 && !w.get('battle', me().battle)?.over; i++) doIt(w, k, 'fight', { posture: 'press', target: 'weapons', special: 'demand' }); assert.equal(w.all('battle')[0].units.length, 2, 'a ship that has given up does not call for help'); doIt(w, k, 'fight_done'); assert.ok(Object.keys(w.get('ship', me().ship)!.stolen).length, 'flagged'); assert.ok(me().alignment < al, 'it costs your name, as any robbery does'); assert.ok(!preyOf(w, me())); pass(w, c, 5 * MIN, MIN); assert.ok(preyOf(w, me())); assert.notEqual(preyOf(w, me())!.id, x.id);
  assert.ok(w.get('battle', me().battle) === undefined); const cap = person(w, 'captain'); assert.ok(!preyOf(w, w.get('player', cap.id)!));
});
test('modules start in seconds and stretch smoothly', () => {
  const { w } = makeWorld(), k = person(w, 'commander'), s = w.get('station', fresh(w, 'player', k).station)!, ms = (id: string) => moduleWork(w, s, w.D.row('modules', id)).ms; assert.ok(ms('storage') <= 30_000);
  for (const id of ['storage', 'housing', 'dock', 'power']) { let last = 0; for (let l = 1; l <= 6; l++) { w.tx(() => { w.get('player', k.id)!.xp = w.D.t.levels.rows[l - 1].xp; }); const now = ms(id); assert.ok(now > last && (!last || now < last * 4), `${id} at level ${l}`); last = now; s.modules.push({ id: 'x' + l + id, row: id }); } assert.ok(last <= DAY); }
  const J = w.D.rows('ships').map(h => jumpSeconds(w, { hull: h.id })); for (let i = 1; i < J.length; i++) assert.ok(J[i] >= J[i - 1], 'bigger is never quicker'); assert.equal(J.at(-1), 120);
});
test('the best-run lone captain does not break prices: trade slows down once the price gaps nearby are used up', { timeout: 120_000 }, () => {
  const { w, c } = makeWorld({ size: 'medium', seed: 11 }), h = new Hand(w, c, 'captain'), two = (d: number, n: number) => Array.from({ length: n }, (_, i) => [(d + i) * 1440, 120] as [number, number]), worth = () => w.ledger(h.id.id, 1e6).filter((l: any) => /^Sold|^Bought \d|^Fuel at|tax/.test(l.why)).reduce((a: number, l: any) => a + l.delta, 0);
  h.play(7, two(0, 7)); const first = worth(); h.play(28, two(7, 21)); const later = (worth() - first) / 21; console.log('trade a day: first week', Math.round(first / 7), 'after', Math.round(later)); assert.ok(later < first / 7); assert.ok(later * 180 < w.D.row('ships', 'battleship').price, 'half a year of it does not buy the biggest ship');
});
