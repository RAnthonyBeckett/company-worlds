import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, person, doIt, fresh, refuses, pass, emptyArt, live as serveIt, Client } from './util.ts';
import { build } from '../src/screens.ts';
import { Art } from '../src/art.ts';
import { Data } from '../src/data.ts';
import { World, HOUR, Rng } from '../src/world.ts';
import { face } from '../src/games.ts';
import { worth, called, pots, deal, move, may, quit, npcMove, view, decide, type Table, type Seat } from '../src/holdem.ts';

const D = new Data(), REG = D.t.poker.regulars;
/** 'As Kd' and so on, in the game's own numbering. */
const C = (s: string) => s.split(' ').map(x => 'A23456789TJQK'.indexOf(x[0]) + 13 * 'shdc'.indexOf(x[1])), W = (s: string) => worth(C(s));
const seat = (id: string, stack: number, npc = false): Seat => ({ id, name: id, npc, stack, bet: 0, put: 0 }), table = (...stacks: number[]): Table => ({ seats: stacks.map((s, i) => seat('p' + i, s)), button: stacks.length - 1, hand: null, log: [], hands: 0 }), O = { sb: 5, bb: 10, share: 0, cap: 0 };
const chips = (t: Table) => t.seats.reduce((a, s) => a + (s?.stack ?? 0) + (t.hand && !t.hand.over && s?.in ? s.put : 0), 0);

test('hands rank in the right order, with the ace high and low, and ties are ties', () => {
  const up = ['2s 4h 6d 8c Ts Jh Kd', '2s 2h 6d 8c Ts Jh Kd', 'As Ah 6d 8c Ts Jh Kd', '2s 2h 3d 3c Ts Jh Kd', 'As Ah 3d 3c Ts Jh Kd', '2s 2h 2d 8c Ts Jh Kd', 'As 2h 3d 4c 5s Jh Kd', '2s 3h 4d 5c 6s Jh Kd', 'Ts Jh Qd Kc As 2h 3d', '2s 4s 6s 8s Ts Jh Kd', 'As 4s 6s 8s Ts Jh Kd', '2s 2h 2d 3c 3s Jh Kd', '3s 3h 3d 2c 2s Jh Kd', '2s 2h 2d 2c Ts Jh Kd', 'As 2s 3s 4s 5s Jh Kd', '2s 3s 4s 5s 6s Jh Kd', 'Ts Js Qs Ks As 2h 3d'];
  for (let i = 1; i < up.length; i++) assert.ok(W(up[i]) > W(up[i - 1]), `${up[i]} beats ${up[i - 1]}`);
  assert.equal(W('2s 7h Td Jc Qs Kh Ad'), W('3s 4h Td Jc Qs Kh Ad')); assert.equal(W('As Kh 2d 2c 3s 3h Qd'), W('Ad Jc 2d 2c 3s 3h Qd')); assert.equal(W('2s 2h 3d 3c 4s 4h Ad'), W('5s Kh 3d 3c 4s 4h Ad'));
  assert.ok(W('Ks Kh 8d 8c 3s 2h 4d') > W('Ks Kh 7d 7c As 2h 4d')); assert.ok(W('As Kh 2d 2c 5s 7h 9d') > W('As Qh 2d 2c 5s 7h 9d')); assert.equal(W('2s 2h 2d 3c 3s 3h Ad'), W('3c 3s 3h 2s 2h Kd Qd')); assert.ok(W('Ks As 2s 3s 4s 5h 9d') < W('As 2s 3s 4s 5s 9h Kd')); assert.ok(W('Qs Kh Ad 2c 3s 7h 9d') < W('2s 2h 5d 7c 9s Jh Kd'));
  assert.equal(called(W('Ts Js Qs Ks As 2h 3d')), 'a royal flush'); assert.equal(called(W('6s 6h 4d 4c As Jh Kd')), 'two pairs, sixes and fours'); assert.equal(called(W('As 2h 3d 4c 5s Jh Kd')), 'a straight to the five'); assert.equal(called(W('As Ah Ad 4c 4s Jh Kd')), 'a full house, aces over fours');
});
test('side pots go only to those who paid into them', () => {
  assert.deepEqual(pots([{ put: 50 }, { put: 100 }, { put: 200 }, { put: 200 }]), [{ amount: 200, who: [0, 1, 2, 3] }, { amount: 150, who: [1, 2, 3] }, { amount: 200, who: [2, 3] }]); assert.deepEqual(pots([{ put: 80, folded: true }, { put: 50 }, { put: 60 }]), [{ amount: 150, who: [1, 2] }, { amount: 40, who: [2] }]);
  // Three all in for different amounts; the shortest has the best hand, the longest the worst.
  const play = (cards: string[], board: string, stacks: number[], o = O) => { const t = table(...stacks), r = new Rng(1).next; deal(t, r, o); cards.forEach((c, i) => { t.seats[i]!.cards = C(c); }); t.hand!.board = C(board); while (!t.hand!.over) { const m = may(t, t.hand!.at); assert.equal(m.max ? move(t, r, 'raise', m.max) : move(t, r, m.call ? 'call' : 'check'), null); } return t; };
  const board = '2h 7d 9c Js 3h', a = play(['As Ah', 'Ks Kh', 'Qs Qh'], board, [100, 300, 1000]); assert.deepEqual(a.seats.map(s => s!.stack), [300, 400, 700]); assert.equal(a.hand!.net.p2, -300);
  const b = play(['As Kh', 'Ad Kd', 'Qs 4h'], board, [100, 100, 100]); assert.deepEqual(b.seats.map(s => s!.stack), [150, 150, 0]); const c = play(['As Kh', 'Ad Kd', 'Ac Kc'], board, [100, 100, 100], { ...O, share: 0.05, cap: 10 }); assert.equal(c.hand!.rake, 10); assert.deepEqual(c.seats.map(s => s!.stack).sort(), [96, 97, 97]);
});
test('blinds, turns and raises follow the rules, with two players as well', () => {
  const r = new Rng(3).next, t = table(1000, 1000); t.button = 1; deal(t, r, O); assert.equal(t.button, 0); assert.equal(t.seats[0]!.bet, 5); assert.equal(t.seats[1]!.bet, 10); assert.equal(t.hand!.at, 0); assert.match(move(t, r, 'check')!, /5 to call/); assert.match(move(t, r, 'raise', 15)!, /least/); assert.match(move(t, r, 'raise', 1e9)!, /most/); assert.match(move(t, r, 'raise', NaN)!, /least/); move(t, r, 'call'); assert.equal(t.hand!.at, 1); assert.equal(t.hand!.board.length, 0); move(t, r, 'check'); assert.equal(t.hand!.board.length, 3); assert.equal(t.hand!.at, 1); move(t, r, 'check'); move(t, r, 'raise', 20); move(t, r, 'fold'); assert.ok(t.hand!.over); assert.deepEqual(t.seats.map(s => s!.stack), [1010, 990]); deal(t, r, O); assert.equal(t.button, 1);
  // A short all-in must be matched, but nobody who already moved may raise again.
  const s = table(1000, 1000, 130); s.button = 2; deal(s, r, O); assert.equal(s.hand!.at, s.button); const at = () => s.hand!.at; s.seats[at()]!.stack = 1000; s.seats[(at() + 2) % 3]!.stack = 130 - 10; const first = at(); move(s, r, 'raise', 100); move(s, r, 'call'); move(s, r, 'raise', 130); assert.equal(at(), first); assert.deepEqual(may(s, first), { call: 30, min: 0, max: 0 });
  const q = table(500, 500, 500); deal(q, r, O); const out = (q.hand!.at + 1) % 3; quit(q, r, out); assert.ok(!q.hand!.over); quit(q, r, q.hand!.at); assert.ok(q.hand!.over); assert.equal(chips(q), 1500);
});
test('ten thousand hands between the regulars, and not one credit appears or goes missing', { timeout: 60_000 }, () => {
  const r = new Rng(77).next, t = table(); t.seats = new Array(6).fill(null); let bought = 0, rake = 0, cashed = 0, shown = 0, flops = 0, folded = 0; const cpu = process.cpuUsage();
  for (let k = 0; k < 10_000; k++) {
    for (let i = 0; i < 6; i++) { const s = t.seats[i]; if (s && (!s.stack || r() < 0.01)) { cashed += s.stack; t.seats[i] = null; } } const want = 2 + k % 5; while (t.seats.filter(Boolean).length < want) { const free = REG.filter((x: any) => !t.seats.some(s => s?.id === x.id)), x = free[Math.floor(r() * free.length)], n = 200 + Math.floor(r() * 801); bought += n; t.seats[t.seats.indexOf(null)] = { ...seat(x.id, n, true), mood: r() < 0.1 ? 1 : 0 }; }
    assert.ok(deal(t, r, { sb: 5, bb: 10, share: 0.05, cap: 30 })); for (let n = 0; !t.hand!.over; n++) { assert.ok(n < 300, 'a hand that never ends'); npcMove(t, r, REG.find((x: any) => x.id === t.seats[t.hand!.at]!.id)); }
    const h = t.hand!; rake += h.rake; assert.ok(h.rake <= 30 && Number.isInteger(h.rake)); if (h.shown.length) shown++; if (h.board.length) flops++; folded += t.seats.filter(s => s?.folded).length; assert.equal(new Set(h.used).size, h.used.length); assert.equal(chips(t) + rake + cashed, bought, `hand ${k}`); for (const s of t.seats) assert.ok(!s || (Number.isInteger(s.stack) && s.stack >= 0));
  }
  const ms = process.cpuUsage(cpu).user / 1000; console.log({ ms, rake, flops, shown }); assert.ok(ms < 20_000); assert.ok(shown > 1000 && shown < 9000); assert.ok(flops > 3000);
});
test('a regular decides from what that chair can see, and nothing else', () => {
  const r = new Rng(5).next, t = table(1000, 1000, 1000, 1000); for (let k = 0; k < 200; k++) { for (const s of t.seats) s!.stack = 1000; deal(t, r, O); for (let n = 0; n < k % 9 && !t.hand!.over; n++) npcMove(t, r, REG[k % 8]); if (t.hand!.over) continue; const i = t.hand!.at, v = view(t, i), a = decide(v, REG[k % 8], new Rng(k).next); for (const [j, s] of t.seats.entries()) if (j !== i) s!.cards = [0, 1]; assert.deepEqual(decide(view(t, i), REG[k % 8], new Rng(k).next), a); assert.deepEqual(view(t, i), v); assert.deepEqual(v.cards, t.seats[i]!.cards); }
});

// ---- in the game
const cash = (w: any, p: any) => fresh(w, 'player', p).credits, poker = (w: any) => w.all('poker')[0];
const world = (n = 1, o: any = {}) => { const { w, c } = makeWorld({ seed: 4, ...o }), P = Array.from({ length: n }, () => person(w, 'captain')); w.tx(() => { for (const p of P) { const me = w.get('player', p.id)!; me.xp = 300; me.credits = 5000; } }); return { w, c, P }; };
const shot = (w: any, p: any, q: any = { tab: 'poker' }) => build({ w, me: w.get('player', p.id)!, q, art: new Art(w.D, emptyArt()) }, 'casino');
/** Everything everybody has, the house's share included. */
const all = (w: any) => w.all('player').reduce((a: number, p: any) => a + p.credits, 0) + w.all('regular').reduce((a: number, r: any) => a + r.bank, 0) + w.all('poker').reduce((a: number, t: any) => a + t.raked + chips(t), 0);
const mySeat = (w: any, p: any) => poker(w).seats.find((s: any) => s?.id === p.id && !s.gone);
const calmly = (w: any, p: any) => { const t = poker(w), m = may(t, t.hand.at); doIt(w, p, 'poker_play', { what: m.call ? 'call' : 'check', hand: t.hand.n }); };

test('one person can play whole hands against the regulars, through the buttons', () => {
  const { w, P: [a] } = world(); shot(w, a); shot(w, a, { tab: 'poker', help: 1 }); refuses(() => doIt(w, a, 'poker_sit', { level: 'high', amount: 4000 }), /level 5/); refuses(() => doIt(w, a, 'poker_sit', { level: 'small', amount: 100 }), /at least/); refuses(() => doIt(w, a, 'poker_sit', { level: 'small', amount: 1001 }), /most/); refuses(() => doIt(w, a, 'poker_sit', { level: 'small', amount: 'x' }), /at least/);
  doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }); assert.equal(cash(w, a), 4000); assert.equal(poker(w).seats.filter(Boolean).length, 4); refuses(() => doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }), /already have a chair/); let was = all(w), spoke = 0, xp = fresh(w, 'player', a).xp, played = 0;
  for (let k = 0; k < 60; k++) { if (!mySeat(w, a).stack) doIt(w, a, 'poker_buy', { amount: 500 }); doIt(w, a, 'poker_deal'); shot(w, a, { tab: 'poker', help: 1 }); while (!poker(w).hand.over) { assert.equal(poker(w).seats[poker(w).hand.at].id, a.id); const m = may(poker(w), poker(w).hand.at); if (k % 5 === 4 && m.max) doIt(w, a, 'poker_play', { what: 'raise', amount: m.min }); else calmly(w, a); shot(w, a); played++; } assert.equal(all(w), was, `hand ${k}`); assert.ok(poker(w).seats.filter(Boolean).length >= 2); if (poker(w).log.some((x: string) => x.includes('"'))) spoke++; if (cash(w, a) < 500) break; }
  assert.ok(played > 30); assert.ok(spoke > 5); assert.equal(fresh(w, 'player', a).xp, xp); refuses(() => doIt(w, a, 'poker_play', { what: 'call' }), /no hand/); const s = fresh(w, 'player', a).stats.casino; doIt(w, a, 'poker_leave'); assert.equal(cash(w, a), 5000 + s); assert.equal(w.all('poker').length, 0); assert.ok(w.all('regular').every((r: any) => r.bank > 0 && Number.isInteger(r.bank)));
});
test('no browser is ever sent a card it should not see', async () => {
  const { w, P: [a, b] } = world(2); doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }); doIt(w, b, 'poker_sit', { level: 'small', amount: 1000 }); let looked = 0; const { app, base } = await serveIt(w), cl = new Client(base); await cl.call('/api/login', { name: a.name, password: 'long enough' });
  try {
    for (let k = 0; k < 12; k++) {
      w.tx(() => { const j = w.get('job', poker(w).job); if (j) w.retime(j, w.now()); }); w.tick(); let t = poker(w); if (!t) break;
      while (t.hand && !t.hand.over) { for (const me of [a, b]) { let body = JSON.stringify(me === a ? await cl.state('casino', { tab: 'poker' }) : shot(w, b)); const ok = new Set([...t.hand.board, ...(t.seats.find((s: any) => s?.id === me.id)?.cards ?? [])].map(face)); // The log keeps earlier hands, whose cards were on the table; this hand's lines may name only the board.
        const now = t.log.slice(0, t.log.findIndex((x: string) => x.startsWith(`Hand ${t.hand.n}.`)) + 1), old = t.log.slice(now.length); for (const x of old) body = body.replace(JSON.stringify([x]), ''); assert.ok(now.length);
        assert.ok(body.includes('Your move') || body.includes('Waiting for')); for (const x of body.match(/(?:10|[2-9AJQK])[♠♥♦♣]/g) ?? []) assert.ok(ok.has(x), `${x} was sent to ${me.name}`); looked++; } const who = t.seats[t.hand.at].id; calmly(w, who === a.id ? a : b); t = poker(w); }
      w.tx(() => { for (const s of poker(w).seats) if (s && !s.npc && !s.stack) s.stack = 500; });
    }
  } finally { await new Promise<void>(ok => { app.server.closeAllConnections(); app.server.close(() => ok()); }); } assert.ok(looked > 20);
});
test('getting up, travelling or falling asleep in the middle of a hand folds it and returns the chips', () => {
  for (const how of ['leave', 'travel', 'sleep']) {
    const { w, c, P: [a] } = world(); doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }); for (let k = 0; k < 20 && !(poker(w).hand && !poker(w).hand.over); k++) doIt(w, a, 'poker_deal'); const was = all(w), s = mySeat(w, a), stack = s.stack, raked = poker(w).raked; assert.ok(!poker(w).hand.over); let cost = 0;
    if (how === 'leave') doIt(w, a, 'poker_leave'); else if (how === 'sleep') { const had = cash(w, a); w.tx(() => { w.emit('hour'); }); assert.ok(poker(w)); c.add(HOUR); w.tx(() => { w.emit('hour'); }); assert.equal(cash(w, a), had + stack); } else { const to = w.all('point').find((p: any) => p.kind === 'deep')!; const x = w.get('ship', fresh(w, 'player', a).ship)!, l = w.all('lane').find((l: any) => l.a === x.point || l.b === x.point); void to; const other = l ? w.get('point', l.a === x.point ? l.b : l.a)! : to; w.tx(() => { x.docked = null; x.fuel = 999; }); const had = cash(w, a); doIt(w, a, 'travel', { to: other.n }); cost = had + stack - cash(w, a); assert.ok(cost >= 0); }
    assert.equal(w.all('poker').length, 0, how); if (how !== 'travel') assert.equal(cash(w, a), 4000 + stack, how); if (how === 'leave') assert.ok(was - all(w) >= 0 && was - all(w) <= 30 + raked); assert.ok(!w.all('job').some((j: any) => /poker/.test(j.kind)));
  }
});
test('somebody all in who leaves is still paid what they win', () => {
  let paid = 0; for (let seed = 1; seed < 25 && paid < 2; seed++) { const { w, P: [a, b] } = world(2, { seed }); doIt(w, a, 'poker_sit', { level: 'small', amount: 200 }); doIt(w, b, 'poker_sit', { level: 'small', amount: 1000 }); w.tx(() => { w.retime(w.get('job', poker(w).job)!, w.now()); }); w.tick(); const t = () => poker(w); if (!t() || t().hand.over) continue; if (t().seats[t().hand.at].id === b.id) calmly(w, b); if (t().hand.over || t().seats[t().hand.at].id !== a.id) continue; doIt(w, a, 'poker_play', { what: 'all_in' }); if (t().hand.over || mySeat(w, a).stack) continue; const was = all(w); doIt(w, a, 'poker_leave'); assert.equal(all(w), was); assert.equal(cash(w, a), 4800); for (let k = 0; k < 20 && !t().hand.over; k++) calmly(w, b); assert.equal(all(w), was); const h = t().hand; assert.equal(cash(w, a), 4800 + (h.won[a.id] ?? 0) + (200 + h.net[a.id] - (h.won[a.id] ?? 0))); assert.ok(!t().seats.some((s: any) => s?.id === a.id)); if (h.won[a.id]) paid++; }
  assert.ok(paid > 0);
});
test('with company a slow player is folded, hands follow by themselves, and a chair left empty is given up', () => {
  const { w, c, P: [a, b] } = world(2); doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }); assert.equal(poker(w).job, null); doIt(w, b, 'poker_sit', { level: 'small', amount: 1000 }); refuses(() => doIt(w, a, 'poker_deal'), /by itself/); const was = all(w); let slow = 0;
  for (let k = 0; k < 40 && !slow; k++) { pass(w, c, 11_000); const t = poker(w); if (t.hand && !t.hand.over) { const n = t.hand.turn, h = t.hand.n; refuses(() => doIt(w, t.seats[t.hand.at].id === a.id ? b : a, 'poker_play', { what: 'fold' }), /not your turn/); shot(w, a); pass(w, c, 5000); assert.equal(poker(w).hand.turn, n); pass(w, c, 26_000); assert.ok(poker(w).hand.n > h || poker(w).hand.turn > n); assert.ok(poker(w).log.some((x: string) => /too long/.test(x))); slow++; } }
  assert.ok(slow); assert.equal(all(w), was); pass(w, c, 30 * 60_000, 5000); assert.ok(!poker(w) || poker(w).seats.filter((s: any) => s && !s.npc).length < 2); pass(w, c, 2 * HOUR, 60_000); assert.equal(w.all('poker').length, 0); assert.equal(cash(w, a) + cash(w, b), 10_000 + [a, b].reduce((n, p) => n + (fresh(w, 'player', p).stats.casino ?? 0), 0));
});
test('a universe opened again from disk goes on with the same hand', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ks-poker-')), 'u.db'), { w, c, P: [a, b] } = world(2, { path }); doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }); doIt(w, b, 'poker_sit', { level: 'small', amount: 1000 }); for (let k = 0; k < 40 && !(poker(w).hand && !poker(w).hand.over); k++) pass(w, c, 11_000); const t = structuredClone(poker(w)), was = all(w); assert.ok(!t.hand.over); w.close();
  const v = new World(new Data(), path, c.now); v.strict = true; assert.deepEqual(poker(v), t); assert.equal(all(v), was); const who = t.seats[t.hand.at].id; calmly(v, who === a.id ? a : b); assert.equal(all(v), was); pass(v, c, 31_000); assert.ok(poker(v).hand.turn > t.hand.turn + 1 || poker(v).hand.n > t.hand.n || poker(v).hand.over); assert.equal(all(v), was); doIt(v, a, 'poker_leave'); doIt(v, b, 'poker_leave'); assert.equal(v.all('poker').length, 0); v.close();
});
test('regulars remember who cleaned them out, and their purses fill up again', () => {
  const { w, c, P: [a] } = world(); doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 });
  for (let k = 0; k < 300 && !w.all('regular').some((r: any) => r.beaten_by[a.id]); k++) { w.tx(() => { for (const s of poker(w).seats) if (s) s.stack = s.npc ? 40 : 1000; }); doIt(w, a, 'poker_deal'); if (!poker(w).hand.over) doIt(w, a, 'poker_play', { what: 'all_in' }); }
  const r = w.all('regular').find((r: any) => r.beaten_by[a.id])!; assert.ok(r); doIt(w, a, 'poker_leave'); assert.match(JSON.stringify(shot(w, a)), /Remembers you/); w.tx(() => { for (const x of w.all('regular')) if (x.id !== r.id) x.bank = 0; w.get('regular', r.id)!.bank = 1000; w.get('player', a.id)!.credits = 5000; }); doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }); assert.ok(poker(w).log.some((x: string) => x.startsWith(REG.find((q: any) => q.id === r.row).name + ': "') && x.includes(a.name)));
  doIt(w, a, 'poker_leave'); w.tx(() => { for (const x of w.all('regular')) x.bank = 0; }); doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }); refuses(() => doIt(w, a, 'poker_deal'), /out of money/); doIt(w, a, 'poker_leave'); c.add(24 * HOUR); doIt(w, a, 'poker_sit', { level: 'small', amount: 1000 }); assert.equal(poker(w).seats.filter(Boolean).length, 4);
});
