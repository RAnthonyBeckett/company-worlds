// The one casino: doors, tables, stakes, the bar and its crew. The rules of each game are in games.ts; the tables are rows in data/casino.json.
import { World, refuse, clamp, on, onJob, DAY, MIN, type Rec } from './world.ts';
import { order, earn, spend, cr, shipOf, planetOf, stationOf, idle, alert, pointName, level } from './people.ts';
import { distances } from './map.ts';
import { has } from './station.ts';
import { shortOf } from './missions.ts';
import { orbitFly, orbitBack, orbitTimes, covers, crapsBet, dice, baccarat, bacPays, face, bjDeal, bjMay, bjPlay, bjPays, total, bac } from './games.ts';

const T = (w: World) => w.D.t.casino;
/** Null when this player can go in; otherwise why not. From min_level on, everybody can, from anywhere. Before that it takes a door. */
export function noDoor(w: World, me: Rec): string | null {
  if (level(w, me) >= T(w).min_level) return null; const p = planetOf(w, me), s = stationOf(w, me), sh = shipOf(w, me), good = (x: Rec | undefined) => !!x && (!!x.casino || (x.modules ? has(x, 'casino_link') : (x.tier ?? 0) >= T(w).min_tier));
  if (me.seat === 'planet') return good(p) ? null : `Opens at level ${T(w).min_level}`; if (me.seat === 'station') return good(s) ? null : `Opens at level ${T(w).min_level}`; return sh?.docked && good(w.get('station', sh.docked) ?? w.get('planet', sh.docked)) ? null : `Opens at level ${T(w).min_level}, or dock somewhere with a casino door`;
}
export const inside = (w: World, me: Rec) => { const no = noDoor(w, me); if (no) refuse(no + '.'); };
export const tableOf = (w: World, me: Rec): Rec | undefined => w.find('table', t => t.seats.includes(me.id));
const say = (t: Rec, text: string) => { t.log.unshift(text); t.log.length = Math.min(t.log.length, 14); };
const game = (w: World, t: Rec): Rec => w.D.row('casino', t.game);
const myBets = (t: Rec, id: string): any[] => (t.bets[id] ??= []);

order('sit', (w, me, a) => {
  inside(w, me); const g = w.D.row('casino', String(a.game)); up(w, me); const t = a.table ? w.need('table', a.table, 'table') : w.add('table', { game: g.id, seats: [], bets: {}, ready: [], log: [], alone: !!a.alone, job: null, last: null, hands: {}, made_at: w.now() });
  if (t.seats.length >= T(w).stake.seats) refuse('That table is full.'); if (t.alone && t.seats.length) refuse('They want to play alone.'); t.seats.push(me.id); if (!t.alone) say(t, `${me.name} sits down.`); return { msg: `You sit down at ${g.name.toLowerCase()}.`, open: 'casino', q: {} };
});
function up(w: World, me: Rec) {
  const t = tableOf(w, me); if (!t) return; const h = t.hands[me.id]; if (h && !h.over) while (!h.over) bjPlay(h, () => w.rand(), 'stand'); if (h) settleHand(w, t, me); for (const b of t.bets[me.id] ?? []) if (!b.state?.point) earn(w, me, b.stake, 'Casino stake taken back'); delete t.bets[me.id]; delete t.hands[me.id]; t.seats = t.seats.filter((x: string) => x !== me.id); t.ready = t.ready.filter((x: string) => x !== me.id);
  if (!t.seats.length) { if (t.job) w.drop('job', t.job); w.drop('table', t.id); } else { say(t, `${me.name} leaves the table.`); round(w, t); }
}
order('stand_up', (w, me) => { up(w, me); return { msg: 'You leave the table.', open: 'casino', q: {} }; });
const stakeOf = (w: World, me: Rec, n: any) => { const S = T(w).stake, v = Math.round(Number(n)), max = S.max_per_level * w.D.t.levels.rows.filter((r: any) => me.xp >= r.xp).length; if (!(v >= S.min)) refuse(`The least you can stake is ${cr(S.min)}.`); if (v > max) refuse(`The most you can stake at your level is ${cr(max)}.`); return v; };
order('bet', (w, me, a) => {
  inside(w, me); const t = tableOf(w, me) ?? refuse('Sit down first.'), g = game(w, t), b = g.bets.find((b: any) => b.id === a.bet) ?? refuse('This table does not take that bet.'); if (g.kind === 'blackjack') refuse('Press Deal instead.'); const n = b.choose ? Math.round(Number(a.number)) : undefined; if (b.choose && (g.kind === 'orbit' ? !g.pockets.some((x: any) => x.ring && x.id === n) : !(n! >= 0 && n! <= 36))) refuse(g.kind === 'orbit' ? 'Pick a place in the system.' : 'Pick a number from 0 to 36.'); const L = myBets(t, me.id); if (L.length >= 10) refuse('Ten bets is enough for one round.'); if (b.line && t.point) refuse('Line bets go down before the first roll. Wait for the next one.');
  const s = stakeOf(w, me, a.stake); spend(w, me, s, `Casino: ${g.name}`); L.push({ bet: b.id, stake: s, n, state: {} }); return `${cr(s)} on ${b.name.toLowerCase()}${b.choose ? ` ${g.kind === 'orbit' ? g.pockets.find((x: any) => x.id === n).name : n}` : ''}.`;
});
order('unbet', (w, me) => { const t = tableOf(w, me) ?? refuse('You are not at a table.'), L = myBets(t, me.id), back = L.filter(b => !b.state?.point); if (!back.length) refuse('There is nothing you can take back.'); for (const b of back) earn(w, me, b.stake, 'Casino stake taken back'); t.bets[me.id] = L.filter(b => b.state?.point); return 'Your chips are back in your pocket.'; });
/** Pressing the button. Alone it happens at once; with company, when everybody is ready or the time runs out. */
order('ready', (w, me) => { inside(w, me); const t = tableOf(w, me) ?? refuse('Sit down first.'); if (!myBets(t, me.id).length) refuse('Put something down first.'); if (!t.ready.includes(me.id)) t.ready.push(me.id); if (!round(w, t)) { if (!t.job) t.job = w.job('table_round', w.now() + T(w).stake.round_seconds * 1000, { table: t.id }).id; return 'Waiting for the others.'; } return ''; });
onJob('table_round', (w, j) => { const t = w.get('table', j.table); if (t && t.job === j.id) { t.job = null; play(w, t); } });
function round(w: World, t: Rec): boolean { const waiting = t.seats.filter((id: string) => (t.bets[id] ?? []).length && !t.ready.includes(id)); if (waiting.length || !t.ready.length) return false; if (t.job) { w.drop('job', t.job); t.job = null; } play(w, t); return true; }
function play(w: World, t: Rec) {
  const g = game(w, t), r = () => w.rand(); let ends: (bet: Rec, b: any) => number | null, what = ''; t.ready = [];
  if (g.kind === 'roulette') { const n = Math.floor(r() * 37); what = `${n}, ${n === 0 ? 'green' : g.red.includes(n) ? 'red' : 'black'}`; t.last = { text: `The ball lands on ${what}.` }; ends = (bet, b) => (covers(g, bet, b.n, n) ? 1 + bet.pays : 0); }
  else if (g.kind === 'orbit') { const path = orbitFly(g, r), end = path.at(-1)!, slings = path.length - 1; t.last = { n: (t.last?.n ?? 0) + 1, path: path.map(x => x.id), times: orbitTimes(g, slings), text: `${slings ? `The slingshot, ${slings > 1 ? `${slings} times over, ` : ''}then ` : ''}${end.kind === 'hole' ? `${slings ? 'the' : 'The'} black hole. The comet is not coming back.` : `${slings ? 'the' : 'The'} comet comes to rest at ${end.name}, ring ${end.ring}, a ${end.kind} lit by the ${end.star} star.`}${slings ? ` Winnings times ${orbitTimes(g, slings)}.` : ''}` }; ends = (bet, b) => orbitBack(g, bet, b.n, end, slings); }
  else if (g.kind === 'craps') { const [a, b2] = dice(r), was = t.point; ends = (bet, b) => crapsBet(bet, b.state ??= {}, a, b2); const s = a + b2; if (!was && [4, 5, 6, 8, 9, 10].includes(s)) t.point = s; else if (was && (s === was || s === 7)) t.point = 0; what = `${a} and ${b2}, ${s}`; t.last = { text: `The dice say ${what}.${t.point ? ` The point is ${t.point}.` : was ? ' That ends the round.' : ''}` }; }
  else { const c = baccarat(r, g.decks); what = `${c.winner} wins, ${bac(c.player)} to ${bac(c.banker)}`; t.last = { text: `${c.winner === 'tie' ? 'A tie' : `The ${c.winner} wins`}, ${bac(c.player)} against ${bac(c.banker)}.`, hands: [{ name: 'Player', cards: c.player.map(face), note: `${bac(c.player)}` }, { name: 'Banker', cards: c.banker.map(face), note: `${bac(c.banker)}` }] }; ends = bet => bacPays(bet, c.winner); }
  say(t, t.last.text); t.last.won = {}; for (const id of [...t.seats]) { const me = w.get('player', id), L = t.bets[id] ?? []; if (!me || !L.length) continue; let back = 0, stake = 0; const stay: any[] = []; for (const b of L) { const x = ends(g.bets.find((q: any) => q.id === b.bet), b); if (x === null) stay.push(b); else { back += Math.floor(b.stake * x + 1e-6); stake += b.stake; } } t.bets[id] = stay; if (stake) tally(w, t, me, stake, back); }
}
function tally(w: World, t: Rec, me: Rec, stake: number, back: number) { if (back) earn(w, me, back, `Casino: ${game(w, t).name}, winnings`); const n = back - stake; me.stats.casino = (me.stats.casino ?? 0) + n; ((t.last ??= {}).won ??= {})[me.id] = n; say(t, n > 0 ? `${me.name} wins ${cr(n)}.` : n < 0 ? `${me.name} loses ${cr(-n)}.` : `${me.name} breaks even.`); w.emit('gambled', { player: me, stake, won: n }); }
// Blackjack: each player has their own hand against the dealer.
order('deal', (w, me, a) => { inside(w, me); const t = tableOf(w, me) ?? refuse('Sit down first.'), g = game(w, t); if (g.kind !== 'blackjack') refuse('This is not a card table.'); const h = t.hands[me.id]; if (h && !h.over) refuse('Finish this hand first.'); const s = stakeOf(w, me, a.stake); spend(w, me, s, `Casino: ${g.name}`); t.hands[me.id] = bjDeal(() => w.rand(), g.decks, s); t.hands[me.id].stake = s; if (t.hands[me.id].over) settleHand(w, t, me); return ''; });
order('play_hand', (w, me, a) => { const t = tableOf(w, me) ?? refuse('Sit down first.'), g = game(w, t), h = t.hands[me.id]; if (!h || h.over) refuse('Deal a hand first.'); if (!bjMay(h, g.max_hands).includes(a.what)) refuse('You cannot do that now.'); if (a.what === 'double' || a.what === 'split') spend(w, me, h.hands[h.at].stake, `Casino: ${g.name}, ${a.what}`); bjPlay(h, () => w.rand(), a.what); if (h.over) settleHand(w, t, me); return ''; });
function settleHand(w: World, t: Rec, me: Rec) { const h = t.hands[me.id]; if (!h || h.paid) return; h.paid = true; const pays = bjPays(h, game(w, t).blackjack_pays); h.back = pays; tally(w, t, me, h.hands.reduce((a: number, x: any) => a + x.stake, 0), Math.floor(pays.reduce((a, b) => a + b, 0) + 1e-6)); }
export { face, total, bjMay };
// Nobody holds a seat for ever, and leaving the building ends the game.
on('hour', w => { for (const t of w.all('table')) for (const id of [...t.seats]) { const me = w.get('player', id); if (!me || idle(w, me) > T(w).stake.idle_minutes * MIN) { if (me) up(w, me); else t.seats = t.seats.filter((x: string) => x !== id); } } });
on('order', (w, { player: me, name }) => { if (['travel', 'dock', 'undock', 'leave'].includes(name)) up(w, me); });

// ---- the bar
/** Rumours are always true, and point at something that is really there. */
export function rumours(w: World, me: Rec): { text: string; n?: number }[] {
  const at = shipOf(w, me)?.point ?? planetOf(w, me)?.point ?? stationOf(w, me)?.point ?? w.U.earth, d = distances(w, at), near = (l: Rec[]) => l.filter(x => !w.get('point', x.point)!.hidden && d.has(x.point)).sort((a, b) => d.get(a.point)! - d.get(b.point)!), out: { text: string; n?: number }[] = [], n = (p: string) => w.get('point', p)!.n;
  for (const x of near(w.all('derelict')).slice(0, 2)) out.push({ text: `"There is a wreck near ${pointName(w, x.point)}. I would not trust it, but I would look."`, n: n(x.point) }); for (const p of near(w.where('planet', p => !!shortOf(w, p))).slice(0, 2)) out.push({ text: `"${p.name} is running out of ${shortOf(w, p)}. They will pay, and thank you."`, n: n(p.point) });
  for (const s of near(w.where('ship', s => s.side === 'wanted')).slice(0, 1)) out.push({ text: `"The ${s.name} was seen near ${pointName(w, s.point)}. There is a price on it."`, n: n(s.point) }); const k = w.where('contract', k => k.state === 'open' && k.poster !== me.id).sort((a, b) => b.reward - a.reward)[0]; if (k) out.push({ text: `"Somebody is paying ${cr(k.reward)} for a ${k.title.toLowerCase()} job. It is on the board."` }); return out;
}
order('hire', (w, me, a) => { inside(w, me); if (me.seat !== 'ship') refuse('Crew sign on with ships.'); const c = T(w).crew.find((c: any) => c.id === a.id) ?? refuse('Nobody by that name.'); if (me.crew && me.crew.until > w.now()) refuse('You already have a new hand. One at a time, or they argue.'); spend(w, me, c.price * w.D.t.levels.rows.filter((r: any) => me.xp >= r.xp).length, `Hired ${c.name}`); me.crew = { id: c.id, until: w.now() + c.days * DAY }; w.job('crew', me.crew.until, { player: me.id, name: c.name }); return `${c.name} is aboard for ${c.days} days.`; });
onJob('crew', (w, j) => { alert(w, j.player, `${j.name} has left the ship. No hard feelings.`, { screen: 'ship' }); });
export { clamp };
