import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, person, doIt, fresh, refuses, emptyArt } from './util.ts';
import { World } from '../src/world.ts';
import { Art } from '../src/art.ts';
import { build } from '../src/screens.ts';
import { odds, spinReels, payFor, pot, shareOf, jackpotChance, edgeNow } from '../src/slots.ts';
import { orbitEdge, orbitFly, orbitBack, orbitTimes, orbitCovers } from '../src/games.ts';

const D = makeWorld().D, S = D.t.slots, O = D.row('casino', 'orbit'), M = 1_000_000;
const rng = (a: number) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const near = (got: number, want: number, by: number, what: string) => assert.ok(Math.abs(got - want) <= by, `${what}: ${got.toFixed(3)} against ${want}`);
const see = (w: World, p: any, q: any) => build({ w, me: w.get('player', p.id)!, q, art: new Art(w.D, emptyArt()) }, 'casino') as any;
const rich = (w: World, ...ps: any[]) => w.tx(() => { for (const p of ps) Object.assign(w.get('player', p.id)!, { xp: 20000, credits: 1_000_000 }); });

test('every symbol, line and find in the machines is drawn, named and reachable', () => {
  const src = readFileSync(new URL('../web/slots.ts', import.meta.url), 'utf8'), ids = new Set(S.symbols.map((s: any) => s.id)), finds = S.rows.flatMap((m: any) => m.pays.filter((p: any) => p.find));
  for (const s of S.symbols) { assert.match(src, new RegExp(`^  ${s.id}: '<`, 'm'), s.id); assert.ok(s.text.length > 10 && !/[!—]/.test(s.text + s.name), s.id); } for (const f of S.finds) assert.ok(!/[!—]/.test(f.text + f.name));
  assert.equal(finds.length, 12); assert.deepEqual(finds.map((p: any) => p.find).sort(), S.finds.map((f: any) => f.id).sort());
  for (const m of S.rows) for (const p of m.pays) { assert.ok(p.line.every((s: string) => ids.has(s))); assert.ok(p.line.length <= m.reels.length); assert.ok((odds(m).odds.get(p) ?? 0) > 0, `${m.id} ${p.line} can come up`); } for (const m of S.rows) for (const r of m.reels) assert.ok(!r[S.jackpot.symbol], 'the jackpot symbol is only shown when the jackpot is won');
});
test('the edge of each machine, from every stop of its reels, is the listed one, and a million spins agree', { timeout: 60_000 }, () => {
  const out: any = {}; for (const m of S.rows) { const o = odds(m); near((1 - o.back) * 100, m.edge, 0.006, m.name); const r = rng(777); let back = 0; for (let i = 0; i < M; i++) back += payFor(m, spinReels(m, r))?.pays ?? 0; const got = (1 - back / M) * 100; out[m.id] = [m.edge, +got.toFixed(2)]; near(got, m.edge, 1, m.name + ', played'); assert.ok(Math.abs(got - m.edge) < 3 * o.sd / 1000 * 100, 'within three standard errors'); } console.log('slots, listed and played', out);
});
test('the jackpot grows by exactly its share, pays exactly what is in it, and starts again from the seed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'slots-')), path = join(dir, 'u.db'), { w, c, D } = makeWorld({ seed: 4, path }), a = person(w, 'captain'), b = person(w, 'governor'); refuses(() => doIt(w, a, 'spin', { machine: 'serial', stake: 50 }), /level 2/); rich(w, a, b); assert.equal(pot(w), S.jackpot.seed);
  const cash = (p: any) => fresh(w, 'player', p).credits, had = cash(a) + cash(b); let staked = 0, back = 0, put = 0; const real = w.rand.bind(w), xp = fresh(w, 'player', a).xp;
  const spin = (p: any, machine: string, stake: number) => { const was = pot(w); doIt(w, p, 'spin', { machine, stake }); const s = fresh(w, 'player', p).slot; staked += stake; back += s.back; if (!s.top) { assert.equal(pot(w), was + shareOf(w, stake)); put += shareOf(w, stake); } return s; };
  for (let i = 0; i < 300; i++) spin(i % 2 ? a : b, S.rows[i % 3].id, S.stakes[i % 5]); assert.equal(pot(w), S.jackpot.seed + put); assert.equal(cash(a) + cash(b), had - staked + back); for (const s of S.stakes) assert.equal(shareOf(w, s), s * S.jackpot.share, 'no part of a credit is lost');
  const held = pot(w); let first = true; w.rand = () => (first ? (first = false, 0) : real()); const s = spin(a, 'guide', 1000); w.rand = real; assert.ok(s.top); assert.equal(s.back, held + 20); assert.equal(pot(w), S.jackpot.seed); assert.equal(cash(a) + cash(b), had - staked + back); assert.ok(w.read('news', 5).some((n: any) => /jackpot/.test(n.text) && n.text.includes(a.name)));
  assert.equal(fresh(w, 'player', a).xp, xp, 'no experience for this'); assert.equal(cash(a) - 1_000_000, fresh(w, 'player', a).stats.casino); spin(b, 'serial', 500); const again = new World(D, path, c.now); assert.equal(pot(again), S.jackpot.seed + 10); assert.equal(again.U.jackpot.won, 1);
});
test('the chance of the jackpot follows the stake, so every credit buys the same', () => {
  const { w } = makeWorld({ seed: 4 }); near(jackpotChance(w, 1000), jackpotChance(w, 100) * 10, 1e-12, 'ten times the stake'); assert.ok(edgeNow(w, S.rows[0], 50) > 0); near(edgeNow(w, S.rows[0], 50), S.rows[0].edge - pot(w) / S.jackpot.one_in_credits * 100, 0.02, 'the jackpot in the edge');
  // Played out: with a stake of 5,000 the jackpot comes up once in 200 spins.
  const r = rng(5); let hit = 0; for (let i = 0; i < M; i++) if (r() < jackpotChance(w, 5000)) hit++; near(hit / M * 100, 0.5, 0.03, 'jackpots');
});
test('finds are kept, and the ones not seen stay question marks', () => {
  const { w } = makeWorld({ seed: 4 }), a = person(w, 'captain'); rich(w, a); const text = () => JSON.stringify(see(w, a, { tab: 'slots', m: 'serial' })); assert.ok(text().includes(', 0 of 12')); assert.ok(!text().includes('Goes First')); assert.ok(text().includes('not listed'));
  const m = S.byId.get('serial'), want = ['redshirt', 'raygun', 'saucer'], real = w.rand; const seq = [0.999, ...want.map((s, i) => { const e = Object.entries<number>(m.reels[i]), all = e.reduce((x, [, n]) => x + n, 0); let n = 0; for (const [id, k] of e) { if (id === s) return (n + 0.5) / all; n += k; } return 0; })]; w.rand = () => seq.shift() ?? 0.5; doIt(w, a, 'spin', { machine: 'serial', stake: 100 }); w.rand = real;
  const p = fresh(w, 'player', a); assert.deepEqual(p.slot.got, want); assert.deepEqual(p.slot_finds, ['first']); assert.equal(p.slot.back, 300); assert.ok(text().includes(', 1 of 12') && text().includes('Goes First')); see(w, a, { tab: 'slots' });
  refuses(() => doIt(w, a, 'spin', { machine: 'serial', stake: 75 }), /does not take/); w.tx(() => { w.get('player', a.id)!.xp = 200; }); refuses(() => doIt(w, a, 'spin', { machine: 'serial', stake: 2500 }), /most you can stake/); refuses(() => doIt(w, a, 'spin', { machine: 'x', stake: 50 }), /no such machine/);
});
test('every bet at Orbit has the listed edge, counted exactly and played a million times', { timeout: 60_000 }, () => {
  assert.equal(O.pockets.length, 35); for (const k of ['red', 'blue']) assert.equal(O.pockets.filter((x: any) => x.star === k).length, 16); assert.equal(new Set(O.pockets.filter((x: any) => x.ring).map((x: any) => x.name)).size, 32);
  const out: any = {}; for (const b of O.bets) { // counted a second way: the chance of each number of slingshots, times what it pays
    const K = O.pockets.filter((x: any) => orbitCovers(b, 1, x)).length; let back = 0; for (let n = 0; n < 40; n++) back += (1 / 35) ** n * K / 35 * (1 + b.pays * orbitTimes(O, n)); near(orbitEdge(O, b), (1 - back) * 100, 1e-6, b.name); near(orbitEdge(O, b), b.edge, 0.006, b.name); }
  const sum = O.bets.map(() => 0), r = rng(35), N = 4 * M; for (let i = 0; i < N; i++) { const f = orbitFly(O, r), e = f.at(-1)!; O.bets.forEach((b: any, j: number) => { if (i < M || b.pays > 3) sum[j] += orbitBack(O, b, 7, e, f.length - 1); }); }
  O.bets.forEach((b: any, j: number) => { const got = (1 - sum[j] / (b.pays > 3 ? N : M)) * 100; out[b.id] = [b.edge, +got.toFixed(2)]; near(got, b.edge, 0.5, b.name + ', played'); }); console.log('orbit, listed and played', out);
});
test('Orbit can be played at a table, alone or with friends, and the money adds up', () => {
  const { w } = makeWorld({ seed: 4 }), a = person(w, 'captain'), b = person(w, 'pirate'); rich(w, a, b); doIt(w, a, 'sit', { game: 'orbit' }); doIt(w, b, 'sit', { game: 'orbit', table: w.all('table')[0].id }); refuses(() => doIt(w, a, 'bet', { bet: 'world', stake: 100, number: 33 }), /Pick a place/); refuses(() => doIt(w, a, 'bet', { bet: 'world', stake: 100 }), /Pick a place/);
  for (let i = 0; i < 120; i++) { doIt(w, a, 'bet', { bet: 'world', stake: 100, number: '7' }); doIt(w, a, 'bet', { bet: 'red', stake: 100 }); doIt(w, b, 'bet', { bet: 'ring2', stake: 50 }); see(w, a, {}); doIt(w, a, 'ready'); doIt(w, b, 'ready'); const t = w.all('table')[0]; assert.equal(t.last.n, i + 1); assert.ok(t.last.path.length >= 1); assert.ok(see(w, a, {}).panels.some((p: any) => p?.k === 'orbit')); for (const p of [a, b]) assert.equal(fresh(w, 'player', p).credits - 1_000_000, fresh(w, 'player', p).stats.casino); }
});
