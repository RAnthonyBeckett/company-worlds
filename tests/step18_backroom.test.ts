import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, person, doIt, fresh, refuses, pass, allScreens, Clock } from './util.ts';
import { World, MIN, HOUR, DAY } from '../src/world.ts';
import { Data } from '../src/data.ts';
import { shipOf } from '../src/people.ts';
import { live, coming, houseSale, limit, nextBid, letIn } from '../src/backroom.ts';
import { build } from '../src/screens.ts';
import { Art } from '../src/art.ts';
import { emptyArt } from './util.ts';

const X = makeWorld().D.t.backroom, cash = (w: any, p: any) => fresh(w, 'player', p).credits, locker = (w: any, p: any) => fresh(w, 'player', p).br?.locker ?? [], ship = (w: any, p: any) => shipOf(w, fresh(w, 'player', p))!;
const show = (w: any, p: any) => build({ w, me: fresh(w, 'player', p), q: { tab: 'backroom' }, art: new Art(w.D, emptyArt()) }, 'casino');
/** Docked behind the casino door, with money and a bad name. */
const ready = (w: any, ...ps: any[]) => w.tx(() => { const s = w.find('station', (s: any) => s.casino); for (const p of ps) { const me = w.get('player', p.id)!, x = shipOf(w, me)!; x.point = s.point; x.docked = s.id; x.cargo = {}; x.cost = {}; x.stolen = {}; me.credits = 100000; me.alignment = -300; me.xp = 200; } });
/** Runs on to a moment of the next sale: minutes after it opens. */
const toSale = (w: any, c: Clock, minutes: number) => { const o = coming(w).opens; pass(w, c, o + minutes * MIN - w.now()); };
/** Three players at the door, with nothing else in the universe to pay or charge them. */
const setup = (o: any = {}) => { const { w, c, D } = makeWorld({ seed: 4, ...o }), a = person(w, 'captain'), b = person(w, 'pirate'), s = person(w, 'captain'); pass(w, c, 45 * MIN); ready(w, a, b, s); return { w, c, D, a, b, s }; };
const quiet = (D: any) => { for (const b of D.t.backroom.bidders) b.purse = 0; };

test('the doorman keeps strangers out until they have done one of the things he likes', () => {
  const { w, a } = setup(); w.tx(() => { w.get('player', a.id)!.alignment = 0; }); assert.ok(!letIn(w, fresh(w, 'player', a))); assert.match(JSON.stringify(show(w, a)), /door with a man/); refuses(() => doIt(w, a, 'br_bribe'), /does not move/); refuses(() => doIt(w, a, 'br_sell', { what: 'metals', qty: 1, start: 1 }), /does not move/);
  for (let i = 0; i < X.door.drinks; i++) doIt(w, a, 'br_drink'); assert.equal(cash(w, a), 100000 - X.door.drinks * X.door.drink_price); assert.ok(letIn(w, fresh(w, 'player', a))); assert.match(JSON.stringify(show(w, a)), /Recent sales/);
  const { w: w2, a: g } = setup(); w2.tx(() => { w2.get('player', g.id)!.alignment = 0; w2.emit('gambled', { player: w2.get('player', g.id), stake: X.door.staked, won: 0 }); }); assert.ok(letIn(w2, fresh(w2, 'player', g)));
});
test('house sales come round by themselves, are the same when asked twice, and leave no records in 30 days', () => {
  const { w, c, a } = setup(); const k = coming(w).slot; assert.deepEqual(houseSale(w, k), houseSale(w, k)); assert.equal(coming(w).lots.length, X.house_lots); for (let h = 0; h < 30; h++) { toSale(w, c, 5); assert.ok(live(w)); show(w, a); toSale(w, c, 26); assert.ok(live(w)!.open); show(w, a); toSale(w, c, 45); assert.equal(live(w), null); show(w, a); }
  pass(w, c, 30 * DAY, 6 * HOUR); show(w, a); assert.equal(w.all('backroom').length, 0); assert.equal(w.where('job', j => j.kind === 'backroom').length, 0);
});
test('sealed bids stay sealed, the best one stands, and every other credit goes back', () => {
  const { w, c, D, a, b, s } = setup(); quiet(D); w.tx(() => { const x = ship(w, s); x.cargo.metals = 30; x.stolen.metals = 12; x.cost.metals = 7; }); refuses(() => doIt(w, s, 'br_sell', { what: 'metals:hot', qty: 13, start: 100 }), /have 12/); refuses(() => doIt(w, s, 'br_sell', { what: 'metals', qty: 19, start: 100 }), /have 18/);
  doIt(w, s, 'br_sell', { what: 'metals:hot', qty: 10, start: 100 }); assert.equal(ship(w, s).cargo.metals, 20); assert.equal(ship(w, s).stolen.metals, 2); refuses(() => doIt(w, a, 'br_bid', { lot: 'p1', amount: 200 }), /No sale is on/); toSale(w, c, 2);
  refuses(() => doIt(w, s, 'br_bid', { lot: 'p1', amount: 200 }), /own lot/); refuses(() => doIt(w, a, 'br_bid', { lot: 'p1', amount: 99 }), /start at/); refuses(() => doIt(w, a, 'br_bid', { lot: 'p1', amount: 1e6 }), /costs/); doIt(w, a, 'br_bid', { lot: 'p1', amount: 4321 }); refuses(() => doIt(w, a, 'br_bid', { lot: 'p1', amount: 4321 }), /only go up/); doIt(w, a, 'br_bid', { lot: 'p1', amount: 5321 }); doIt(w, b, 'br_bid', { lot: 'p1', amount: 6000 }); assert.equal(cash(w, a), 94679); assert.ok(!/5,?321/.test(JSON.stringify(show(w, b)))); assert.ok(!/5,?321/.test(JSON.stringify(show(w, s))));
  toSale(w, c, 0); // the clock is past this sale's end now
  assert.equal(cash(w, a), 100000); assert.equal(cash(w, b), 94000); assert.equal(cash(w, s), 100000 + 6000 - 600); assert.equal(locker(w, b).length, 1); assert.equal(w.all('backroom').length, 0);
  const id = locker(w, b)[0].id; w.tx(() => { ship(w, b).cargo = {}; }); doIt(w, b, 'br_collect', { id }); assert.equal(ship(w, b).cargo.metals, 10); assert.equal(ship(w, b).stolen.metals, 10); assert.equal(ship(w, b).cost.metals, 600); assert.equal(locker(w, b).length, 0); refuses(() => doIt(w, b, 'br_collect', { id }), /not in your locker/);
});
test('open bidding returns the money at once, and a late bid buys everybody a little time, but not for ever', () => {
  const { w, c, D, a, b, s } = setup(); quiet(D); w.tx(() => { ship(w, s).cargo.food = 10; }); doIt(w, s, 'br_sell', { what: 'food', qty: 10, start: 50 }); toSale(w, c, 25); const lot = () => w.all('backroom')[0].lots.find((l: any) => l.key === 'p1'); assert.ok(w.all('backroom')[0].open); doIt(w, a, 'br_bid', { lot: 'p1', amount: 50 }); refuses(() => doIt(w, a, 'br_bid', { lot: 'p1', amount: 500 }), /already yours/); refuses(() => doIt(w, b, 'br_bid', { lot: 'p1', amount: 59 }), /60/); doIt(w, b, 'br_bid', { lot: 'p1', amount: 60 }); assert.equal(cash(w, a), 100000);
  const end = lot().ends; pass(w, c, end - w.now() - 5000); let who = a, n = 0; while (w.all('backroom').length && n < 100) { const l = lot(); if (l.done) break; assert.ok(l.ends <= end + X.extend_max_minutes * MIN); doIt(w, who, 'br_bid', { lot: 'p1', amount: nextBid(w, l) }); who = who === a ? b : a; n++; pass(w, c, 30_000); } assert.ok(n > 15 && n < 40, `${n} late bids`);
  const won = locker(w, a).length ? a : b, lost = won === a ? b : a; assert.equal(cash(w, lost), 100000); const paid = 100000 - cash(w, won); assert.ok(paid > 60); assert.equal(cash(w, s), 100000 + paid - Math.round(paid * X.house_cut)); assert.equal(w.all('backroom').length, 0);
});
test('unsold lots go home, gear comes back as it was, and Republic gear is not for sale', () => {
  const { w, c, D, s } = setup(); quiet(D); const [g, r, f] = w.tx(() => { ship(w, s).cargo.alloy = 8; ship(w, s).cost.alloy = 21; return [['coil', 'bought', null], ['sentinel', 'commissioned', null], ['pulse', 'bought', ship(w, s).id]].map(([row, from, on]) => w.add('gear_item', { row, from, owner: s.id, ship: on, t: 0 }).id); });
  refuses(() => doIt(w, s, 'br_sell', { what: 'gear:' + r, start: 5 }), /Republic/); refuses(() => doIt(w, s, 'br_sell', { what: 'gear:' + f, start: 5 }), /off the ship/); doIt(w, s, 'br_sell', { what: 'gear:' + g, start: 900 }); doIt(w, s, 'br_sell', { what: 'alloy', qty: 8, start: 900 }); assert.ok(!w.get('gear_item', g)); show(w, s); toSale(w, c, 10); toSale(w, c, 0);
  const back = w.where('gear_item', x => x.owner === s.id && x.row === 'coil'); assert.equal(back.length, 1); assert.equal(back[0].from, 'bought'); assert.deepEqual(locker(w, s).map((x: any) => [x.good, x.q, x.hot, x.cost]), [['alloy', 8, false, 21]]); assert.equal(cash(w, s), 100000); w.tx(() => { ship(w, s).docked = null; }); w.tx(() => { w.get('player', s.id)!.alignment = 500; }); assert.match(JSON.stringify(show(w, s)), /Your locker/);
});
test('computer bidders keep to their own limit and purse, and never look at a sealed bid', () => {
  const { w, c, a, b } = setup(); for (let i = 0; i < 40; i++) { const A = houseSale(w, 5000 + i); for (const l of A.lots) for (const x of X.bidders) { const n = limit(w, A.slot, l, x); assert.ok(n <= x.purse); assert.equal(n, limit(w, A.slot, { ...l, bids: { x: 1 }, top: { amount: 9e9 } }, x)); if (l.sting && x.nose) assert.equal(n, 0); } }
  toSale(w, c, 1); const A = live(w)!, l = A.lots.find((l: any) => X.bidders.some((x: any) => limit(w, A.slot, l, x) > l.start * 1.3))!, most = Math.max(...X.bidders.map((x: any) => limit(w, A.slot, l, x))); doIt(w, a, 'br_bid', { lot: l.key, amount: l.start }); toSale(w, c, 25 - 120); const L = () => w.all('backroom')[0].lots.find((y: any) => y.key === l.key)!; assert.ok(L().top.npc); assert.ok(L().top.amount <= most); assert.equal(cash(w, a), 100000);
  for (const y of w.all('backroom')[0].lots) if (y.top?.npc) { const x = X.bidders.find((x: any) => x.id === y.top.who); assert.ok(w.all('backroom')[0].lots.reduce((s: number, z: any) => s + (z.top?.who === x.id ? z.top.amount : 0), 0) <= x.purse); }
  doIt(w, b, 'br_bid', { lot: l.key, amount: Math.ceil(most * 1.2) }); assert.equal(L().top.who, b.id);
});
test('a sale in progress survives a restart from disk, with every credit and crate accounted for', () => {
  const dir = mkdtempSync(join(tmpdir(), 'br-')), path = join(dir, 'u.db'), { w, c, D, a, b, s } = setup({ path }); quiet(D); w.tx(() => { ship(w, s).cargo.rares = 5; }); doIt(w, s, 'br_sell', { what: 'rares', qty: 5, start: 100 }); toSale(w, c, 3); doIt(w, a, 'br_bid', { lot: 'p1', amount: 700 }); doIt(w, b, 'br_bid', { lot: 'p1', amount: 800 }); w.close();
  const D2 = new Data(undefined, {}); quiet(D2); const w2 = new World(D2, path, c.now); w2.strict = true; assert.equal(w2.all('backroom').length, 1); c.add(3 * HOUR); w2.tick(); assert.equal(cash(w2, a), 100000); assert.equal(cash(w2, b), 99200); assert.equal(cash(w2, s), 100720); assert.equal(locker(w2, b)[0].q, 5); assert.equal(w2.all('backroom').length, 0); w2.close(); rmSync(dir, { recursive: true, force: true });
});
test('many random sales neither make nor lose a credit or a crate', () => {
  const { w, c, D, a, b, s } = setup(); quiet(D); const all = [a, b, s]; w.tx(() => { for (const p of all) ship(w, p).cargo = { metals: 40, food: 20 }; });
  const goods = () => all.reduce((n, p) => n + (['metals', 'food'] as string[]).reduce((m, g) => m + (ship(w, p).cargo[g] ?? 0), 0) + locker(w, p).reduce((m: number, x: any) => m + (x.q ?? 0), 0), 0) + w.all('backroom').flatMap(A => A.lots).reduce((n: number, l: any) => n + (l.seller && !l.done ? l.q : 0), 0);
  const credits = () => all.reduce((n, p) => n + cash(w, p), 0) + w.all('backroom').flatMap(A => A.lots).reduce((n: number, l: any) => n + (Object.values(l.bids) as number[]).reduce((x, y) => x + y, 0) + (l.top && !l.top.npc && !l.done ? l.top.amount : 0), 0);
  const r = (n: number) => Math.floor(w.rand() * n), g0 = goods(); let cut = 0, bids = 0; for (let i = 0; i < 25; i++) {
    for (const p of all) try { doIt(w, p, 'br_sell', { what: ['metals', 'food'][r(2)], qty: 1 + r(12), start: 1 + r(300) }); } catch (e: any) { assert.match(e.message, /You have|lots each/); } const c0 = credits(); toSale(w, c, 2);
    for (let k = 0; k < 14; k++) { const A = live(w); if (!A) break; const L = A.lots.filter((l: any) => l.seller); if (!L.length) break; try { doIt(w, all[r(3)], 'br_bid', { lot: L[r(L.length)].key, amount: 1 + r(900) }); bids++; } catch (e: any) { assert.match(e.message, /own lot|start at|only go up|already yours|next bid|hammer/); } assert.equal(credits(), c0); assert.equal(goods(), g0); pass(w, c, 2 * MIN); }
    pass(w, c, 50 * MIN); assert.equal(w.all('backroom').length, 0); const now = credits(), sold = c0 - now; assert.ok(sold >= 0, `credits appeared: ${-sold}`); cut += sold; const S = (w.U.back_sales as any[]).filter(x => x.t > w.now() - 2 * HOUR && x.who), due = S.reduce((n, x) => n + Math.round(x.amount * X.house_cut), 0); assert.equal(sold, due); assert.equal(goods(), g0);
    for (const p of all) for (const x of locker(w, p)) try { doIt(w, p, 'br_collect', { id: x.id }); } catch (e: any) { assert.match(e.message, /hold is full/); } assert.equal(goods(), g0);
  } assert.ok(bids > 40 && cut > 0, `${bids} bids`);
});
test('crates hold what the table says and are worth a little less than they cost', () => {
  const { w, a } = setup(); let paid = 0, got = 0; const seen = new Set<string>(), size = X.crates.sizes[1]; for (let i = 0; i < 600; i++) {
    w.tx(() => { const me = w.get('player', a.id)!; me.br = { visits: 0, staked: 0, drinks: 0, n: 1, locker: [{ id: 1, size: size.id }] }; }); const c0 = cash(w, a), g0 = w.where('gear_item', g => g.owner === a.id).length, r = doIt(w, a, 'br_open', { id: 1 }); assert.ok(!/[{}]/.test(r.msg)); paid += size.worth * X.start.crate; got += cash(w, a) - c0; for (const x of locker(w, a)) { got += x.q * w.D.good(x.good).price; assert.ok(x.hot); seen.add('goods'); } const gs = w.where('gear_item', g => g.owner === a.id); if (gs.length > g0) { got += w.D.row('gear', gs[gs.length - 1].row).price; seen.add('gear'); } if (cash(w, a) > c0) seen.add('credits');
  } const curios = fresh(w, 'player', a).curios; assert.equal(curios.length, X.curios.length); assert.equal(seen.size, 3); assert.ok(got < paid && got > paid * 0.4, `paid ${paid}, got ${got}`); show(w, a); allScreens(w, a.id);
});
test('a Republic sting can be noticed, and hurts whoever buys it', () => {
  const { w, c, D, a, b } = setup(); quiet(D); let n = 0; for (let i = 0; i < 400; i++) { const S = houseSale(w, 9000 + i).lots.filter((l: any) => l.sting); assert.ok(S.length < 2); if (S.length) { n++; assert.ok(X.sting.tells.some((t: string) => S[0].text.endsWith(t))); } } assert.ok(n > 60 && n < 140, `${n} of 400`);
  while (!coming(w).lots.some((l: any) => l.sting)) pass(w, c, 2 * HOUR); const l = coming(w).lots.find((l: any) => l.sting); w.tx(() => { w.get('player', a.id)!.credits = 9e6; w.get('player', a.id)!.debts = {}; }); assert.ok(doIt(w, b, 'br_bribe').msg.includes(l.name)); refuses(() => doIt(w, b, 'br_bribe'), /all he knows/); toSale(w, c, 1); doIt(w, a, 'br_bid', { lot: l.key, amount: l.start }); const gear = w.where('gear_item', g => g.owner === a.id).length; pass(w, c, HOUR);
  const me = fresh(w, 'player', a); assert.equal(me.credits, 9e6 - l.start); assert.equal(locker(w, a).length, 0); assert.equal(w.where('gear_item', g => g.owner === a.id).length, gear); assert.ok(me.wanted_until > w.now() || me.debts.republic >= X.sting.fine_least); assert.ok(w.read('news', 20).some((x: any) => x.text.includes(me.name)));
});
test('no text here shouts', () => { assert.ok(!JSON.stringify(X).includes('!')); });
