// The back room: a black market auction behind the casino. Texts, prices and people are in data/backroom.json.
// The house's lots are worked out from the universe seed and the number of the sale, so a sale nobody touches never becomes a record.
// It becomes one with the first bid or the first player's lot. From then on bids are held on the lot, and goods and gear live in the lot until they go to somebody.
import { World, Rng, refuse, on, onJob, DAY, HOUR, MIN, type Rec } from './world.ts';
import { order, earn, spend, cr, shipOf, alert, align, news, owe } from './people.ts';
import { mine, mustBeFree, addCargo, takeCargo, room } from './ship.ts';
import { noDoor } from './casino.ts';
import { casinoRoom } from './screens_social.ts';
import { act, num, until, when, text, N, type Panel } from './screens.ts';

const T = (w: World) => w.D.t.backroom, SELF = { tab: 'backroom' };
const say = (msg: string) => ({ msg, open: 'casino', q: SELF });
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h | 0; };
/** Chance that depends only on the universe and a name, so it can be asked again and gives the same answer. */
const dice = (w: World, name: string) => { const r = new Rng(hash(`${w.U.seed}|backroom|${name}`)); r.next(); return r.next; };
const pickBy = <X>(r: () => number, a: X[]): X => a[Math.floor(r() * a.length)];
const weighBy = <X extends { weight: number }>(r: () => number, a: X[]): X => { let x = r() * a.reduce((s, y) => s + y.weight, 0); for (const y of a) { x -= y.weight; if (x < 0) return y; } return a[a.length - 1]; };
const between = (r: () => number, [a, b]: number[]) => a + r() * (b - a);
const nice = (n: number) => n < 200 ? Math.max(10, Math.round(n / 10) * 10) : Math.round(n / 50) * 50;

// ---- the door
/** What a player has done to be let in. Reading it changes nothing. */
const past = (me: Rec) => ({ visits: 0, staked: 0, drinks: 0, locker: [] as any[], ...me.br });
const book = (me: Rec): any => me.br = past(me);
export function letIn(w: World, me: Rec): boolean { const d = T(w).door, b = past(me); return me.alignment <= d.alignment || b.visits >= d.visits || b.staked >= d.staked || b.drinks >= d.drinks; }
const casino = (w: World, me: Rec) => { const no = noDoor(w, me); if (no) refuse(no + '.'); };
const enter = (w: World, me: Rec) => { casino(w, me); if (!letIn(w, me)) refuse(`${T(w).doorman.name} does not move. You are not on the list, and there is no list.`); };
const visit = (w: World, me: Rec) => { const b = book(me), day = Math.floor(w.now() / DAY); if (b.day !== day) { b.day = day; b.visits++; } return b; };
on('gambled', (w, { player: me, stake }) => { if (me && !me.npc) visit(w, me).staked += Math.max(0, stake || 0); });
on('order', (w, { player: me, name }) => { if (['sit', 'hire', 'br_drink'].includes(name)) visit(w, me); });
order('br_drink', (w, me) => { casino(w, me); const X = T(w), b = book(me); spend(w, me, X.door.drink_price, `A drink for ${X.doorman.name}`); const was = letIn(w, me); b.drinks++; return say(w.pick(X.doorman.drink as string[]) + (!was && letIn(w, me) ? ' Then he steps to one side.' : '')); });
order('br_bribe', (w, me) => {
  enter(w, me); const X = T(w), A = live(w) ?? coming(w), b = book(me); if (b.tip?.slot === A.slot) refuse('He has told you all he knows about this sale.'); spend(w, me, X.door.bribe_price, `A word from ${X.doorman.name}`);
  const s = A.lots.find((l: any) => l.sting && !l.done); b.tip = { slot: A.slot, text: s ? X.doorman.sting.replace('{lot}', s.name) : X.doorman.clean }; return say(b.tip.text);
});

// ---- the sales
const every = (w: World) => T(w).every_hours * HOUR;
/** A sale as the house alone would hold it. Nothing is written. */
function houseSale(w: World, slot: number): Rec {
  const X = T(w), r = dice(w, `sale ${slot}`), opens = slot * every(w), ends = opens + X.open_minutes * MIN, A: Rec = { id: '', slot, opens, sealed: ends - X.bidding_minutes * MIN, ends, open: false, lots: [], sales: [] };
  for (let i = 0; i < X.house_lots; i++) {
    const h: any = weighBy(r, X.house), l: any = { key: `h${i}`, kind: h.kind, seller: null, text: pickBy(r, h.texts.filter((x: string) => !A.lots.some((l: any) => l.text === x)).concat(A.lots.filter((l: any) => l.kind === h.kind).length >= h.texts.length ? h.texts : [])), bids: {}, top: null, log: [], ends, done: false };
    if (h.kind === 'goods') { const g: any = pickBy(r, w.D.rows('goods')), worth = h.from * (h.to / h.from) ** r(); Object.assign(l, { good: g.id, q: Math.max(5, Math.round(worth / g.price)), hot: true }); l.start = nice(l.q * g.price * X.start.hot); }
    else if (h.kind === 'gear') { const g: any = pickBy(r, w.D.rows('gear').filter(g => !g.commission && g.level <= h.top_level)); Object.assign(l, { row: g.id, from: 'salvaged', start: nice(g.price * X.start.gear) }); }
    else { const c: any = weighBy(r, X.crates.sizes); Object.assign(l, { size: c.id, start: nice(c.worth * X.start.crate) }); }
    l.name = lotName(w, l); l.id = `${slot} ${l.key}`; A.lots.push(l);
  }
  if (r() < X.sting.chance) { const l = pickBy(r, A.lots.filter((l: any) => l.kind !== 'crate')) as any; if (l) { l.sting = true; l.text += ' ' + pickBy(r, X.sting.tells); } }
  return A;
}
const lotName = (w: World, l: any): string => l.kind === 'goods' ? `${N(l.q)} ${w.D.good(l.good).name.toLowerCase()}${l.hot ? ', stolen' : ''}` : l.kind === 'gear' ? w.D.row('gear', l.row).name : T(w).crates.sizes.find((c: any) => c.id === l.size).name;
const slotNow = (w: World) => Math.floor(w.now() / every(w));
/** The sale that is on now, brought up to this moment, or null. */
function live(w: World): Rec | null {
  const t = w.now(), rec = w.find('backroom', a => a.opens <= t); if (rec) return rec;
  const A = houseSale(w, slotNow(w)); if (t >= A.ends || A.opens < (w.U.back_until ?? 0)) return null; if (t >= A.sealed) reveal(w, A); return A;
}
const coming = (w: World): Rec => { const t = w.now(); return w.where('backroom', a => a.opens > t).sort((a, b) => a.opens - b.opens)[0] ?? houseSale(w, slotNow(w) + 1); };
/** Writes a sale down, because a player now has something in it. */
function keep(w: World, A: Rec): Rec { if (A.id) return A; delete (A as any).id; const rec = w.add('backroom', A); w.job('backroom', rec.open ? rec.ends : rec.sealed, { sale: rec.id }); return rec; }

// ---- the computer bidders
const worth = (w: World, l: any) => { const X = T(w).worth; return l.kind === 'goods' ? l.q * w.D.good(l.good).price * (l.hot ? X.hot : X.goods) : l.kind === 'gear' ? w.D.row('gear', l.row).price * X.gear : T(w).crates.sizes.find((c: any) => c.id === l.size).worth * X.crate; };
/** The most this bidder will give. It looks at the lot, never at what anybody else has bid. */
export function limit(w: World, slot: number, l: any, b: any): number { if (l.sting && b.nose) return 0; return Math.min(b.purse, Math.round(worth(w, l) * b.taste[l.kind === 'goods' && l.hot ? 'hot' : l.kind] * between(dice(w, `${slot} ${l.key} ${b.id}`), T(w).worth.noise))); }
export const nextBid = (w: World, l: any) => l.top ? l.top.amount + Math.max(T(w).step_least, Math.ceil(l.top.amount * T(w).step_share)) : l.start;
const purse = (A: Rec, b: any) => b.purse - A.lots.reduce((s: number, l: any) => s + (l.top?.who === b.id ? l.top.amount : 0), 0);
function giveBack(w: World, l: any, pid: string, n: number, why: string) { const p = w.get('player', pid); if (!p) return; earn(w, p, n, 'Back room bid returned'); alert(w, pid, `${why} on ${l.name}. Your ${cr(n)} is back.`, { screen: 'casino', q: SELF, key: `br ${l.id}` }); }
const note = (l: any, s: string) => { l.log.unshift(s); l.log.length = Math.min(l.log.length, 6); };
/** Computer bidders answer until none of them wants to go higher. */
function answer(w: World, A: Rec, l: any) {
  const all = T(w).bidders.map((b: any) => ({ b, max: limit(w, A.slot, l, b) })).sort((x: any, y: any) => y.max - x.max);
  for (let i = 0; i < 400; i++) {
    const n = nextBid(w, l), x = all.find((x: any) => x.b.id !== l.top?.who && x.max >= n && purse(A, x.b) >= n); if (!x) return;
    const was = l.top; l.top = { who: x.b.id, npc: true, name: x.b.name, amount: n }; if (was && !was.npc) giveBack(w, l, was.who, was.amount, `${x.b.name} went higher`); note(l, `${x.b.lines[i % x.b.lines.length]} ${cr(n)}.`);
  }
}
/** The sealed bids are opened: the best stands, the rest go back, and the talking starts. */
function reveal(w: World, A: Rec) {
  A.open = true; for (const l of A.lots) {
    const L = (Object.entries(l.bids) as [string, number][]).sort((a, b) => b[1] - a[1]), best = L[0]; l.bids = {};
    if (best) { l.top = { who: best[0], npc: false, name: w.get('player', best[0])?.name ?? 'Somebody', amount: best[1] }; note(l, `The best sealed bid is ${cr(best[1])}, from ${l.top.name}.`); }
    for (const [p, n] of L.slice(1)) giveBack(w, l, p, n, 'There was a better sealed bid'); answer(w, A, l);
  }
}
function finish(w: World, A: Rec, l: any) {
  l.done = true; const X = T(w), t = l.top, seller = l.seller && w.get('player', l.seller); A.sales.unshift({ t: l.ends, lot: l.name, who: t?.name ?? null, amount: t?.amount ?? 0 });
  if (!t) { if (seller) { hand(w, seller, l, l.cost ?? 0); alert(w, seller.id, `Nobody wanted ${l.name}. ${l.kind === 'goods' ? 'It is in your locker in the back room.' : 'It is back in your storage.'}`, { screen: 'casino', q: SELF }); } return; }
  if (seller) { const cut = Math.round(t.amount * X.house_cut); earn(w, seller, t.amount - cut, `Back room: sold ${l.name}`); alert(w, seller.id, `${t.name} bought ${l.name} for ${cr(t.amount)}. The house kept ${cr(cut)}.`, { kind: 'good', screen: 'casino', q: SELF }); }
  const me = !t.npc && w.get('player', t.who); if (!me) return;
  if (l.sting) return caught(w, me, l, t.amount); hand(w, me, l, l.kind === 'goods' ? t.amount / l.q : 0); alert(w, me.id, `You won ${l.name} for ${cr(t.amount)}. ${l.kind === 'gear' ? 'It is in your storage.' : 'It is in your locker in the back room.'}`, { kind: 'good', screen: 'casino', q: SELF, key: `br ${l.id}` });
}
function hand(w: World, me: Rec, l: any, cost: number) {
  if (l.kind === 'gear') { w.add('gear_item', { row: l.row, owner: me.id, ship: null, from: l.from, t: w.now() }); return; }
  store(w, me, l.kind === 'crate' ? { size: l.size } : { good: l.good, q: l.q, hot: !!l.hot, cost });
}
const store = (w: World, me: Rec, x: any) => { const b = book(me); b.n = (b.n ?? 0) + 1; b.locker = [...b.locker, { id: b.n, ...x }]; };
function caught(w: World, me: Rec, l: any, paid: number) {
  const S = T(w).sting; let what: string; if (w.chance(S.wanted_chance)) { me.wanted_until = Math.max(me.wanted_until ?? 0, w.now() + S.wanted_hours * HOUR); what = `You are wanted for ${S.wanted_hours} hours.`; } else { const n = Math.max(S.fine_least, Math.round(paid * S.fine_share)); owe(w, me, 'republic', n); what = `The fine is ${cr(n)}, added to what you owe the Republic.`; }
  alert(w, me.id, `The man who sold you ${l.name} was the Republic. They kept the goods and the money. ${what}`, { kind: 'danger', screen: 'casino', q: SELF, key: `br ${l.id}` }); news(w, w.pick(S.news as string[]).replace('{name}', me.name).replace('{lot}', l.name));
}
onJob('backroom', (w, j) => {
  const A = w.get('backroom', j.sale); if (!A) return; const t = w.now(); if (!A.open && t >= A.sealed) reveal(w, A); if (A.open) for (const l of A.lots) if (!l.done && l.ends <= t) finish(w, A, l);
  const left = A.lots.filter((l: any) => !l.done); if (left.length) { w.job('backroom', A.open ? Math.min(...left.map((l: any) => l.ends)) : A.sealed, { sale: A.id }); return; }
  w.U.back_sales = [...A.sales, ...(w.U.back_sales ?? [])].slice(0, 12); w.U.back_until = Math.max(A.ends, w.U.back_until ?? 0); w.drop('backroom', A.id);
});

// ---- what a player can do
order('br_bid', (w, me, a) => {
  enter(w, me); const X = T(w), found = live(w) ?? refuse('No sale is on. The next one is on the sign.'), t = w.now(); if (a.sale !== undefined && Number(a.sale) !== found.slot) refuse('That sale is over.'); const A = keep(w, found), l = A.lots.find((l: any) => l.key === a.lot) ?? refuse('That lot is not on the table.');
  if (l.done || l.ends <= t) refuse('The hammer is down on that one.'); if (l.seller === me.id) refuse('You cannot bid on your own lot. People have tried, in hats.'); const n = Math.round(Number(a.amount)); if (!Number.isSafeInteger(n)) refuse('Write a number.');
  if (!A.open) { const had = l.bids[me.id] ?? 0; if (n < l.start) refuse(`Bids start at ${cr(l.start)}.`); if (n <= had) refuse(`Your sealed bid is ${cr(had)}. It can only go up.`); spend(w, me, n - had, `Back room bid: ${l.name}`); l.bids[me.id] = n; return say(`Your bid of ${cr(n)} is in the envelope. The money is with the house until this is over.`); }
  if (l.top?.who === me.id) refuse('The best bid is already yours.'); const least = nextBid(w, l); if (n < least) refuse(`The next bid is ${cr(least)} or more.`); spend(w, me, n, `Back room bid: ${l.name}`); const was = l.top; l.top = { who: me.id, npc: false, name: me.name, amount: n }; note(l, `${me.name} bids ${cr(n)}.`); if (was && !was.npc) giveBack(w, l, was.who, was.amount, `${me.name} went higher`);
  answer(w, A, l); if (l.ends - t < X.extend_seconds * 1000) l.ends = Math.max(l.ends, Math.min(t + X.extend_seconds * 1000, A.ends + X.extend_max_minutes * MIN)); return say(l.top.who === me.id ? `${cr(n)}. The room goes quiet. It is yours for now.` : `${l.top.name} goes higher: ${cr(l.top.amount)}. Your money is back.`);
});
order('br_sell', (w, me, a) => {
  enter(w, me); const X = T(w), what = String(a.what ?? ''), start = Math.round(Number(a.start)); if (!(start >= 1 && start <= 1e9)) refuse('Name a lowest price of at least 1 cr.');
  const next = coming(w); if (next.lots.filter((l: any) => l.seller === me.id).length >= X.lots_per_player) refuse(`${X.lots_per_player} lots each. The table is only so big.`); if (next.lots.filter((l: any) => l.seller).length >= X.lots_max - X.house_lots_least) refuse('The next sale is full. Try the one after.');
  const l: any = { kind: 'goods', seller: me.id, start, bids: {}, top: null, log: [], ends: next.ends, done: false };
  if (what.startsWith('gear:')) { const g = w.need('gear_item', what.slice(5), 'item'); if (g.owner !== me.id) refuse('That is not yours.'); if (g.ship) refuse('Take it off the ship first.'); if (g.from === 'commissioned') refuse('That belongs to the Republic. Even we have limits, and that is the only one.'); Object.assign(l, { kind: 'gear', row: g.row, from: g.from }); w.drop('gear_item', g.id); }
  else {
    const [g, h] = what.split(':'), s = mine(w, me), q = Math.round(Number(a.qty)), hot = h === 'hot'; if (!s.docked) refuse('Dock first. Nobody carries crates across open space for you.'); mustBeFree(w, s); const flagged = s.stolen?.[g] ?? 0, have = hot ? flagged : (s.cargo[g] ?? 0) - flagged;
    if (!w.D.goods().includes(g)) refuse('Pick something to sell.'); if (!(q >= 1)) refuse('Sell at least one.'); if (q > have) refuse(`You have ${N(have)} of that.`); Object.assign(l, { good: g, q, hot, cost: s.cost[g] ?? 0 }); takeCargo(s, g, q); if (hot) { if (flagged - q > 0) s.stolen[g] = flagged - q; else delete s.stolen[g]; }
  }
  const A = keep(w, next); A.made = (A.made ?? 0) + 1; l.key = `p${A.made}`; l.id = `${A.slot} ${l.key}`; l.name = lotName(w, l); l.text = l.hot ? 'The seller would rather not say. That says it.' : 'Brought in by a guest, who swears it is theirs.'; const spare = A.lots.filter((x: any) => !x.seller && !x.sting && !Object.keys(x.bids).length); if (A.lots.length >= X.house_lots && A.lots.filter((x: any) => !x.seller).length > X.house_lots_least && spare.length) A.lots.splice(A.lots.indexOf(spare[spare.length - 1]), 1);
  A.lots.unshift(l); if (l.hot) align(w, me, -1); return say(`${l.name} goes on the table at the next sale.`);
});
const itemOf = (me: Rec, id: any) => book(me).locker.find((x: any) => x.id === Number(id)) ?? refuse('That is not in your locker.');
const clear = (me: Rec, x: any) => { me.br.locker = me.br.locker.filter((y: any) => y.id !== x.id); };
order('br_collect', (w, me, a) => {
  casino(w, me); const x = itemOf(me, a.id); if (!x.good) refuse('Open it first.'); const s = mine(w, me); if (!s.docked) refuse('Dock first, then send for it.'); mustBeFree(w, s); const q = Math.min(x.q, Math.floor(room(w, s))); if (q < 1) refuse('Your hold is full.');
  addCargo(s, x.good, q, x.cost * q, x.hot); x.q -= q; if (!x.q) clear(me, x); return say(`${N(q)} ${w.D.good(x.good).name.toLowerCase()} aboard.${x.q ? ` ${N(x.q)} still in the locker.` : ''}`);
});
const houseGives = (w: World, x: any) => Math.floor(x.q * w.D.good(x.good).price * T(w).house_buys_at);
order('br_dump', (w, me, a) => { casino(w, me); const x = itemOf(me, a.id); if (!x.good) refuse('Open it first.'); const n = houseGives(w, x); clear(me, x); earn(w, me, n, 'Back room: sold to the house'); return say(`The house gives you ${cr(n)} and does not count it twice.`); });
order('br_open', (w, me, a) => {
  casino(w, me); const x = itemOf(me, a.id); if (!x.size) refuse('That is not a crate.'); clear(me, x); const C = T(w).crates, c = C.sizes.find((c: any) => c.id === x.size), r = () => w.rand(), row = weighBy(r, C.table) as any; let n = '', what = '', about = '';
  if (row.kind === 'credits') { const v = Math.round(c.worth * between(r, row.share)); earn(w, me, v, 'Found in a crate'); n = cr(v); }
  if (row.kind === 'goods') { const g = w.pick(w.D.rows('goods')), q = Math.max(1, Math.round(c.worth * between(r, row.share) / g.price)); store(w, me, { good: g.id, q, hot: true, cost: 0 }); n = N(q); what = g.name.toLowerCase(); }
  if (row.kind === 'gear') { const L = w.D.rows('gear').filter(g => !g.commission && g.price <= c.worth * C.gear_top_share), g = w.pick(L); w.add('gear_item', { row: g.id, owner: me.id, ship: null, from: 'salvaged', t: w.now() }); what = g.name; }
  if (row.kind === 'curio') { const k = w.pick(T(w).curios as any[]), had = (me.curios ??= []).find((y: any) => y.id === k.id); if (had) had.n = (had.n ?? 1) + 1; else me.curios.push({ id: k.id, name: k.name, text: k.text, n: 1, t: w.now() }); what = k.name; about = k.text; }
  return say(row.text.replace('{n}', n).replace('{what}', what).replace('{about}', about));
});

// ---- the screen
function sales(w: World): any[] {
  const had = w.U.back_sales ?? []; let k = slotNow(w); if (w.now() < houseSale(w, k).ends) k--; const A = houseSale(w, k); if (A.opens < (w.U.back_until ?? w.U.created_at ?? 0) || w.find('backroom', a => a.slot === k)) return had;
  reveal(w, A); for (const l of A.lots) finish(w, A, l); return [...A.sales, ...had].slice(0, 12);
}
casinoRoom('backroom', 'Back room', 45, ({ w, me }): Panel[] => {
  const X = T(w), d = X.door, b = past(me), P: Panel[] = [], hour = Math.floor(w.now() / HOUR), man = X.doorman, ok = letIn(w, me), drink = act(`Buy ${man.name} a drink, ${cr(d.drink_price)}`, 'br_drink', {}, { off: me.credits < d.drink_price ? 'You cannot afford it' : undefined });
  if (!ok) P.push({ k: 'cards', title: 'A door with a man in front of it', items: [{ title: `${man.name}, the doorman`, text: man.refuse[hour % man.refuse.length], meta: [['Drinks bought for him', `${b.drinks} of ${d.drinks}`], ['Days seen at the tables', `${b.visits} of ${d.visits}`], ['Staked at the tables', `${cr(b.staked)} of ${cr(d.staked)}`], ['Bad reputation', `${me.alignment}, needs ${d.alignment}`]], actions: [drink] }] }, text('Any one of these will do. He is not a fussy man, only a large one.'));
  else {
    const A = live(w), next = coming(w), S = A ?? next, t = w.now();
    P.push({ k: 'stats', title: A ? (A.open ? 'Open bidding' : 'Sealed bids') : 'The table is being wiped', items: [...(A ? [[A.open ? 'Hammer falls' : 'Envelopes opened', until(A.open ? A.ends : A.sealed)]] : []), ['Next sale', until(next.opens)], ['House cut', `${Math.round(X.house_cut * 100)}%`], ['Your credits', cr(me.credits)]] });
    P.push({ k: 'cards', title: A ? 'On the table' : 'On the table next time', items: S.lots.map((l: any) => {
      const my = l.bids[me.id], top = l.top, over = l.done || l.ends <= t, least = A?.open ? nextBid(w, l) : Math.max(l.start, (my ?? 0) + 1);
      return { title: l.name, text: l.text, meta: [['Starts at', cr(l.start)], ...(A ? [A.open ? ['Best bid', top ? `${cr(top.amount)}, ${top.who === me.id ? 'yours' : top.name}` : 'None'] : ['Bids', my ? `Sealed. Yours is ${cr(my)}` : 'Sealed'], ['Time left', over ? 'Sold or gone' : until(A.open ? l.ends : A.sealed)]] : []), ...(l.log[0] ? [['Last heard', l.log[0]]] : [])],
        actions: A && !over ? [act(my ? 'Raise your bid' : 'Bid', 'br_bid', { lot: l.key, sale: A.slot }, { fields: [num('amount', A.open ? `Your bid, ${cr(least)} or more` : 'Your sealed bid', least, undefined, least)], off: l.seller === me.id ? 'Your own lot' : top?.who === me.id ? 'Yours for now' : me.credits < (A.open ? least : least - (my ?? 0)) ? 'You cannot afford it' : undefined })] : [] };
    }) });
    P.push({ k: 'cards', title: `${man.name}, the doorman`, items: [{ title: b.tip?.slot === S.slot ? 'What he told you' : 'He leans over', text: b.tip?.slot === S.slot ? b.tip.text : man.gossip[hour % man.gossip.length], meta: [], actions: [drink, act(`Ask about the lots, ${cr(d.bribe_price)}`, 'br_bribe', {}, { off: b.tip?.slot === S.slot ? 'He has said his piece' : me.credits < d.bribe_price ? 'You cannot afford it' : undefined })] }] });
    const s = shipOf(w, me), opts: [string, string][] = []; if (s?.docked) for (const g of w.D.goods()) { const hot = s.stolen?.[g] ?? 0, clean = (s.cargo[g] ?? 0) - hot; if (hot) opts.push([`${g}:hot`, `${w.D.good(g).name}, stolen (${N(hot)})`]); if (clean > 0) opts.push([g, `${w.D.good(g).name} (${N(clean)})`]); }
    for (const g of w.where('gear_item', g => g.owner === me.id && !g.ship && g.from !== 'commissioned')) opts.push([`gear:${g.id}`, w.D.row('gear', g.row).name]);
    if (opts.length) P.push({ k: 'form', title: 'Put something on the table', order: 'br_sell', fields: [{ id: 'what', label: 'What', type: 'select', options: opts }, num('qty', 'How many (gear goes one at a time)', 1), num('start', 'Lowest price for the lot', 100)], submit: 'Hand it over' }); else P.push(text('To sell here, come with cargo on a docked ship, or gear that is not fitted.'));
    const own = w.all('backroom').flatMap(a => a.lots.filter((l: any) => l.seller === me.id && !l.done).map((l: any) => [l.name, cr(l.start), l.top ? `${cr(l.top.amount)}, ${l.top.name}` : a.opens > t ? 'Not on yet' : a.open ? 'None' : 'Sealed', until(l.ends)])); if (own.length) P.push({ k: 'table', title: 'Your lots', head: ['Lot', 'Starts at', 'Best bid', 'Ends'], rows: own });
  }
  if (ok || b.locker.length) P.push({ k: 'table', title: 'Your locker', head: ['What', ''], rows: b.locker.map((x: any) => x.size ? [X.crates.sizes.find((c: any) => c.id === x.size).name, [act('Open it', 'br_open', { id: x.id })]] : [lotName(w, { kind: 'goods', ...x }), [act('Load it', 'br_collect', { id: x.id }, { off: shipOf(w, me)?.docked ? undefined : 'Needs a docked ship' }), act(`Sell to the house, ${cr(houseGives(w, x))}`, 'br_dump', { id: x.id })]]), empty: 'Empty. It smells of somebody else\'s lunch.' });
  if (me.curios?.length) P.push({ k: 'table', title: 'Your curiosities', head: ['', ''], rows: me.curios.map((c: any) => [`${c.name}${c.n > 1 ? ` (${c.n})` : ''}`, c.text]) });
  if (ok) P.push({ k: 'table', title: 'Recent sales', head: ['When', 'Lot', 'Went to', 'For'], rows: sales(w).map((x: any) => [when(x.t), x.lot, x.who ?? 'Nobody', x.who ? cr(x.amount) : '–']), empty: 'Nothing yet.' });
  return P;
});
export { live, coming, houseSale };
