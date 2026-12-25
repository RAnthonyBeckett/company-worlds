import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, person, doIt, fresh, refuses, pass, emptyArt, live } from './util.ts';
import { Art } from '../src/art.ts';
import { build } from '../src/screens.ts';
import { DAY, HOUR, MIN } from '../src/world.ts';
import { shipOf } from '../src/people.ts';
import { newShip } from '../src/ship.ts';
import { resolve, placing, oddsFor, card, nextRace, raceRec, likeness, cancelRace, formNow, mix, KINDS } from '../src/races.ts';

const cash = (w: any, p: any) => fresh(w, 'player', p).credits;
const rich = (w: any, ...ps: any[]) => w.tx(() => { for (const p of ps) { const x = w.get('player', p.id); x.xp = 200; x.credits = 20000; } });
const view = (w: any, p: any) => build({ w, me: w.get('player', p.id)!, q: { tab: 'races' }, art: new Art(w.D, emptyArt()) } as any, 'casino').panels as any[];
const racer = (w: any, hull: string, id = 'p-x') => { const p = person(w, 'captain'); let s: any; w.tx(() => { s = newShip(w, w.get('player', p.id)!, hull, shipOf(w, fresh(w, 'player', p))!.point); }); return { ...likeness(w, fresh(w, 'player', p), s, 'steady'), id }; };
/** Moves to just after a race has begun taking bets. */
const early = (w: any, c: any) => { const P = w.D.t.races.period_minutes * MIN; pass(w, c, P - w.now() % P + 5000); };

test('the resolver gives the same race for the same seed, and a plan can change from one leg to the next', () => {
  const { w, D } = makeWorld(), T = D.t.races, k = card(w, 1234), a = resolve(T, 77, k.field, k.course); assert.deepEqual(a, resolve(T, 77, k.field, k.course)); assert.notDeepEqual(a, resolve(T, 78, k.field, k.course)); assert.ok(k.course.length >= 5 && k.course.length <= 8 && k.field.length >= 6 && k.field.length <= 8);
  const plans = k.course.map((_, li) => k.field.map((e, i) => (li === 3 && i === 0 ? (e.plan === 'push' ? 'careful' : 'push') : undefined))), b = resolve(T, 77, k.field, k.course, plans); a.forEach((l, li) => l.forEach((t, i) => (li === 3 && i === 0 ? assert.notEqual(t, b[li][i]) : assert.equal(t, b[li][i]))));
  for (const x of w.where('point', p => p.hidden)) assert.ok(x.name === 'Unknown'); for (let n = 1; n < 300; n++) assert.ok(card(w, n).course.every(l => l.at !== 'Unknown'));
});
test('every kind of bet lands within 1.5 points of the listed edge, over many fields and courses', { timeout: 60_000 }, () => {
  const { w, D } = makeWorld(), T = D.t.races, back: any = { win: 0, place: 0, show: 0 }, staked: any = { win: 0, place: 0, show: 0 }, runs = 4500, t0 = Date.now();
  for (let f = 0; f < 40; f++) { const k = card(w, 5000 + f), O = oddsFor(T, mix(f, 1), k.field, k.course); for (let i = 0; i < runs; i++) { const o = placing(resolve(T, mix(f, i, 999), k.field, k.course)); KINDS.forEach(([kind], at) => { O.forEach((x, e) => { if (x[kind] === null) return; staked[kind]++; if (o.indexOf(e) <= at) back[kind] += x[kind]!; }); }); } }
  const got = Object.fromEntries(KINDS.map(([k]) => [k, +((1 - back[k] / staked[k]) * 100).toFixed(2)])); console.log(got, `${Date.now() - t0} ms`); for (const [k] of KINDS) assert.ok(Math.abs(got[k] - T.edge) <= 1.5, `${k}: ${got[k]}`);
});
test('the smallest ship and the biggest both have a real chance', () => {
  const { w, D } = makeWorld(), T = D.t.races, out: any = {}; for (const hull of ['runabout', 'freighter', 'battleship']) { const me = racer(w, hull); for (const plan of ['careful', 'steady', 'push']) { let win = 0, all = 0; for (let f = 0; f < 60; f++) { const k = card(w, 9000 + f), F = [...k.field, { ...me, plan }]; for (let i = 0; i < 200; i++) { if (placing(resolve(T, mix(f, i, 5), F, k.course))[0] === F.length - 1) win++; all++; } } out[`${hull} ${plan}`] = +(win / all).toFixed(3); } }
  console.log(out); for (const [k, v] of Object.entries(out) as any) assert.ok(v > 0.05 && v < 0.27, `${k} wins ${v}`);
});
test('bets, entries and prizes: the money adds up, the odds stay as given, and the real ship is untouched', () => {
  const { w, c, D } = makeWorld({ seed: 4 }), T = D.t.races, a = person(w, 'captain'), b = person(w, 'pirate'), g = person(w, 'governor'); rich(w, a, b, g); early(w, c); const n = nextRace(w), k = card(w, n), ship = () => JSON.stringify(shipOf(w, fresh(w, 'player', a))), was = ship();
  assert.equal(w.all('race').length, 0); view(w, g); assert.equal(w.all('race').length, 0); refuses(() => doIt(w, g, 'race_bet', { n, on: k.field[0].id, kind: 'win', stake: 5 }), /least/); refuses(() => doIt(w, g, 'race_bet', { n, on: k.field[0].id, kind: 'win', stake: 1e6 }), /most you can/); refuses(() => doIt(w, g, 'race_bet', { n: n + 1, on: k.field[0].id, kind: 'win', stake: 50 }), /closed/); refuses(() => doIt(w, g, 'race_enter', { n, plan: 'push' }), /need a ship/);
  k.field.slice(0, 3).forEach((e, i) => doIt(w, g, 'race_bet', { n, on: e.id, kind: KINDS[i][0], stake: 100 })); const given = raceRec(w, n)!.bets.map((x: any) => x.odds);
  doIt(w, a, 'race_enter', { n, plan: 'push' }); doIt(w, b, 'race_enter', { n, plan: 'careful' }); refuses(() => doIt(w, a, 'race_enter', { n, plan: 'push' }), /already/); refuses(() => doIt(w, a, 'race_bet', { n, on: k.field[0].id, kind: 'win', stake: 50 }), /only bet on yourself/); doIt(w, a, 'race_bet', { n, on: 'p-' + a.id, kind: 'show', stake: 60 }); assert.deepEqual(raceRec(w, n)!.bets.slice(0, 3).map((x: any) => x.odds), given); assert.ok(raceRec(w, n)!.field.length <= 8); assert.equal(cash(w, a), 20000 - T.enter.fee - 60);
  for (const p of [a, b, g]) assert.ok(JSON.stringify(view(w, p)).includes('Next race')); pass(w, c, 20 * MIN - w.now() % (20 * MIN) - 30_000); refuses(() => doIt(w, g, 'race_bet', { n, on: k.field[0].id, kind: 'win', stake: 50 }), /closed/); assert.ok(view(w, a).some(p => p.k === 'race' && p.wait));
  pass(w, c, 32_000, 1000); const r1 = raceRec(w, n)!; assert.equal(r1.state, 'running'); assert.ok(!JSON.stringify(view(w, a)).includes(`${r1.seed}`)); doIt(w, a, 'race_plan', { race: r1.id, plan: 'careful' }); pass(w, c, 100_000, 1000);
  const r = raceRec(w, n)!; assert.equal(r.state, 'done'); assert.equal(r.times.length, r.course.length); const o = placing(r.times).map((i: number) => r.field[i].id), purse = (p: any) => T.enter.purse[o.indexOf('p-' + p.id)] ?? 0; let paid = 0; for (const x of r.bets) { const hit = o.indexOf(x.on) <= ['win', 'place', 'show'].indexOf(x.kind); assert.equal(x.back, hit ? Math.floor(x.stake * x.odds + 1e-6) : 0); if (x.player === g.id) paid += x.back; }
  assert.equal(cash(w, g), 20000 - 300 + paid); assert.equal(cash(w, b), 20000 - T.enter.fee + purse(b)); assert.equal(cash(w, a), 20000 - T.enter.fee - 60 + r.bets[3].back + purse(a)); assert.equal(ship(), was); assert.equal(fresh(w, 'player', g).stats.casino, paid - 300); assert.ok(view(w, g).some(p => /collected/.test(p.title ?? '')));
  assert.equal(w.where('job', j => j.kind === 'race_leg').length, 0); assert.equal(formNow(w)[a.id].s, 1);
});
test('a host that stops in the middle of a race finishes it from disk, and pays once', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ks-race-')), 'u.db'), one = makeWorld({ seed: 4, path }), { w, c } = one, a = person(w, 'captain'); rich(w, a); early(w, c); const n = nextRace(w), k = card(w, n); for (const e of k.field.slice(0, 5)) doIt(w, a, 'race_bet', { n, on: e.id, kind: 'show', stake: 100 }); pass(w, c, 20 * MIN - w.now() % (20 * MIN) + 20_000, 1000); const half = structuredClone(raceRec(w, n)!); assert.equal(half.state, 'running'); assert.equal(half.times.length, 3); w.close();
  const two = makeWorld({ path }); two.c.t = c.t + 3 * HOUR; two.w.tick(); const r = raceRec(two.w, n)!; assert.equal(r.state, 'done'); assert.deepEqual(r.times.slice(0, 3), half.times); const back = r.bets.reduce((x: number, b: any) => x + b.back, 0); assert.equal(cash(two.w, a), 19500 + back); pass(two.w, two.c, HOUR); assert.equal(cash(two.w, a), 19500 + back); two.w.close();
});
test('a race called off gives everything back', () => {
  const { w, c } = makeWorld({ seed: 4 }), a = person(w, 'captain'), b = person(w, 'pirate'); rich(w, a, b); early(w, c); const n = nextRace(w); doIt(w, a, 'race_bet', { n, on: card(w, n).field[1].id, kind: 'win', stake: 400 }); doIt(w, b, 'race_enter', { n, plan: 'steady' }); w.tx(() => cancelRace(w, raceRec(w, n)!)); assert.equal(cash(w, a), 20000); assert.equal(cash(w, b), 20000); pass(w, c, HOUR); view(w, a);
});
test('the mechanic slows a ship, or gets you caught', () => {
  const { w, c, D } = makeWorld({ seed: 4 }), T = D.t.races, a = person(w, 'pirate'), b = person(w, 'captain'); rich(w, a, b); early(w, c); const n = nextRace(w), k = card(w, n), id = k.field[0].id; w.chance = () => false; doIt(w, a, 'race_fix', { n, on: id }); const r = raceRec(w, n)!, L = 2; assert.equal(cash(w, a), 20000 - T.fix.price_per_level * L); assert.equal(r.field[0].slow, T.fix.slow); refuses(() => doIt(w, a, 'race_fix', { n, on: k.field[1].id }), /One mechanic/); assert.ok(!JSON.stringify(view(w, b)).includes('your mechanic')); assert.ok(JSON.stringify(view(w, a)).includes('your mechanic'));
  const wins = (F: any[]) => { let x = 0; for (let i = 0; i < 4000; i++) if (placing(resolve(T, mix(i, 3), F, k.course))[0] === 0) x++; return x; }; assert.ok(wins(r.field) < wins(k.field) * 0.5);
  doIt(w, b, 'race_enter', { n, plan: 'steady' }); refuses(() => doIt(w, a, 'race_fix', { n, on: 'p-' + b.id }), /professionals|One mechanic/); pass(w, c, 25 * MIN); const m = nextRace(w), was = fresh(w, 'player', a).alignment, had = cash(w, a); w.chance = () => true; assert.match(doIt(w, a, 'race_fix', { n: m, on: card(w, m).field[0].id }).msg, /Caught/);
  assert.equal(had - cash(w, a), (T.fix.price_per_level + T.fix.fine_per_level) * L); assert.equal(fresh(w, 'player', a).alignment, was + T.fix.align_caught); assert.ok(!raceRec(w, m)!.field.some((e: any) => e.slow)); refuses(() => doIt(w, a, 'race_bet', { n: m, on: card(w, m).field[1].id, kind: 'win', stake: 50 }), /stewards/); assert.ok(w.read('news', 5).some((x: any) => /mechanic/.test(x.text))); view(w, a); pass(w, c, 25 * HOUR, HOUR); doIt(w, a, 'race_bet', { n: nextRace(w), on: card(w, nextRace(w)).field[1].id, kind: 'win', stake: 50 });
});
test('the mechanic is a vice, not an income', () => {
  const { w, D } = makeWorld(), T = D.t.races, F = T.fix, S = D.t.casino.stake.max_per_level; let gain = 0, N = 25; for (let f = 0; f < N; f++) { const k = card(w, 700 + f), O = oddsFor(T, f, k.field, k.course, 4000), fav = O.reduce((a, x, i) => (x.win! < O[a].win! ? i : a), 0), G = k.field.map((e, i) => (i === fav ? { ...e, slow: F.slow } : e)), p = oddsFor(T, f + 50, G, k.course, 4000); let best = -9; O.forEach((x, i) => KINDS.forEach(([kind]) => { if (x[kind] && p[i][kind]) best = Math.max(best, (1 - T.edge / 100) / p[i][kind]! * x[kind]! - 1); })); gain += best / N; }
  const net = (1 - F.caught) * gain * S - F.caught * T.edge / 100 * S - F.price_per_level - F.caught * F.fine_per_level; console.log('best bet after a bribe returns', gain.toFixed(3), 'net for each level', Math.round(net)); assert.ok(net < 0);
});
test('thirty days with nobody racing leave nothing in the save, and cost next to nothing', () => {
  const { w, c } = makeWorld({ seed: 4 }), a = person(w, 'captain'); rich(w, a); pass(w, c, 30 * DAY, HOUR); assert.equal(w.all('race').length, 0); assert.equal(w.where('job', j => j.kind === 'race_leg').length, 0); let t = performance.now(); view(w, a); const ms = performance.now() - t; console.log('first look at the races', Math.round(ms), 'ms'); assert.ok(ms < 1500); assert.equal(w.all('race').length + w.all('race_form').length, 0);
  for (let i = 0; i < 12; i++) { const n = nextRace(w); doIt(w, a, 'race_bet', { n, on: card(w, n).field[0].id, kind: 'show', stake: 10 }); pass(w, c, 20 * MIN); } assert.ok(w.all('race').length <= w.D.t.races.keep + 1); assert.ok(JSON.stringify(w.all('race')).length < 30_000); assert.ok(Object.values(formNow(w)).some((x: any) => x.w));
});
test('a race nobody bet on can still be watched, a leg at a time, and the track script is served', async () => {
  const { w, c } = makeWorld({ seed: 4 }), a = person(w, 'captain'); rich(w, a); pass(w, c, 20 * MIN - w.now() % (20 * MIN) + 1000); const legs = () => view(w, a).find(p => p.k === 'race')!; assert.equal(legs().times.length, 1); const first = legs().times[0]; pass(w, c, 9000); assert.equal(legs().times.length, 2); assert.deepEqual(legs().times[0], first); pass(w, c, 90_000); assert.ok(legs().over); assert.equal(w.all('race').length, 0);
  const { app, base } = await live(w); try { const r = await fetch(base + '/races.js'); assert.equal(r.status, 200); assert.match(await r.text(), /drawRace/); } finally { await app.stop(); }
});
