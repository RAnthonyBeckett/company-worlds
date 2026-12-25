// Texas Hold'em as plain functions on a plain table: ranking hands, betting, side pots, and how a computer player makes up its mind.
// Nothing here touches a player's money or the universe. Cards are numbered as in games.ts.
import { Shoe, face, type Rand } from './games.ts';
export type Style = { loose: number; aggression: number; bluff: number; tilt: number };
/** One chair. stack: chips not in play. bet: put in this round. put: put in this hand. */
export type Seat = { id: string; name: string; npc: boolean; stack: number; in?: boolean; cards?: number[]; bet: number; put: number; folded?: boolean; acted?: boolean; gone?: boolean; bluffed?: boolean; mood?: number; missed?: number };
export type Hand = { n: number; board: number[]; high: number; step: number; at: number; turn: number; bb: number; share: number; cap: number; over: boolean; rake: number; won: Record<string, number>; net: Record<string, number>; shown: { id: string; name: string; cards: number[]; text: string }[]; used: number[] };
export type Table = { seats: (Seat | null)[]; button: number; hand: Hand | null; log: string[]; hands: number; [k: string]: any };

// ---- what a hand is worth. A bigger number wins; equal numbers split.
const run5 = (m: number) => { for (let h = 14; h >= 5; h--) if ((m >> (h - 4) & 31) === 31) return h; return 0; };
const top = (m: number, n: number, not = 0): number[] => { const o: number[] = []; for (let r = 14; r >= 2 && o.length < n; r--) if (m >> r & 1 && !(not >> r & 1)) o.push(r); return o; };
const code = (kind: number, l: number[]) => { let v = kind; for (let i = 0; i < 5; i++) v = v * 16 + (l[i] ?? 0); return v; };
const COUNT = new Uint8Array(15);
export function worth(cards: number[]): number {
  const count = COUNT.fill(0), suit = [0, 0, 0, 0], many = [0, 0, 0, 0]; let all = 0;
  for (const c of cards) { const r = c % 13 === 0 ? 14 : c % 13 + 1, s = Math.floor(c / 13) % 4, b = r === 14 ? 1 << 14 | 2 : 1 << r; count[r]++; all |= b; suit[s] |= b; many[s]++; }
  const s = many.findIndex(n => n >= 5); if (s >= 0) { const h = run5(suit[s]); if (h) return code(8, [h]); }
  let four = 0; const threes: number[] = [], pairs: number[] = []; for (let r = 14; r >= 2; r--) { if (count[r] === 4) four = r; else if (count[r] === 3) threes.push(r); else if (count[r] === 2) pairs.push(r); }
  if (four) return code(7, [four, ...top(all, 1, 1 << four)]);
  if (threes.length && (threes.length > 1 || pairs.length)) return code(6, [threes[0], Math.max(threes[1] ?? 0, pairs[0] ?? 0)]);
  if (s >= 0) return code(5, top(suit[s], 5)); const h = run5(all); if (h) return code(4, [h]);
  if (threes.length) return code(3, [threes[0], ...top(all, 2, 1 << threes[0])]);
  if (pairs.length > 1) return code(2, [pairs[0], pairs[1], ...top(all, 1, 1 << pairs[0] | 1 << pairs[1])]);
  if (pairs.length) return code(1, [pairs[0], ...top(all, 3, 1 << pairs[0])]); return code(0, top(all, 5));
}
const NAME = ['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace'], many = (r: number) => (r === 6 ? 'sixes' : NAME[r] + 's');
export function called(v: number): string {
  const kind = v >> 20, a = v >> 16 & 15, b = v >> 12 & 15;
  return [`${NAME[a]} high`, `a pair of ${many(a)}`, `two pairs, ${many(a)} and ${many(b)}`, `three ${many(a)}`, `a straight to the ${NAME[a]}`, `a flush, ${NAME[a]} high`, `a full house, ${many(a)} over ${many(b)}`, `four ${many(a)}`, a === 14 ? 'a royal flush' : `a straight flush to the ${NAME[a]}`][kind];
}

// ---- the betting
const say = (t: Table, s: string) => { t.log.unshift(s); t.log.length = Math.min(t.log.length, 40); };
const n = (x: number) => x.toLocaleString('en-US');
export const live = (t: Table) => t.seats.filter((s): s is Seat => !!s?.in && !s.folded);
const after = (t: Table, i: number, ok: (s: Seat) => any) => { for (let k = 1; k <= t.seats.length; k++) { const j = (i + k) % t.seats.length, s = t.seats[j]; if (s && ok(s)) return j; } return -1; };
const pay = (s: Seat, want: number) => { const x = Math.min(want, s.stack); s.stack -= x; s.bet += x; s.put += x; return x; };
const draw = (t: Table, r: Rand) => { const h = t.hand!, c = new Shoe(r, 1, h.used).draw(); h.used.push(c); return c; };
export const pot = (t: Table) => t.seats.reduce((a, s) => a + (s?.in ? s.put : 0), 0);
export function deal(t: Table, r: Rand, o: { sb: number; bb: number; share: number; cap: number }): boolean {
  for (const s of t.seats) if (s) Object.assign(s, { in: s.stack > 0 && !s.gone, bet: 0, put: 0, folded: false, acted: false, bluffed: false, cards: [] });
  const N = live(t).length; if (N < 2) { for (const s of t.seats) if (s) s.in = false; return false; }
  t.hand = { n: ++t.hands, board: [], high: o.bb, step: o.bb, at: 0, turn: 0, bb: o.bb, share: o.share, cap: o.cap, over: false, rake: 0, won: {}, net: {}, shown: [], used: [] };
  t.button = after(t, t.button, s => s.in); const sb = N === 2 ? t.button : after(t, t.button, s => s.in), bb = after(t, sb, s => s.in), S = t.seats as Seat[];
  say(t, `Hand ${t.hand.n}. ${S[t.button].name} has the button. ${S[sb].name} puts in ${n(pay(S[sb], o.sb))}, ${S[bb].name} ${n(pay(S[bb], o.bb))}.`);
  for (let k = 0; k < 2; k++) for (const s of live(t)) s.cards!.push(draw(t, r)); t.hand.at = bb; next(t, r); return true;
}
/** What this seat may do now. min and max are what a raise can be raised to; max is 0 when no raise is allowed. */
export function may(t: Table, i: number): { call: number; min: number; max: number } {
  const h = t.hand!, s = t.seats[i]!, call = Math.min(s.stack, Math.max(0, h.high - s.bet)), all = s.bet + s.stack, room = !s.acted && all > h.high && live(t).some(x => x !== s && x.stack > 0);
  return { call, min: room ? Math.min(all, h.high + h.step) : 0, max: room ? all : 0 };
}
/** One move by the seat whose turn it is. Returns why not, or null when it is done. */
export function move(t: Table, r: Rand, what: string, amount = 0): string | null {
  const h = t.hand; if (!h || h.over) return 'There is no hand to play.'; const s = t.seats[h.at]!, m = may(t, h.at);
  if (what === 'fold') { s.folded = true; say(t, `${s.name} folds.`); }
  else if (what === 'check') { if (m.call) return `You cannot check. It is ${n(m.call)} to call.`; say(t, `${s.name} checks.`); }
  else if (what === 'call') { if (!m.call) return 'There is nothing to call. You can check.'; const x = pay(s, m.call); say(t, s.stack ? `${s.name} calls ${n(x)}.` : `${s.name} calls ${n(x)} and is all in.`); }
  else if (what === 'raise') {
    const to = Math.round(Number(amount)); if (!m.max) return 'You cannot raise now.'; if (!(to >= m.min)) return `The least you can raise to is ${n(m.min)}.`; if (to > m.max) return `The most you can raise to is ${n(m.max)}.`;
    // An all-in smaller than a full raise has to be matched, but does not let those who already moved raise again.
    const up = to - h.high, first = h.high === 0; pay(s, to - s.bet); h.high = to; if (up >= h.step) { h.step = up; for (const x of live(t)) if (x !== s) x.acted = false; } say(t, s.stack ? `${s.name} ${first ? 'bets' : 'raises to'} ${n(to)}.` : `${s.name} goes all in, ${n(to)}.`);
  } else return 'You cannot do that.';
  s.acted = true; h.turn++; next(t, r); return null;
}
/** Somebody gets up in the middle of a hand. */
export function quit(t: Table, r: Rand, i: number): void { const h = t.hand, s = t.seats[i]; if (!h || h.over || !s?.in || s.folded) return; s.folded = true; say(t, `${s.name} folds.`); if (h.at === i || live(t).length === 1) { h.turn++; next(t, r); } }
function next(t: Table, r: Rand): void {
  const h = t.hand!;
  for (;;) {
    const L = live(t); if (L.length === 1) return finish(t); const can = L.filter(s => s.stack > 0), alone = can.length === 1 && can[0].bet >= Math.max(...L.filter(s => s !== can[0]).map(s => s.bet));
    const i = can.length && !alone ? after(t, h.at, s => s.in && !s.folded && s.stack > 0 && (!s.acted || s.bet < h.high)) : -1; if (i >= 0) { h.at = i; return; }
    for (const s of t.seats) if (s) { s.bet = 0; s.acted = false; } h.high = 0; h.step = h.bb; h.at = t.button; if (h.board.length === 5) return finish(t);
    const k = h.board.length ? 1 : 3; for (let j = 0; j < k; j++) h.board.push(draw(t, r)); say(t, `${k === 3 ? 'The flop' : h.board.length === 4 ? 'The turn' : 'The river'}: ${h.board.slice(-k).map(face).join(' ')}.`);
  }
}
/** The main pot and any side pots: how much, and who can win it. */
export function pots(S: { put: number; folded?: boolean }[]): { amount: number; who: number[] }[] {
  const steps = [...new Set(S.filter(s => !s.folded).map(s => s.put))].sort((a, b) => a - b), out: { amount: number; who: number[] }[] = []; let from = 0;
  for (const x of steps) { out.push({ amount: S.reduce((a, s) => a + Math.max(0, Math.min(s.put, x) - from), 0), who: S.flatMap((s, i) => (!s.folded && s.put >= x ? [i] : [])) }); from = x; }
  if (out.length) out.at(-1)!.amount += S.reduce((a, s) => a + Math.max(0, s.put - from), 0); return out.filter(p => p.amount > 0);
}
function finish(t: Table): void {
  const h = t.hand!, S: Seat[] = []; for (let k = 1; k <= t.seats.length; k++) { const s = t.seats[(t.button + k) % t.seats.length]; if (s?.in) S.push(s); }
  // A bet nobody matched goes back, and the house takes nothing from it.
  const [a, b] = [...S].sort((x, y) => y.put - x.put); if (a.put > b.put && !a.folded) { const x = a.put - b.put; a.put -= x; a.stack += x; }
  const L = live(t), v = S.map(s => (!s.folded && L.length > 1 ? worth([...s.cards!, ...h.board]) : 0)), P = pots(S); let left = h.board.length ? h.cap : 0;
  P.forEach((p, k) => {
    const cut = Math.min(left, Math.floor(p.amount * h.share)), best = Math.max(...p.who.map(i => v[i])), W = p.who.filter(i => v[i] === best); left -= cut; h.rake += cut; const each = Math.floor((p.amount - cut) / W.length); let odd = p.amount - cut - each * W.length;
    // Odd credits go to the first winners after the button.
    for (const i of W) { const x = each + (odd > 0 ? 1 : 0); odd--; S[i].stack += x; h.won[S[i].id] = (h.won[S[i].id] ?? 0) + x; }
    say(t, `${W.map(i => S[i].name).join(' and ')} ${W.length > 1 ? 'split' : 'wins'} ${k ? 'a side pot of ' : ''}${n(p.amount - cut)}${L.length > 1 ? ` with ${called(best)}` : ''}.`);
  });
  if (L.length > 1) h.shown = S.flatMap((s, i) => (s.folded ? [] : [{ id: s.id, name: s.name, cards: [...s.cards!], text: called(v[i]) }])); for (const s of S) h.net[s.id] = (h.won[s.id] ?? 0) - s.put; h.over = true;
}

// ---- the computer players. They are handed only what a person in that chair could see.
export type View = { cards: number[]; board: number[]; pot: number; call: number; min: number; max: number; stack: number; bet: number; bb: number; others: number; late: boolean; mood: number };
export function view(t: Table, i: number): View { const h = t.hand!, s = t.seats[i]!; return { cards: s.cards!, board: h.board, pot: pot(t), ...may(t, i), stack: s.stack, bet: s.bet, bb: h.bb, others: live(t).length - 1, late: i === t.button, mood: s.mood ?? 0 }; }
/** Chen's count for two cards: 20 for aces, below zero for rubbish. */
export function chen(c: number[]): number { const [a, b] = c.map(x => (x % 13 === 0 ? 14 : x % 13 + 1)).sort((x, y) => y - x), v = a === 14 ? 10 : a === 13 ? 8 : a === 12 ? 7 : a === 11 ? 6 : a / 2; if (a === b) return Math.max(5, v * 2); const g = a - b - 1; return v + (Math.floor(c[0] / 13) === Math.floor(c[1] / 13) ? 2 : 0) - [0, 1, 2, 4][Math.min(g, 3)] - (g > 3 ? 1 : 0) + (g <= 1 && a < 12 ? 1 : 0); }
/** How often these cards beat one unknown hand, by dealing the rest a few times. */
export function odds(cards: number[], board: number[], r: Rand, times = 40): number {
  const known = [...cards, ...board], deck: number[] = []; for (let c = 0; c < 52; c++) if (!known.includes(c)) deck.push(c); const need = 7 - board.length, a = [...cards, ...board], o = [0, 0, ...board]; let w = 0;
  for (let k = 0; k < times; k++) { for (let i = 0; i < need; i++) { const j = i + Math.floor(r() * (deck.length - i)), c = deck[j]; deck[j] = deck[i]; deck[i] = c; if (i < 2) o[i] = c; else a[board.length + i] = o[board.length + i] = c; } const x = worth(a), y = worth(o); w += x > y ? 1 : x === y ? 0.5 : 0; } return w / times;
}
export function decide(v: View, st: Style, r: Rand): { what: string; amount?: number; bluff?: boolean } {
  const hot = v.mood * st.tilt, loose = Math.min(1, st.loose + hot * 0.4), push = Math.min(1, st.aggression + hot * 0.3), bluff = Math.min(1, st.bluff + hot * 0.3), pass = { what: v.call ? 'fold' : 'check' };
  const raise = (to: number, b = false) => { if (!v.max) return v.call ? { what: 'call' } : pass; let x = Math.round(Math.max(v.min, Math.min(v.max, to))); if (x > v.max * 0.7) x = v.max; return { what: 'raise', amount: x, bluff: b }; };
  if (!v.board.length) {
    const c = chen(v.cards), price = v.call / v.bb, big = v.call / (v.stack + v.bet), need = 7.5 - loose * 6 - (v.late ? 1 : 0) + (price > 1 ? Math.log2(price) * 1.6 : 0) + (big > 0.3 ? 3 * big : 0), high = v.bet + v.call;
    if (c >= need + 3.5 && r() < 0.35 + push * 0.6 && price < 12) return raise(high <= v.bb ? v.bb * (2.5 + r() * 1.5) : high * (2.4 + r())); if (c >= need) return { what: v.call ? 'call' : 'check' };
    if (price <= 1 && r() < bluff * 0.15) return raise(v.bb * 3, true); return v.call && v.call / (v.pot + v.call) < 0.12 && c > 3 && big < 0.2 ? { what: 'call' } : pass;
  }
  const e = odds(v.cards, v.board, r) ** (1 + (v.others - 1) * 0.65), size = v.pot * (0.4 + r() * 0.5);
  if (!v.call) { if (e > 0.62 - push * 0.12 && r() < 0.35 + push * 0.6) return raise(size); if (r() < bluff * (v.others > 1 ? 0.15 : 0.4)) return raise(size, true); return pass; }
  const share = v.call / (v.pot + v.call), fear = Math.min(1, v.call / v.pot) * 0.2; if (e - fear > 0.72 - push * 0.1 && r() < 0.25 + push * 0.6) return raise(v.bet + v.call + v.pot * (0.6 + r() * 0.5));
  if (e - fear > share + 0.08 - loose * 0.14) return { what: 'call' }; if (v.call < v.stack * 0.2 && r() < bluff * 0.08) return raise(v.bet + v.call + v.pot * 0.8, true); return pass;
}
/** Plays the computer seat whose turn it is. */
export function npcMove(t: Table, r: Rand, st: Style): void { const i = t.hand!.at, s = t.seats[i]!, d = decide(view(t, i), st, r); if (d.what === 'raise') s.bluffed = !!d.bluff; if (move(t, r, d.what, d.amount)) move(t, r, may(t, i).call ? 'fold' : 'check'); }
