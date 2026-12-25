import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './util.ts';
import { covers, crapsBet, dice, baccarat, bacPays, bjDeal, bjPlay, bjPays, basic, bankerDraws } from '../src/games.ts';

const D = makeWorld().D, game = (id: string) => D.row('casino', id), M = 1_000_000;
/** A small, fast, seeded generator, so a failure can be repeated. */
const rng = (a: number) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const near = (got: number, listed: number, by: number, what: string) => assert.ok(Math.abs(got - listed) <= by, `${what}: ${got.toFixed(3)}% against ${listed}% listed`);
/** One craps bet from first roll to last. */
const craps = (b: any, r: () => number) => { const s = {}; for (;;) { const [x, y] = dice(r), back = crapsBet(b, s, x, y); if (back !== null) return back; } };

test('1,000,000 bets on each game land within 0.5 points of the listed edge', { timeout: 120_000 }, () => {
  const out: Record<string, number> = {}, run = (id: string, listed: number, one: (r: () => number) => [number, number]) => { const r = rng(12345); let staked = 0, back = 0; for (let i = 0; i < M; i++) { const [s, b] = one(r); staked += s; back += b; } out[id] = (staked - back) / M * 100; near(out[id], listed, 0.5, id); };
  const R = game('roulette'), red = R.bets[0], C = game('craps'), B = game('baccarat'), J = game('blackjack'); run('roulette, red', 2.7, r => [1, covers(R, red, undefined, Math.floor(r() * 37)) ? 2 : 0]); run('craps, pass line', 1.41, r => [1, craps(C.bets[0], r)]); run('craps, do not pass', 1.36, r => [1, craps(C.bets[1], r)]); run('baccarat, banker', 1.06, r => [1, bacPays(B.bets[0], baccarat(r, B.decks).winner)]); run('baccarat, player', 1.24, r => [1, bacPays(B.bets[1], baccarat(r, B.decks).winner)]);
  // Doubles and splits add to the stake, so the edge is counted against the first bet, as the listed figure is.
  run('blackjack, basic strategy', J.edge, r => { const g = bjDeal(r, J.decks, 1); while (!g.over) bjPlay(g, r, basic(g, J.max_hands)); const back = bjPays(g, J.blackjack_pays).reduce((a, b) => a + b, 0), staked = g.hands.reduce((a: number, h: any) => a + h.stake, 0); return [1, 1 + back - staked]; }); console.log(out);
});
test('every bet on every table, worked out exactly, matches its listed edge', () => {
  const R = game('roulette'); for (const b of R.bets) { let back = 0; for (let n = 0; n <= 36; n++) if (covers(R, b, 17, n)) back += 1 + b.pays; near((1 - back / 37) * 100, b.edge, 0.01, 'roulette ' + b.name); }
  for (const b of game('craps').bets) { const go = (point: number): [number, number] => { let end = 0, back = 0; for (let x = 1; x <= 6; x++) for (let y = 1; y <= 6; y++) { const s: any = { point }, v = crapsBet(b, s, x, y); if (v !== null) { end++; back += v; } else if (!point && s.point) { const [e, k] = go(s.point); end++; back += k / e; } } return [end, back]; }, [e, k] = go(0); near((1 - k / e) * 100, b.edge, 0.01, 'craps ' + b.name); }
  const deck = [128, 32, 32, 32, 32, 32, 32, 32, 32, 32], P: any = { player: 0, banker: 0, tie: 0 }; let left = 416; const take = (v: number, f: (p: number) => void) => { const p = deck[v] / left; if (!p) return; deck[v]--; left--; f(p); deck[v]++; left++; }, each = (f: (v: number, p: number) => void) => { for (let v = 0; v < 10; v++) take(v, p => f(v, p)); }; const say = (x: number, y: number, p: number) => { P[x > y ? 'player' : y > x ? 'banker' : 'tie'] += p; };
  each((a, p1) => each((b, p2) => each((c, p3) => each((d, p4) => { const x = (a + b) % 10, y = (c + d) % 10, p = p1 * p2 * p3 * p4; if (x > 7 || y > 7) return say(x, y, p); const bank = (x2: number, t: number | null, q: number) => { if (bankerDraws(y, t)) each((f, p6) => say(x2, (y + f) % 10, q * p6)); else say(x2, y, q); }; if (x <= 5) each((e, p5) => bank((x + e) % 10, e, p * p5)); else bank(x, null, p); }))));
  for (const b of game('baccarat').bets) near((1 - ['player', 'banker', 'tie'].reduce((a, w) => a + P[w] * bacPays(b, w), 0)) * 100, b.edge, 0.01, 'baccarat ' + b.name);
});
import { person, doIt, fresh, refuses, allScreens, pass } from './util.ts';
import { DAY, HOUR } from '../src/world.ts';
import { shipOf } from '../src/people.ts';
const inDoor = (w: any, ...ps: any[]) => w.tx(() => { const s = w.find('station', (s: any) => s.casino); for (const p of ps) { const x = shipOf(w, w.get('player', p.id)!)!; x.point = s.point; x.docked = s.id; w.get('player', p.id)!.credits = 5000; } });
const cash = (w: any, p: any) => fresh(w, 'player', p).credits;

test('the casino opens only where there is a door, and stakes are real credits', () => {
  const { w } = makeWorld({ seed: 4 }), a = person(w, 'captain'), g = person(w, 'governor'); refuses(() => doIt(w, g, 'sit', { game: 'roulette' }), /level 2/); w.tx(() => { w.get('planet', fresh(w, 'player', g).planet)!.tier = 5; }); doIt(w, g, 'sit', { game: 'roulette', alone: true }); inDoor(w, a); doIt(w, a, 'sit', { game: 'roulette' });
  refuses(() => doIt(w, a, 'bet', { bet: 'red', stake: 501 }), /most you can stake/); refuses(() => doIt(w, a, 'bet', { bet: 'red', stake: -50 }), /least/); doIt(w, a, 'bet', { bet: 'red', stake: 100 }); assert.equal(cash(w, a), 4900); doIt(w, a, 'unbet'); assert.equal(cash(w, a), 5000); doIt(w, a, 'bet', { bet: 'red', stake: 100 }); doIt(w, a, 'bet', { bet: 'black', stake: 100 }); allScreens(w, a.id); doIt(w, a, 'ready'); assert.ok([5000, 4800].includes(cash(w, a))); allScreens(w, a.id); allScreens(w, g.id);
});
test('at level 2 every role gets in from anywhere, and the lounge with it', () => {
  const { w } = makeWorld({ seed: 4 }); for (const role of ['captain', 'pirate', 'governor', 'commander']) {
    const p = person(w, role); w.tx(() => { const x = shipOf(w, w.get('player', p.id)!); if (x) { x.docked = null; x.point = w.all('point').find((q: any) => q.kind === 'deep')!.id; } });
    refuses(() => doIt(w, p, 'sit', { game: 'roulette' }), /level 2/); refuses(() => doIt(w, p, 'say', { to: 'lounge', text: 'hello' }), /level 2/); w.tx(() => { w.get('player', p.id)!.xp = 200; }); doIt(w, p, 'say', { to: 'lounge', text: `hello from a ${role}` }); doIt(w, p, 'sit', { game: 'roulette', alone: true });
    assert.ok(JSON.stringify(allScreens(w, p.id).casino).length > 100);
  }
});
test('friends at one table share the same spin, and nobody can hold it up for ever', () => {
  const { w, c } = makeWorld({ seed: 4 }), a = person(w, 'captain'), b = person(w, 'pirate'); inDoor(w, a, b); doIt(w, a, 'sit', { game: 'roulette' }); const t = w.all('table')[0].id; doIt(w, b, 'sit', { game: 'roulette', table: t }); doIt(w, a, 'bet', { bet: 'red', stake: 100 }); doIt(w, b, 'bet', { bet: 'red', stake: 100 }); doIt(w, a, 'ready'); assert.equal(cash(w, a), 4900); pass(w, c, 25_000); assert.equal(cash(w, a), cash(w, b)); assert.notEqual(cash(w, a), 4900 + 1); doIt(w, b, 'stand_up'); assert.equal(w.get('table', t)!.seats.length, 1); pass(w, c, 2 * HOUR); assert.equal(w.get('table', t), undefined);
});
test('blackjack and craps can be played to the end, and the dealer hides a card', () => {
  const { w } = makeWorld({ seed: 4 }), a = person(w, 'captain'); inDoor(w, a); doIt(w, a, 'sit', { game: 'blackjack' }); let hid = false; for (let i = 0; i < 12; i++) { doIt(w, a, 'deal', { stake: 100 }); const h = () => w.all('table')[0].hands[a.id]; if (!h().over) { const s = JSON.stringify(allScreens(w, a.id).casino); assert.ok(s.includes('"?"')); hid = true; } while (!h().over) doIt(w, a, 'play_hand', { what: basic(h(), 4) }); } assert.ok(hid); allScreens(w, a.id); assert.equal(cash(w, a) - 5000, fresh(w, 'player', a).stats.casino);
  doIt(w, a, 'sit', { game: 'craps' }); doIt(w, a, 'bet', { bet: 'pass', stake: 100 }); for (let i = 0; i < 60 && w.all('table')[0].bets[a.id].length; i++) { doIt(w, a, 'ready'); allScreens(w, a.id); } assert.equal(w.all('table')[0].bets[a.id].length, 0); doIt(w, a, 'sit', { game: 'baccarat' }); doIt(w, a, 'bet', { bet: 'player', stake: 100 }); doIt(w, a, 'ready'); allScreens(w, a.id); assert.equal(cash(w, a) - 5000, fresh(w, 'player', a).stats.casino); doIt(w, a, 'hire', { id: 'loader' }); refuses(() => doIt(w, a, 'hire', { id: 'gunner' }), /One at a time/);
});
test('channels reach only the people they are meant for, and mute and report work', () => {
  const { w } = makeWorld({ seed: 4 }), a = person(w, 'captain'), b = person(w, 'governor'), x = person(w, 'pirate'), dmab = 'dm:' + [a.id, b.id].sort().join(':'); doIt(w, a, 'call', { name: b.name }); doIt(w, a, 'say', { to: dmab, text: 'secret plan' }); refuses(() => doIt(w, x, 'say', { to: dmab, text: 'hello' }), /private line/); const scr = (p: any, q: any) => JSON.stringify(build({ w, me: w.get('player', p.id)!, q, art: new Art(w.D, emptyArt()) }, 'comms')); assert.ok(scr(b, { tab: 'private', to: a.id }).includes('secret plan')); assert.ok(!scr(x, { tab: 'private', to: a.id }).includes('secret plan'));
  doIt(w, b, 'mute', { name: a.name }); assert.ok(!scr(b, { tab: 'private', to: a.id }).includes('secret plan')); refuses(() => doIt(w, a, 'say', { to: 'company', text: 'x' }), /not in a company/); refuses(() => { for (let i = 0; i < 30; i++) doIt(w, a, 'say', { to: 'system', text: 'x' }); }, /faster/); doIt(w, x, 'mail', { name: a.name, subject: 'Hi', text: 'A letter' }); assert.ok(scr(a, {}).includes('A letter')); doIt(w, a, 'report', { name: x.name, text: 'rude' }); assert.equal(w.all('report').length, 1); for (const tab of ['system', 'rooms', 'news', 'people']) scr(a, { tab });
});
test('a deal signed in a meeting room moves the money once and stops both sides fighting', () => {
  const { w, c } = makeWorld({ seed: 4 }), a = person(w, 'captain'), x = person(w, 'pirate'), z = person(w, 'pirate'); w.tx(() => { w.get('player', a.id)!.credits = 3000; }); doIt(w, a, 'room_open', { name: x.name }); const r = w.all('room')[0].id; refuses(() => doIt(w, z, 'say', { to: 'room:' + r, text: 'hi' }), /not in that room/); refuses(() => doIt(w, a, 'deal_offer', { room: r, with: z.id, pay: 10 }), /Both of you/); const had = cash(w, x); doIt(w, a, 'deal_offer', { room: r, with: x.id, pay: 1000, truce: 5, words: 'Leave my ship be' }); allScreens(w, x.id); const k = w.find('contract', (k: any) => k.type === 'deal')!.id; doIt(w, x, 'deal_sign', { id: k, yes: true }); refuses(() => doIt(w, x, 'deal_sign', { id: k, yes: true }), /not yours/); assert.equal(cash(w, x), had + 1000); assert.equal(cash(w, a), 2000);
  const pt = w.find('point', (p: any) => p.kind === 'deep' && !w.find('station', (s: any) => s.point === p.id))!.id; w.tx(() => { for (const p of [a, x]) { const s = shipOf(w, w.get('player', p.id)!)!; s.docked = null; s.point = pt; } }); refuses(() => doIt(w, x, 'attack', { ship: shipOf(w, fresh(w, 'player', a))!.id }), /paid|truce/i); pass(w, c, 5.1 * DAY, HOUR); doIt(w, x, 'attack', { ship: shipOf(w, fresh(w, 'player', a))!.id });
});
import { build } from '../src/screens.ts';
import { Art } from '../src/art.ts';
import { emptyArt } from './util.ts';
