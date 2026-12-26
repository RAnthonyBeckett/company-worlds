// Poker with the regulars. The cards and the betting are in holdem.ts; this file is the money, the chairs, the clock and the screen.
import { World, refuse, on, onJob, DAY, MIN, type Rec } from './world.ts';
import { order, orders, earn, spend, cr, idle, level } from './people.ts';
import { inside, noDoor } from './casino.ts';
import { face, type Rand } from './games.ts';
import { deal, move, may, quit, pot, worth, called, npcMove, type Seat, type Table } from './holdem.ts';
import { casinoRoom } from './screens_social.ts';
import { act, num, text, until, N, type Panel } from './screens.ts';

const T = (w: World) => w.D.t.poker, R = (w: World): Rand => () => w.rand();
const tb = (t: Rec) => t as unknown as Table & Rec;
const say = (t: Rec, s: string) => { t.log.unshift(s); t.log.length = Math.min(t.log.length, 40); };
const on_ = (t: Rec): boolean => !!t.hand && !t.hand.over;
/** The people in chairs, not counting the computer's and not counting anyone who has got up. */
const people = (t: Rec): Seat[] => t.seats.filter((s: Seat | null) => s && !s.npc && !s.gone);
const seatOf = (t: Rec, id: string): number => t.seats.findIndex((s: Seat | null) => s && s.id === id && !s.gone);
export const pokerOf = (w: World, me: Rec): Rec | undefined => w.find('poker', t => seatOf(t, me.id) >= 0);
const busy = (t: Rec, i: number) => on_(t) && !!t.seats[i].in && !t.seats[i].folded;

// ---- the regulars: a purse that fills up again, and a long memory
const row = (w: World, id: string): any => T(w).regulars.find((r: any) => r.id === id);
export function regular(w: World, id: string): Rec {
  const P = T(w), r = w.find('regular', x => x.row === id) ?? w.add('regular', { row: id, bank: P.bank, at: w.now(), beaten_by: {} });
  if (r.bank < P.bank) r.bank = Math.min(P.bank, r.bank + Math.floor((w.now() - r.at) / DAY * P.bank_per_day)); r.at = w.now(); return r;
}
const line = (w: World, t: Rec, id: string, kind: string, name = '') => { const r = row(w, id), l = r?.[kind]; if (l?.length) say(t, `${r.name}: "${w.pick(l as string[]).replace('{name}', name)}"`); };
function greet(w: World, t: Rec, id: string, me: Rec) { if (regular(w, id).beaten_by[me.id]) line(w, t, id, 'greet', me.name); }
function away(w: World, t: Rec, i: number) { const s = t.seats[i]; regular(w, s.id).bank += s.stack; t.seats[i] = null; }
/** Between hands: the regulars keep the table going, and make room when people need the chairs. */
function fill(w: World, t: Rec) {
  const P = T(w), L = w.D.row('poker', t.level), size = () => t.seats.filter(Boolean).length, npc = () => t.seats.flatMap((s: Seat | null, i: number) => (s?.npc ? [i] : []));
  for (const i of npc()) if (!row(w, t.seats[i].id)) { t.seats[i] = null; } else if (t.seats[i].stack > L.buy_max * 3) { say(t, `${t.seats[i].name} takes the chips and leaves.`); away(w, t, i); }
  if (!t.alone && size() === t.seats.length && npc().length) { const i = w.pick(npc() as number[]); say(t, `${t.seats[i].name} gives up a chair.`); away(w, t, i); }
  while (size() < P.fill) {
    const free = P.regulars.filter((r: any) => !t.seats.some((s: Seat | null) => s?.id === r.id) && regular(w, r.id).bank >= L.buy_min); if (!free.length) break;
    const idleOnes = free.filter((r: any) => !w.find('poker', x => x.seats.some((s: Seat | null) => s?.id === r.id))), r = w.pick((idleOnes.length ? idleOnes : free) as any[]), b = regular(w, r.id), n = Math.min(b.bank, Math.max(L.buy_min, L.big * w.int(50, 100)));
    b.bank -= n; t.seats[t.seats.indexOf(null)] = { id: r.id, name: r.name, npc: true, stack: n, bet: 0, put: 0, mood: 0 }; say(t, `${r.name} sits down with ${N(n)}.`); for (const s of people(t)) greet(w, t, r.id, w.get('player', s.id)!);
  }
}

// ---- one hand after another
function start(w: World, t: Rec): boolean { fill(w, t); const L = w.D.row('poker', t.level), k = T(w).rake; if (!deal(tb(t), R(w), { sb: L.small, bb: L.big, share: k.share, cap: k.blinds * L.big })) return false; go_on(w, t); return true; }
/** Computer players move at once. Then the hand is paid out if it is over, and the clock is set for whoever is next. */
function go_on(w: World, t: Rec) {
  while (on_(t) && t.seats[t.hand.at].npc) npcMove(tb(t), R(w), row(w, t.seats[t.hand.at].id) ?? T(w).regulars[0]);
  if (t.hand?.over && !t.hand.paid) settle(w, t);
  if (!people(t).length && !on_(t)) { if (t.job) w.drop('job', t.job); t.seats.forEach((s: Seat | null, i: number) => { if (s?.npc) away(w, t, i); }); w.drop('poker', t.id); return; }
  const many = people(t).length > 1, key = !many ? null : on_(t) ? `turn ${t.hand.n} ${t.hand.turn}` : people(t).some(s => s.stack > 0) ? `next ${t.hands}` : null; if (key === t.key) return;
  if (t.job) w.drop('job', t.job); t.key = key; t.job = key ? w.job(on_(t) ? 'poker_turn' : 'poker_next', w.now() + (on_(t) ? T(w).turn_seconds : T(w).next_seconds) * 1000, { table: t.id }).id : null;
}
function settle(w: World, t: Rec) {
  const h = t.hand; h.paid = true; t.raked = (t.raked ?? 0) + h.rake; const S: Seat[] = t.seats.filter((s: Seat | null) => s?.in), best = [...S].sort((a, b) => h.net[b.id] - h.net[a.id])[0], shown = (id: string) => h.shown.some((x: any) => x.id === id);
  for (const s of S) {
    const net = h.net[s.id];
    if (!s.npc) {
      const me = w.get('player', s.id); if (me) { if (s.gone && s.stack) { earn(w, me, s.stack, 'Casino: Poker, chips cashed in'); s.stack = 0; } if (s.put) { me.stats.casino = (me.stats.casino ?? 0) + net; w.emit('gambled', { player: me, stake: s.put, won: net }); } } continue;
    }
    s.mood = net < -20 * h.bb ? 1 : (s.mood ?? 0) * 0.8;
    if (!s.stack) { say(t, `${s.name} is out of chips.`); line(w, t, s.id, 'broke'); if (!best.npc && best.id !== s.id) { const b = regular(w, s.id); b.beaten_by[best.id] = (b.beaten_by[best.id] ?? 0) + 1; } }
    else if (net < 0 && s.bluffed && shown(s.id)) line(w, t, s.id, 'caught'); else if (net > 8 * h.bb && w.chance(0.5)) line(w, t, s.id, 'win'); else if (net < -8 * h.bb && w.chance(0.4)) line(w, t, s.id, 'loss');
  }
  t.seats = t.seats.map((s: Seat | null) => (s && (s.gone || (s.npc && !s.stack)) ? null : s));
}
/** Getting up: the chips in front of you are yours again at once. What is already in the pot stays there. */
export function leave(w: World, t: Rec, id: string) {
  const i = seatOf(t, id), me = w.get('player', id); if (i < 0) return; const s: Seat = t.seats[i], playing = busy(t, i), stake = playing && !s.stack;
  if (me && s.stack) earn(w, me, s.stack, 'Casino: Poker, chips cashed in'); s.stack = 0; say(t, `${s.name} leaves the table.`);
  // Somebody who is all in has nothing left to decide: the hand plays out, and any winnings are sent after them.
  if (on_(t) && s.in) { s.gone = true; if (!stake) quit(tb(t), R(w), i); } else t.seats[i] = null; go_on(w, t);
}
onJob('poker_turn', (w, j) => { const t = w.get('poker', j.table); if (!t || t.job !== j.id) return; t.job = null; t.key = null; if (!on_(t)) return go_on(w, t); const i = t.hand.at, s: Seat = t.seats[i]; s.missed = (s.missed ?? 0) + 1; say(t, `${s.name} took too long.`); move(tb(t), R(w), may(tb(t), i).call ? 'fold' : 'check'); if (s.missed >= T(w).misses && !s.gone) { go_on(w, t); if (w.get('poker', t.id)) leave(w, t, s.id); } else go_on(w, t); });
onJob('poker_next', (w, j) => { const t = w.get('poker', j.table); if (!t || t.job !== j.id) return; t.job = null; if (!on_(t) && people(t).some(s => s.stack > 0) && !start(w, t)) { t.key = `next ${t.hands}`; say(t, 'Nobody to play against just now.'); } });
on('hour', w => { for (const t of w.all('poker')) for (const { id } of people(t)) { const me = w.get('player', id); if (!me || me.removed || noDoor(w, me) || idle(w, me) > w.D.t.casino.stake.idle_minutes * MIN) leave(w, t, id); } });
on('order', (w, { player: me, name }) => { if (['travel', 'dock', 'undock', 'leave'].includes(name)) { const t = pokerOf(w, me); if (t) leave(w, t, me.id); } });

// ---- the buttons
const buy = (w: World, me: Rec, t: Rec, have: number, amount: any) => { const L = w.D.row('poker', t.level), n = Math.round(Number(amount)); if (!(n > 0) || have + n < L.buy_min) refuse(`You need at least ${cr(L.buy_min)} in chips at this table.`); if (have + n > L.buy_max) refuse(`The most you can bring to this table is ${cr(L.buy_max)}.`); spend(w, me, n, 'Casino: Poker, chips'); return n; };
order('poker_sit', (w, me, a) => {
  inside(w, me); if (pokerOf(w, me)) refuse('You already have a chair. Leave that one first.'); const at = a.table ? w.need('poker', a.table, 'table') : undefined, L = w.D.t.poker.byId.get(at?.level ?? String(a.level)) ?? refuse('There is no such table.'); if (level(w, me) < L.level) refuse(`That table opens at level ${L.level}.`); if (at?.alone) refuse('They want to play alone.');
  const room = (t: Rec) => t.seats.includes(null), t = at ?? (a.alone ? undefined : w.find('poker', x => x.level === L.id && !x.alone && room(x))) ?? w.add('poker', { level: L.id, alone: !!a.alone, seats: new Array(T(w).seats).fill(null), button: 0, hand: null, hands: 0, log: [], job: null, key: null, raked: 0 });
  if (!room(t)) refuse('No free chair just now. Try again after this hand.'); const n = buy(w, me, t, 0, a.amount); orders.get('stand_up')!(w, me, {});
  t.seats[t.seats.indexOf(null)] = { id: me.id, name: me.name, npc: false, stack: n, bet: 0, put: 0 }; say(t, `${me.name} sits down with ${N(n)}.`); for (const s of t.seats) if (s?.npc) greet(w, t, s.id, me); if (!on_(t)) fill(w, t); if (!t.job) t.key = null; go_on(w, t); return { msg: `You sit down with ${cr(n)}.`, open: 'casino', q: { tab: 'poker' } };
});
const mine = (w: World, me: Rec): [Rec, number] => { const t = pokerOf(w, me) ?? refuse('Sit down first.'); return [t, seatOf(t, me.id)]; };
order('poker_buy', (w, me, a) => { inside(w, me); const [t, i] = mine(w, me); if (busy(t, i)) refuse('Finish this hand first.'); const n = buy(w, me, t, t.seats[i].stack, a.amount); t.seats[i].stack += n; if (!t.job) t.key = null; say(t, `${me.name} buys ${N(n)} more.`); go_on(w, t); return `You have ${cr(t.seats[i].stack)} in chips.`; });
order('poker_deal', (w, me) => { inside(w, me); const [t, i] = mine(w, me); if (on_(t)) refuse('This hand is not over yet.'); if (!t.seats[i].stack) refuse('You are out of chips. Buy some more first.'); if (t.job) refuse('The next hand starts by itself in a few seconds.'); t.key = null; if (!start(w, t)) refuse('Nobody to play against. The regulars are out of money. They will be back.'); return ''; });
order('poker_play', (w, me, a) => { const [t, i] = mine(w, me); if (!on_(t)) refuse('There is no hand to play.'); if (t.hand.at !== i) refuse('It is not your turn.'); if (a.hand !== undefined && a.hand !== t.hand.n) refuse('That hand is over.'); const all = a.what === 'all_in', m = may(tb(t), i), no = all && !m.max ? move(tb(t), R(w), 'call') : move(tb(t), R(w), all ? 'raise' : String(a.what), all ? m.max : a.amount); if (no) refuse(no); t.seats[i].missed = 0; go_on(w, t); return ''; });
order('poker_leave', (w, me) => { const [t] = mine(w, me); leave(w, t, me.id); return { msg: 'You leave the table with your chips.', open: 'casino', q: { tab: 'poker' } }; });

// ---- the screen
const RANKS = [['Royal flush', 'Ten to ace, all one suit'], ['Straight flush', 'Five in a row, all one suit'], ['Four of a kind', 'Four the same'], ['Full house', 'Three the same and two the same'], ['Flush', 'Five of one suit'], ['Straight', 'Five in a row. The ace can be high or low'], ['Three of a kind', 'Three the same'], ['Two pairs', 'Two the same, twice'], ['A pair', 'Two the same'], ['High card', 'None of the above. It happens a lot']];
const help = (): Panel => ({ k: 'table', title: 'What beats what, best first', head: ['', ''], rows: RANKS, note: 'You get two cards of your own and share five on the table. Your best five of those seven count. Suits never break a tie.' });
casinoRoom('poker', 'Poker', 20, ({ w, me, q }): Panel[] => {
  const P = T(w), t = pokerOf(w, me), who = (x: Rec) => x.seats.filter((s: Seat | null) => s && !s.gone).map((s: Seat) => s.name).join(', ');
  if (!t) {
    const rows = w.D.rows('poker'), open = w.where('poker', x => !x.alone), sit = (r: any, label: string, args: any, kind?: string) => act(label, 'poker_sit', { level: r.id, ...args }, { kind, off: level(w, me) < r.level ? `Opens at level ${r.level}` : me.credits < r.buy_min ? 'Not enough money' : undefined, fields: [num('amount', 'Chips to buy', Math.max(r.buy_min, Math.min(r.big * 100, r.buy_max, Math.floor(me.credits))), r.buy_max, r.buy_min)] });
    return [{ k: 'cards', title: 'Poker', items: rows.map(r => ({ title: r.name, text: r.text, meta: [['Blinds', `${r.small} and ${r.big}`], ['Sit down with', `${N(r.buy_min)} to ${N(r.buy_max)} cr`], ['Playing', open.filter(x => x.level === r.id).map(who).join(' | ') || 'Nobody. The regulars come over when you sit down.']], actions: [sit(r, 'Sit down', {}, 'primary'), sit(r, 'Sit down alone', { alone: true })] })) },
      { k: 'cards', title: 'The regulars', items: P.regulars.map((r: any) => ({ title: r.name, text: r.text, meta: (w.find('regular', x => x.row === r.id)?.beaten_by[me.id] ?? 0) > 0 ? ['Remembers you.'] : [] })) }, help(), text(`The house keeps ${P.rake.share * 100}% of a pot that got as far as the flop, and never more than ${P.rake.blinds} big blinds. The regulars cannot see your cards. You get your chips back as credits when you leave.`)];
  }
  const i = seatOf(t, me.id), s: Seat = t.seats[i], h = t.hand, L = w.D.row('poker', t.level), playing = on_(t), turn = playing && h.at === i, O: Panel[] = [{ k: 'tabs', on: q.help ? 'help' : 'table', tabs: [{ id: 'table', label: 'The table', q: { tab: 'poker' } }, { id: 'help', label: 'What beats what', q: { tab: 'poker', help: 1 } }] }], m = turn ? may(tb(t), i) : null, sum = pot(tb(t));
  if (q.help) O.push(help());
  // Only this player's own cards go in, and after a showdown the hands that were turned over.
  if (h) {
    const own = s.in && s.cards?.length ? s.cards : null, net = h.net[me.id];
    O.push({ k: 'hand', title: h.over ? (own && net !== undefined ? (net > 0 ? `You win ${cr(net)}` : net < 0 ? `You lose ${cr(-net)}` : 'You break even') : 'The hand is over') : turn ? 'Your move' : `Waiting for ${t.seats[h.at].name}`, hands: [{ name: 'On the table', cards: [...h.board.map(face), ...new Array(h.over ? 0 : 5 - h.board.length).fill('?')], note: h.over ? '' : `The pot is ${N(sum)}` }, ...(own ? [{ name: s.folded ? 'You, folded' : 'You', cards: own.map(face), note: h.board.length && !s.folded ? called(worth([...own, ...h.board])) : '' }] : []), ...(h.over ? h.shown.filter((x: any) => x.id !== me.id).map((x: any) => ({ name: x.name, cards: x.cards.map(face), note: x.text })) : [])],
      actions: m ? [act('Fold', 'poker_play', { what: 'fold', hand: h.n }, m.call ? {} : { confirm: 'You can check for nothing. Fold anyway?' }), m.call ? act(`Call ${N(m.call)}`, 'poker_play', { what: 'call', hand: h.n }, { kind: 'primary' }) : act('Check', 'poker_play', { what: 'check', hand: h.n }, { kind: 'primary' }), ...(m.max ? [act(`All in, ${N(s.stack)}`, 'poker_play', { what: 'all_in', hand: h.n }, { confirm: `Put in all ${N(s.stack)} of your chips?` })] : [])] : [] });
  }
  if (m?.max) O.push({ k: 'form', title: h.high ? 'Raise' : 'Bet', order: 'poker_play', args: { what: 'raise', hand: h.n }, fields: [num('amount', h.high ? 'Raise to' : 'Bet', Math.min(m.max, Math.max(m.min, h.high ? h.high * 3 : Math.round(sum / 2))), m.max, m.min)], submit: h.high ? 'Raise' : 'Bet' });
  if (!playing) O.push({ k: 'text', title: h ? 'Next hand' : 'Ready when you are', lines: [s.stack ? (!t.job ? 'No hurry.' : 'The next hand starts by itself in a few seconds.') : 'You are out of chips.'], actions: s.stack && !t.job ? [act('Deal', 'poker_deal', {}, { kind: 'primary' })] : [] }); else if (!s.in) O.push(text('You are in from the next hand.'));
  O.push({ k: 'table', title: `${L.name}, blinds ${L.small} and ${L.big}`, head: ['Who', 'Chips', 'In this round', ''], rows: t.seats.flatMap((x: Seat | null, j: number) => (x && !(x.gone && !x.in) ? [[x.id === me.id && !x.gone ? `${x.name} (you)` : x.name, x.stack, playing && x.in ? x.bet : 0, [j === t.button && h ? 'button' : '', x.gone ? 'left' : playing && !x.in ? 'next hand' : playing && x.folded ? 'folded' : playing && !x.stack ? 'all in' : playing && h.at === j ? 'to move' : ''].filter(Boolean).join(', ')]] : [])),
    actions: [act('Leave the table', 'poker_leave', {}, { confirm: busy(t, i) && s.put ? (s.stack ? 'You fold, and what you put in the pot stays there. The rest of your chips go with you.' : 'You are all in. The hand plays out without you, and anything you win is sent to you.') : undefined })] });
  const job = playing && t.job ? w.get('job', t.job) : undefined; if (job) O.push({ k: 'stats', title: 'Clock', items: [[turn ? 'Your turn ends' : 'Their turn ends', until(job.ends_at!)]] });
  if (!busy(t, i) && s.stack < L.buy_max && me.credits > 0) { const low = Math.max(1, L.buy_min - s.stack), most = L.buy_max - s.stack; O.push({ k: 'form', title: 'Buy more chips', order: 'poker_buy', fields: [num('amount', 'Chips', Math.max(low, Math.min(most, L.big * 100, Math.floor(me.credits))), most, low)], submit: 'Buy' }); }
  O.push({ k: 'table', title: 'What happened, newest first', head: [''], rows: t.log.map((x: string) => [x]), empty: 'Nothing yet.' }); return O;
});
