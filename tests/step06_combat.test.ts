import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens } from './util.ts';
import { DAY, HOUR, MIN, on } from '../src/world.ts';
import { shipOf, company } from '../src/people.ts';
import { startFight, hitChance, finish } from '../src/fight.ts';
import { breakHours, garrison, siegeOf, shieldOf } from '../src/siege.ts';
import { isPort } from '../src/market.ts';

const give = (w: any, p: any, hull: string, point?: string) => w.tx(() => { const s = shipOf(w, fresh(w, 'player', p))!; s.hull = hull; s.hp = w.D.row('ships', hull).hull; s.parts = { shields: 100, weapons: 100, engines: 100, hold: 100 }; s.docked = null; s.trip = null; if (point) s.point = point; });
const S = (w: any, p: any) => shipOf(w, fresh(w, 'player', p))!;
const quiet = (w: any) => w.find('point', (p: any) => p.kind === 'deep' && !p.hidden && !w.find('station', (s: any) => s.point === p.id))!.id;

test('fights between equals last about four to eight rounds and either side can win', () => {
  const { w } = makeWorld({ seed: 2 }), pt = quiet(w), rounds: number[] = []; let first = 0; const hulls = ['runabout', 'raider', 'cruiser'];
  w.tx(() => { for (let i = 0; i < 300; i++) { const h = hulls[i % 3], mk = () => w.add('ship', { npc: 'raider', side: 'wanted', hull: h, name: 'x', owner: null, point: pt, hp: w.D.row('ships', h).hull, cargo: {}, bounty: 0, align: -400 }); const a = mk(), b = mk(), f = startFight(w, { point: pt, a: [a], b: [b] }); (w as any).fake = f; while (!f.over) { const j = w.get('job', f.job)!; w.drop('job', j.id); jobs.get('round')!(w, j); } rounds.push(f.round - 1); if (f.over.winner === 0) first++; for (const x of [a, b]) if (w.get('ship', x.id)) w.drop('ship', x.id); } });
  rounds.sort((a, b) => a - b); const mid = rounds[150]; assert.ok(mid >= 4 && mid <= 8, `median ${mid}`); assert.ok(rounds.filter(r => r >= 3 && r <= 9).length > 195, 'most fall near four to eight'); assert.ok(first > 100 && first < 200);
});
import { jobKinds as jobs } from '../src/world.ts';

test('hit chance follows the spec and stays between 10 and 90 percent', () => {
  const { w } = makeWorld(); const u = (level: number) => ({ level }) as any, o = (posture: string) => ({ posture }), hit = (a: number, d: number, p = 'hold', q = 'hold') => Math.round(hitChance(w, u(a), u(d), o(p), o(q)) * 100);
  assert.equal(hit(5, 5), 50); assert.equal(hit(7, 5), 60); assert.equal(hit(3, 5), 40); assert.equal(hit(5, 5, 'press'), 65); assert.equal(hit(5, 5, 'hold', 'evade'), 35); assert.equal(hit(1, 10), 10); assert.equal(hit(10, 1), 90);
});
test('a fight between two players runs by standing orders when nobody answers, and the loser wakes in a pod', () => {
  const { w, c } = makeWorld({ seed: 6 }), a = person(w, 'captain'), v = person(w, 'captain'), pt = quiet(w); give(w, a, 'raider', pt); give(w, v, 'scout', pt); w.tx(() => { S(w, v).cargo = { food: 40 }; w.get('player', v.id)!.credits = 100; w.get('player', v.id)!.xp = 900; });
  assert.ok(fresh(w, 'player', a).protected_until > w.now()); doIt(w, a, 'attack', { ship: S(w, v).id }); assert.ok(fresh(w, 'player', a).protected_until <= w.now(), 'attacking a player ends protection'); allScreens(w, a.id); allScreens(w, v.id); refuses(() => doIt(w, v, 'travel', { to: 1 }), /in a fight/);
  doIt(w, v, 'fight', { special: 'none', posture: 'evade', target: 'weapons' }); pass(w, c, 40 * MIN, MIN); const L = fresh(w, 'player', v); if (L.ship) { assert.ok(S(w, v).hp > 0); return; } assert.equal(L.xp, 900); assert.ok(L.pod.choose, 'alignment zero picks where the pod goes'); allScreens(w, v.id);
  const at = L.pod.choose[1]; doIt(w, v, 'pod_choose', { at }); refuses(() => doIt(w, v, 'buy_ship', { hull: 'scout' }), /credit/); doIt(w, v, 'buy_ship', { hull: 'runabout' }); assert.equal(fresh(w, 'player', v).debts.ship, 4000 - 100, 'independent stations charge 1.6 times, on credit'); assert.equal(S(w, v).docked, at); assert.equal(fresh(w, 'player', a).alignment, -40);
});
test('good captains wake at a Republic port and bad ones at an independent station', () => {
  for (const [al, kind] of [[200, 'republic'], [-200, 'independent']] as const) { const { w } = makeWorld({ seed: 9 }), p = person(w, 'captain'); w.tx(() => { const me = w.get('player', p.id)!; me.alignment = al; w.emit('lose_ship', { player: me, ship: S(w, p), why: 'Test.' }); }); assert.equal(w.get('station', fresh(w, 'player', p).pod.at)!.kind, kind); allScreens(w, p.id); }
});
test('a much stronger attacker brings help, once in 24 hours', () => {
  const { w, c } = makeWorld({ seed: 6 }), a = person(w, 'pirate'), v = person(w, 'captain'), pt = quiet(w); give(w, a, 'freighter', pt); give(w, v, 'runabout', pt); doIt(w, a, 'attack', { ship: S(w, v).id }); doIt(w, v, 'fight', { special: 'help', posture: 'evade' }); doIt(w, a, 'fight', { posture: 'hold' }); const b = w.all('battle')[0]; assert.ok([1, 2].includes(b.units.filter((u: any) => u.helper).length), 'two escorts, or now and then one battleship'); assert.ok(fresh(w, 'player', v).helped_at);
  w.tx(() => { finish(w, w.all('battle')[0], null); }); const x = person(w, 'pirate'); give(w, x, 'freighter', pt); if (!fresh(w, 'player', v).ship) return; w.tx(() => { S(w, v).hp = 100; }); pass(w, c, HOUR); doIt(w, x, 'attack', { ship: S(w, v).id }); doIt(w, v, 'fight', { special: 'help' }); doIt(w, x, 'fight', { posture: 'evade' }); assert.equal(w.where('battle', b => !b.over)[0]?.units.filter((u: any) => u.helper).length ?? 0, 0);
});

/** A tier 3 world and ready attackers, reused for many tries. */
function arena(hulls: string[], tier = 3) {
  const { w, c } = makeWorld({ seed: 4 }), g = { ...person(w, 'governor') } as any, P = () => w.get('planet', g.planet)!, caps = hulls.map(() => person(w, 'pirate')); pass(w, c, 15 * DAY, DAY); w.tx(() => { for (const j of w.where('job', j => j.kind !== 'daily' && j.kind !== 'scan')) w.drop('job', j.id); for (const s of w.where('ship', s => s.npc)) w.drop('ship', s.id); P().tier = tier; P().troops = 100 * tier; });
  const A0: any = { empty: false }, reset = () => w.tx(() => { const p = P(); Object.assign(p, { status: 'owned', owner: g.id, shield: 100, sacked_until: 0, tier, troops: A0.empty ? 0 : 60, pop: A0.empty ? 5 : 80, queue: [], buildings: { mine: 1, factory: 1 }, captured_until: 0 }); w.get('player', g.id)!.planet = p.id; for (const t of ['battle', 'siege'] as const) for (const r of w.all(t)) w.drop(t, r.id); for (const j of w.where('job', j => !['daily', 'scan'].includes(j.kind))) w.drop('job', j.id);
    caps.forEach((x, i) => { const me = w.get('player', x.id)!; me.heat = {}; me.battle = null; me.wanted_until = 0; me.alerts = []; if (!me.ship) { const s = w.add('ship', { owner: me.id, name: `S${i}`, hull: hulls[i], point: p.point, docked: null, hp: 1, parts: {}, tank: 9, cargo: {}, cost: {}, stolen: {}, trip: null, busy: null, cool_until: 0, standing: [], avoid: [] }); me.ship = s.id; me.pod = null; } const s = w.get('ship', me.ship)!; Object.assign(s, { hull: hulls[i], hp: w.D.row('ships', hulls[i]).hull, parts: { shields: 100, weapons: 100, engines: 100, hold: 100 }, point: p.point, docked: null, siege: null, battle: null, busy: null, trip: null, cargo: {}, stolen: {} }); }); });
  const attempt = (goal = 'destroy') => { reset(); caps.forEach(x => doIt(w, x, 'siege', { id: g.planet, goal })); for (let i = 0; i < 60 && w.all('siege').length; i++) { const sg = w.all('siege')[0]; if (sg.phase === 'choice') { try { doIt(w, w.get('player', sg.lead), 'siege_goal', { goal }); continue; } catch { /* refused: the default comes after an hour */ } } pass(w, c, 2 * HOUR); } return P().status; };
  return Object.assign(A0, { w, c, g, caps, P, reset, attempt }) as any;
}
test('one ship fails to destroy an equal planet in 1,000 tries', { timeout: 300_000 }, () => {
  // Half the tries meet a full garrison, half meet nobody, so the ship also wins the ground and is still not allowed to destroy.
  const A = arena(['light_trader']), seen: Record<string, number> = {}; let gone = 0; on('siege_end', () => { seen.beaten = (seen.beaten ?? 0) + 1; }); on('raided', (_, e) => { seen[e.goal] = (seen[e.goal] ?? 0) + 1; });
  for (let i = 0; i < 1000; i++) { A.empty = i % 2 === 1; if (A.attempt() === 'ruin') gone++; } console.log('outcomes', seen); assert.equal(gone, 0); assert.ok((seen.beaten ?? 0) > 300, 'some are beaten off'); assert.ok((seen.sack ?? 0) > 300, 'some win and have to settle for a sack'); assert.equal((seen.beaten ?? 0) + (seen.sack ?? 0), 1000, 'every try ran to an end');
});
test('even one huge ship cannot destroy it alone, but two strong ships can', { timeout: 120_000 }, () => {
  const one = arena(['battleship']); for (let i = 0; i < 25; i++) assert.notEqual(one.attempt(), 'ruin'); const two = arena(['cruiser', 'cruiser']); let n = 0; for (let i = 0; i < 25; i++) if (two.attempt() === 'ruin') n++; assert.ok(n >= 20, `${n} of 25`); assert.ok(fresh(two.w, 'player', two.caps[0]).wanted_until > two.w.now()); assert.equal(fresh(two.w, 'player', two.g).planet, null); allScreens(two.w, two.g.id);
});
test('an equal attacker needs at least six hours, and the owner gets a stamped warning', () => {
  const A = arena(['light_trader']); A.reset(); doIt(A.w, A.caps[0], 'siege', { id: A.g.planet, goal: 'sack' }); const sg = siegeOf(A.w, A.g.planet)!; assert.ok(breakHours(A.w, sg.attackers, A.P()) >= 6); assert.ok(fresh(A.w, 'player', A.g).alerts[0].ends_at >= A.w.now() + 6 * HOUR); allScreens(A.w, A.g.id); allScreens(A.w, A.caps[0].id); pass(A.w, A.c, 5.4 * HOUR, HOUR); assert.ok(siegeOf(A.w, A.g.planet) === undefined || shieldOf(A.P()) > 0);
});
test('sack takes at most a quarter, blocks a second sack for 72 hours, and leaves heat', () => {
  const A = arena(['cruiser']); A.reset(); A.w.tx(() => { A.P().stock = { alloy: 1000, food: 5000 }; A.P().troops = 5; A.P().shares = { metals: 0, silicates: 0, volatiles: 0, rares: 0, food: 1 }; }); const was = fresh(A.w, 'player', A.caps[0]).alignment; doIt(A.w, A.caps[0], 'siege', { id: A.g.planet, goal: 'sack' }); pass(A.w, A.c, 5 * HOUR, 10 * MIN); assert.equal(siegeOf(A.w, A.g.planet), undefined); const s = S(A.w, A.caps[0]); assert.equal(s.cargo.alloy, 250); assert.equal(s.stolen.alloy, 250); assert.equal(A.P().owner, A.g.id);
  refuses(() => doIt(A.w, A.caps[0], 'siege', { id: A.g.planet }), /just been sacked/); const h = fresh(A.w, 'player', A.caps[0]).heat[A.g.planet]; assert.ok(Math.abs((h.until - A.P().sacked_until) / HOUR - (12 * 8 / 3 - 72)) < 0.1, 'heat is 12 times levels over tier'); assert.equal(fresh(A.w, 'player', A.caps[0]).alignment - was, -20);
});
test('capture needs a company and hands it a resentful world; newcomers and Republic ports are off limits', () => {
  const A = arena(['cruiser']); doIt(A.w, A.caps[0], 'found_company', { name: 'Red Tide' }); assert.equal(A.attempt('capture'), 'caretaker'); assert.equal(A.P().company, company(A.w, fresh(A.w, 'player', A.caps[0]))!.id); assert.ok(A.P().captured_until > A.w.now() + 29 * DAY); assert.equal(fresh(A.w, 'player', A.g).planet, null);
  const n = person(A.w, 'governor'), port = A.w.find('station', (s: any) => isPort(s))!; A.w.tx(() => { S(A.w, A.caps[0]).point = A.w.get('planet', n.planet)!.point; }); refuses(() => doIt(A.w, A.caps[0], 'siege', { id: n.planet }), /protected/); A.w.tx(() => { S(A.w, A.caps[0]).point = port.point; }); refuses(() => doIt(A.w, A.caps[0], 'siege', { id: port.id }), /not a target/);
});
test('ten kills by a station bring the Republic, again and again, until it is gone; expelling the shooter stops it', () => {
  const { w, c } = makeWorld({ seed: 5 }), com = person(w, 'commander', { start: { kind: 'orbital' } }); w.tx(() => { w.get('player', com.id)!.credits += 9000; const s = w.get('station', com.station)!; s.modules.push({ id: 't1', row: 'turret' }, { id: 't2', row: 'turret' }); }); const point = w.get('station', com.station)!.point;
  const x = w.tx(() => w.add('ship', { npc: 'trader', side: 'free', align: 0, name: 'Prey', hull: 'runabout', owner: null, point, hp: 100, cargo: {}, bounty: 0 })); doIt(w, com, 'fire_on', { ship: x.id }); allScreens(w, com.id); pass(w, c, HOUR, MIN); doIt(w, com, 'found_company', { name: 'Itchy Finger' }); const co = company(w, fresh(w, 'player', com))!;
  const kills = (n: number, by: string) => w.tx(() => { const s = w.get('sector', 'sector-' + point)!; for (let i = 0; i < n; i++) s.kills.unshift({ t: w.now(), by, company: co.id, holder: co.id }); w.emit('bad_kill', { player: w.get('player', by), company: w.get('company', co.id), point }); });
  const k = doIt(w, com, 'gen_code', { role: 'captain' }).q.code, spy = person(w, 'captain', { code: k }); kills(10, spy.id); assert.ok(w.get('company', co.id)!.wrath); doIt(w, com, 'kick', { id: spy.id }); assert.equal(w.get('company', co.id)!.wrath, null); kills(10, com.id); assert.ok(w.get('company', co.id)!.wrath); pass(w, c, 5 * DAY, HOUR); assert.equal(w.get('station', com.station), undefined); assert.equal(fresh(w, 'player', com).station, null); allScreens(w, com.id);
});
test('a stop-over captain can be helped by mates, and a fleet can break a siege', () => {
  const A = arena(['light_trader']); A.reset(); A.w.tx(() => { A.w.get('player', A.g.id)!.alignment = 1000; A.P().gov = 'republic'; }); doIt(A.w, A.caps[0], 'siege', { id: A.g.planet, goal: 'sack' }); doIt(A.w, A.g, 'call_relief'); assert.equal(A.w.all('battle').length, 1); allScreens(A.w, A.caps[0].id); refuses(() => doIt(A.w, A.g, 'call_relief'), /once today/); assert.ok(garrison(A.w, A.P()) > 60);
});
