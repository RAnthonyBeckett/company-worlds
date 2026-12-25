import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, live, Client, pass, person, doIt, fresh, refuses, allScreens } from './util.ts';
import { MIN, HOUR } from '../src/world.ts';
import { shipOf } from '../src/people.ts';

test('two browsers trade in the same universe, and a job finishes while both are closed', async () => {
  const { w, c } = makeWorld({ size: 'medium', seed: 5 }), { app, base } = await live(w);
  const a = new Client(base), b = new Client(base);
  const j = (n: string) => ({ name: n, password: 'long enough', avatar: 'a02', role: 'captain', start: {} });
  assert.equal((await a.call('/api/join', j('Ana'))).status, 200); assert.equal((await b.call('/api/join', j('Ben'))).status, 200);
  const stock = async (x: Client) => (await x.state('market')).screen.panels.find((p: any) => p.title === 'Goods').rows.find((r: any) => r[0] === 'Food')[2];
  const before = await stock(b); await a.order('buy', { good: 'food', qty: 40 });
  assert.equal(await stock(b), before - 40, 'the second browser sees the first one\'s purchase');
  await b.order('buy', { good: 'food', qty: 10 }); assert.equal(await stock(a), before - 50);
  const to = w.get('point', w.find('station', s => s.kind === 'republic' && s.buys.includes('food') && s.point !== w.U.earth)!.point)!.n;
  await a.order('travel', { to }); await app.stop();          // both browsers and the web server are gone
  pass(w, c, 60 * MIN);
  const again = await live(w); a.base = again.base; const s = await a.state('market');
  const me = w.find('player', p => p.name === 'Ana')!; assert.equal(w.get('point', shipOf(w, me)!.point)!.n, to); assert.ok(shipOf(w, me)!.docked);
  const cr = s.frame.credits; await a.order('sell', { good: 'food', qty: 40 }); assert.ok((await a.state()).frame.credits > cr);
  await again.app.stop();
});

test('hidden things never reach a browser', async () => {
  const { w } = makeWorld({ size: 'medium', seed: 5 }), { app, base } = await live(w), a = new Client(base);
  await a.call('/api/join', { name: 'Ana', password: 'long enough', avatar: 'a02', role: 'captain' }); let all = '';
  for (const s of w.D.rows('screens')) all += JSON.stringify(await a.state(s.id));
  for (const p of w.where('point', p => p.hidden)) assert.ok(!all.includes(p.id));
  assert.ok(!/dark|"trap"|secret|scrypt|"pass"/.test(all.replace(/"id":"dark"|Station dark blue|hud_dark/g, '')), 'no secret words');
  const map = (await a.state('map')).screen.panels.find((p: any) => p.k === 'map'); assert.equal(map.points.length, 200);
  const known = Object.keys(w.find('player', p => p.name === 'Ana')!.known).length; assert.equal(map.points.filter((p: any) => p[3]).length, known); assert.ok(known < 200);
  await app.stop();
});

test('the server turns away strangers, forged orders and bad paths', async () => {
  const { w } = makeWorld(), { app, base } = await live(w), a = new Client(base);
  assert.equal((await a.call('/api/state')).status, 401); assert.equal((await a.call('/api/order', { name: 'buy' })).status, 401);
  assert.equal((await a.call('/api/join', { name: 'Ana', password: 'long enough', avatar: 'a02', role: 'captain' }, { origin: 'http://evil.test' })).status, 403);
  assert.equal((await a.call('/art/..%2f..%2fsettings.json')).status, 404); assert.equal((await a.call('/api/host')).status, 403);
  assert.equal((await a.call('/api/join', { name: 'Ana', password: 'short', avatar: 'a02', role: 'captain' })).status, 400);
  await app.stop();
});

test('a trade run earns money, experience and pays tax; mining runs offline', () => {
  const { w, c } = makeWorld({ seed: 3 }); let me = person(w); const s0 = w.get('player', me.id)!.credits;
  const st = w.find('station', s => s.kind === 'republic' && s.point !== w.U.earth && ['food', 'medicine', 'metals', 'silicates'].some(g => s.buys.includes(g)))!, g = ['medicine', 'food', 'metals', 'silicates'].find(g => st.buys.includes(g))!;
  doIt(w, me, 'buy', { good: g, qty: 50 }); doIt(w, me, 'travel', { to: w.get('point', st.point)!.n }); refuses(() => doIt(w, me, 'buy', { good: g, qty: 1 }), /not docked/);
  pass(w, c, HOUR); doIt(w, me, 'sell_all'); me = fresh(w, 'player', me);
  assert.ok(me.credits > s0, `made money: ${me.credits}`); assert.ok(me.xp > 0); assert.ok(me.stats.tax > 0);
  refuses(() => doIt(w, me, 'sell', { good: g, qty: -5 }), /whole number/); refuses(() => doIt(w, me, 'buy', { good: 'fuel', qty: 1e6 }), /only has|room/); refuses(() => doIt(w, me, 'buy_ship', { hull: 'battleship' }), /level 10/);
  const spot = w.where('point', p => !p.hidden && p.bodies.some((b: any) => b.kind === 'belt'))[0]; w.tx(() => { const s = shipOf(w, fresh(w, 'player', me))!; s.point = spot.id; s.docked = null; });
  doIt(w, me, 'mine', { body: spot.bodies.find((b: any) => b.kind === 'belt').id, hours: 2 }); pass(w, c, 3 * HOUR);
  assert.ok(Object.values(shipOf(w, fresh(w, 'player', me))!.cargo).some((n: any) => n > 0)); allScreens(w, me.id);
});

test('a shuttle with standing orders trades by itself', () => {
  const { w, c } = makeWorld({ seed: 3 }); const me = person(w), st = w.find('station', s => s.kind === 'republic' && s.point !== w.U.earth && s.buys.includes('medicine') || s.kind === 'republic' && s.point !== w.U.earth && s.buys.includes('food'))!, g = st.buys.includes('medicine') ? 'medicine' : 'food';
  doIt(w, me, 'standing_add', { side: 'buy', good: g, qty: 50, limit: 60 }); doIt(w, me, 'standing_add', { side: 'sell', good: g, qty: 50, limit: 5 });
  doIt(w, me, 'buy', { good: g, qty: 30 }); doIt(w, me, 'travel', { to: w.get('point', st.point)!.n, loop: true }); const m0 = fresh(w, 'player', me).credits; pass(w, c, 5 * HOUR, HOUR);
  assert.ok(fresh(w, 'player', me).credits > m0); assert.ok(shipOf(w, fresh(w, 'player', me))!.trip);
});
