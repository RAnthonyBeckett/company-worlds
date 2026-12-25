import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, person, doIt, fresh, refuses, pass, allScreens, emptyArt } from './util.ts';
import { boards, hanging, feat, holder } from '../src/showoff.ts';
import { build } from '../src/screens.ts';
import { hostDesk } from '../src/host.ts';
import { Art } from '../src/art.ts';
import { DAY, HOUR, type World } from '../src/world.ts';

const page = (w: World, p: any, q: any = {}, id = 'news'): any => build({ w, me: fresh(w, 'player', p), q, art: new Art(w.D, emptyArt()) }, id), has = (s: any, k: string) => s.panels.find((x: any) => x.k === k);
/** A captain with a company and a full treasury. */
function boss(w: World, name: string, gold = 100_000) { const p = person(w, 'captain'); w.tx(() => { fresh(w, 'player', p).credits = 1e6; }); doIt(w, p, 'found_company', { name }); const id = w.all('company').find(c => c.name === name)!.id; w.tx(() => { w.get('company', id)!.treasury = gold; }); return { p, co: () => w.get('company', id)! }; }
const rich = (w: World, role = 'captain', n = 50_000) => { const p = person(w, role); w.tx(() => { fresh(w, 'player', p).credits = n; }); return p; };

test('billboards: the usual companies fill the space, three slots, and the outbid one gets the rest back', () => {
  const { w, c } = makeWorld(), A = boss(w, 'Alpha Works'), B = boss(w, 'Beta Works'), C = boss(w, 'Gamma Works'), E = boss(w, 'Delta Works'); assert.equal(hanging(w).length, 3); assert.ok(has(page(w, A.p), 'boards').items[0].slogan);
  refuses(() => doIt(w, A.p, 'board_rent', { slogan: 'Cheap', rate: 10, days: 2 }), /at least/); refuses(() => doIt(w, A.p, 'board_rent', { slogan: '  ', rate: 500, days: 2 }), /Write something/); refuses(() => doIt(w, A.p, 'board_rent', { slogan: 'x', rate: 90_000, days: 2 }), /treasury has/); refuses(() => doIt(w, person(w), 'board_rent', { slogan: 'x', rate: 500, days: 1 }), /not in a company/);
  doIt(w, A.p, 'board_rent', { slogan: '<b>We\u0007 lift</b>', rate: 500, days: 4 }); assert.equal(A.co().treasury, 98_000); assert.deepEqual(hanging(w).map(x => x.name), ['Alpha Works']); assert.equal(hanging(w)[0].slogan, '<b>We  lift</b>');
  doIt(w, B.p, 'board_rent', { slogan: 'Beta', rate: 600, days: 4 }); doIt(w, C.p, 'board_rent', { slogan: 'Gamma', rate: 700, days: 4 }); refuses(() => doIt(w, E.p, 'board_rent', { slogan: 'Delta', rate: 500, days: 4 }), /Every board is taken/); assert.equal(E.co().treasury, 100_000);
  pass(w, c, DAY); const before = A.co().treasury; doIt(w, E.p, 'board_rent', { slogan: 'Delta', rate: 501, days: 2 }); assert.equal(A.co().treasury - before, 1500, 'three of four days come back'); assert.deepEqual(boards(w).map(b => b.slogan), ['Gamma', 'Beta', 'Delta']); assert.match(fresh(w, 'player', A.p).alerts[0].text, /1,500 cr is back/);
  assert.equal(has(page(w, A.p, {}, 'market'), 'boards').items.length, 1); const t = B.co().treasury; doIt(w, B.p, 'board_rent', { slogan: 'Beta two', rate: 800, days: 1 }); assert.equal(B.co().treasury, t + 1800 - 800); assert.equal(boards(w).length, 3);
  const g = C.co().treasury; doIt(w, C.p, 'board_drop'); assert.equal(C.co().treasury, g + 2100); pass(w, c, 3 * DAY, HOUR); assert.equal(w.all('board').length, 0); assert.equal(hanging(w).length, 3); assert.equal(w.where('job', j => j.kind === 'board').length, 0);
});
test('only an officer rents a board', () => {
  const { w } = makeWorld(), A = boss(w, 'Alpha Works'), m = person(w); w.tx(() => { w.add('membership', { company: A.co().id, player: m.id, rank: 'member', joined_at: w.now() }); }); refuses(() => doIt(w, m, 'board_rent', { slogan: 'x', rate: 500, days: 1 }), /Only an officer/); assert.ok(page(w, m, { tab: 'ads' }).panels.length > 3);
});
test('a wanted poster comes from the bounty, takes a quote, and goes when the bounty is paid', () => {
  const { w } = makeWorld(), a = rich(w), b = rich(w, 'pirate'), x = rich(w), sum = () => [a, b, x].reduce((n, p) => n + w.ledger(p.id, 200).filter(r => /contract/i.test(r.why) && !/^First time/.test(r.why)).reduce((m, r) => m + r.delta, 0), 0), start = sum(), name = fresh(w, 'player', b).name; assert.equal(has(page(w, a), 'posters'), undefined);
  refuses(() => doIt(w, b, 'poster_quote', { text: 'Me' }), /Nobody has put a price/); doIt(w, a, 'contract_post', { type: 'bounty', target: name, reward: 3000, days: 5 }); assert.equal(sum(), start - 3000); doIt(w, x, 'contract_post', { type: 'bounty', target: name, reward: 1000, days: 5 });
  doIt(w, b, 'poster_quote', { text: 'My good side,\n<i>please</i>' }); const P = has(page(w, a), 'posters').items[0]; assert.equal(P.name, name); assert.equal(P.amount, '4,000 cr'); assert.equal(P.quote, 'My good side, <i>please</i>'); assert.ok(P.text && P.pic); assert.equal(P.actions.length, 0); assert.equal(has(page(w, b), 'posters').items[0].actions.length, 1);
  doIt(w, a, 'mute', { id: b.id }); assert.equal(has(page(w, a), 'posters').items[0].quote, null); const got = () => w.ledger(x.id, 200).filter(r => /contract/i.test(r.why) && !/^First time/.test(r.why)).reduce((m, r) => m + r.delta, 0), pot = got();
  w.tx(() => { w.emit('killed', { player: fresh(w, 'player', x), ship: w.get('ship', fresh(w, 'player', b).ship)!, victim: fresh(w, 'player', b), bad: false, point: 'x' }); }); assert.equal(got(), pot + 3000 + 1000, 'the bounty, and their own money back'); assert.equal(sum(), start); assert.equal(has(page(w, a), 'posters'), undefined);
});
test('trophies come from what happens, records are held by the best, and news tells it once a day', () => {
  const { w, c } = makeWorld(), a = rich(w), b = rich(w), P = (p: any) => fresh(w, 'player', p), told = () => w.read('news', 100).filter(n => /best trade on record/.test(n.text)).length, sell = (p: any, profit: number) => w.tx(() => w.emit('sold', { player: P(p), profit, qty: 1 }));
  assert.ok(has(page(w, a, {}, 'record'), 'shelf').items.every((x: any) => x.best === null)); sell(a, 2000); assert.equal(told(), 0, 'the first mark beats nobody'); sell(b, 3000); assert.equal(told(), 1); sell(a, 4000); assert.equal(told(), 1, 'once a day'); assert.ok(P(b).alerts.some((x: any) => /taken your record/.test(x.text)));
  pass(w, c, DAY + HOUR, HOUR); sell(b, 5000); assert.equal(told(), 2); sell(a, 100); assert.equal(holder(w, 'trade')!.n, 5000); const S = (p: any) => has(page(w, p, {}, 'record'), 'shelf').items.find((x: any) => x.name === 'Best single trade'); assert.equal(S(b).top, true); assert.equal(S(a).top, false); assert.equal(S(a).best, '4,000 cr');
  w.tx(() => { w.emit('gambled', { player: P(a), stake: 50, won: 700 }); w.emit('gambled', { player: P(a), stake: 50, won: -90 }); w.emit('looted', { player: P(a), hot: true, from: { tag: null, hull: 'scout' } }); w.emit('looted', { player: P(a), hot: false, from: { tag: null, hull: 'scout' } }); w.emit('arrive', { player: P(a), ship: w.get('ship', P(a).ship), point: w.get('ship', P(a).ship)!.point, last: false }); w.emit('arrive', { player: P(a), ship: w.get('ship', P(a).ship), point: w.get('ship', P(a).ship)!.point, last: true }); w.emit('salvaged', { player: P(a), value: 77 }); }); const f = P(a).feats; assert.deepEqual([f.win.n, f.loss.n, f.robbed.n, f.trip.n, f.salvage.n], [700, 90, 1, 2, 77]);
  doIt(w, a, 'contract_post', { type: 'bounty', target: P(b).name, reward: 900, days: 5 }); pass(w, c, HOUR); assert.equal(P(b).feats.wanted.n, 900); assert.match(JSON.stringify(page(w, a, { tab: 'ranks' })), /Longest trip/); w.tx(() => { P(b).removed = true; }); assert.equal(holder(w, 'trade')!.n, 4000);
});
test('small ads are paid by the line, hide a name from players only, and respect muting', () => {
  const { w, c } = makeWorld(), a = rich(w), b = rich(w), x = rich(w), name = fresh(w, 'player', a).name; doIt(w, x, 'mute', { id: a.id }); const had = fresh(w, 'player', a).credits;
  doIt(w, a, 'notice_post', { text: `Your ship smells of soup. ${'y'.repeat(50)}` }); assert.equal(had - fresh(w, 'player', a).credits, 240); refuses(() => doIt(w, a, 'notice_post', { text: 'z'.repeat(400) }), /lines of/);
  const seen = has(page(w, b), 'notices'); assert.equal(seen.items[0].from, 'Name withheld'); assert.ok(!JSON.stringify(seen).includes(name) && !JSON.stringify(seen).includes(a.id)); assert.equal(has(page(w, x), 'notices'), undefined); doIt(w, b, 'mute', { id: a.id }); assert.ok(has(page(w, b), 'notices'), 'muting now does not give the writer away'); doIt(w, a, 'notice_post', { text: 'Signed.', signed: true }); assert.equal(has(page(w, b), 'notices').items.length, 1);
  pass(w, c, DAY + HOUR, HOUR); assert.equal(w.all('notice').length, 0);
});
test('a singing telegram arrives as an alert, signed or not, and never from somebody muted', () => {
  const { w } = makeWorld(), a = rich(w), b = rich(w), to = fresh(w, 'player', b).name, from = fresh(w, 'player', a).name, last = () => fresh(w, 'player', b).alerts[0]?.text ?? '';
  refuses(() => doIt(w, a, 'telegram', { name: from }), /free/); doIt(w, a, 'telegram', { name: to, song: 'insult', signed: false }); assert.match(last(), /sings: ".+" He will not say who paid/); assert.ok(!last().includes(from)); assert.ok(!last().includes('{')); assert.equal(fresh(w, 'player', a).credits, 49_850);
  doIt(w, a, 'telegram', { name: to, song: 'love', signed: true }); assert.ok(last().includes(from)); doIt(w, b, 'mute', { id: a.id }); const n = fresh(w, 'player', b).alert_n; assert.equal(doIt(w, a, 'telegram', { name: to }).msg, 'Sung, with feeling.'); assert.equal(fresh(w, 'player', b).alert_n, n); doIt(w, a, 'telegram', { name: to }); doIt(w, a, 'telegram', { name: to }); refuses(() => doIt(w, a, 'telegram', { name: to }), /gone home/);
});
test('the host sees who wrote what and can take it down', async () => {
  const { w } = makeWorld(), A = boss(w, 'Alpha Works'), a = rich(w), b = rich(w), H = hostDesk(w, new Art(w.D, emptyArt()), { save_file: 'saves/x.db' }, p => join(tmpdir(), p)), ads = (): any[] => (H.state() as any).ads;
  doIt(w, A.p, 'board_rent', { slogan: 'Rude word', rate: 500, days: 2 }); doIt(w, a, 'notice_post', { text: 'Ruder' }); doIt(w, a, 'telegram', { name: fresh(w, 'player', b).name }); doIt(w, b, 'contract_post', { type: 'bounty', target: fresh(w, 'player', a).name, reward: 500 }); doIt(w, a, 'poster_quote', { text: 'Rudest' });
  assert.equal(ads().length, 4); assert.equal(ads().filter(x => x.who.includes(fresh(w, 'player', a).name)).length, 3); for (const x of ads().filter(x => x.id)) assert.equal(await H.act('drop_ad', { id: x.id }), 'Taken down.'); assert.deepEqual(ads().map(x => x.kind), ['Telegram, unsigned']); assert.equal(A.co().treasury, 100_000); await assert.rejects(async () => H.act('drop_ad', { id: 'no' }), /not there/);
});
test('it all survives a restart, and a save from before has nothing missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ks-show-')), path = join(dir, 'u.db'); let { w } = makeWorld({ path }); const A = boss(w, 'Alpha Works'), b = rich(w); doIt(w, A.p, 'board_rent', { slogan: 'Still here', rate: 500, days: 5 }); doIt(w, A.p, 'notice_post', { text: 'Still here too' }); w.tx(() => feat(w, fresh(w, 'player', b), 'win', 5000)); w.close();
  const again = makeWorld({ path }); w = again.w; assert.equal(boards(w)[0].slogan, 'Still here'); assert.equal(has(page(w, b), 'notices').items.length, 1); assert.equal(holder(w, 'win')!.p.id, b.id); pass(w, again.c, 6 * DAY, HOUR); assert.equal(boards(w).length, 0);
  w.tx(() => { for (const p of w.all('player')) { delete p.feats; delete p.stats.kills; } }); const all: any = allScreens(w, b.id); for (const id of ['news', 'record', 'market']) assert.ok(all[id].panels.length); w.close(); rmSync(dir, { recursive: true, force: true });
});
