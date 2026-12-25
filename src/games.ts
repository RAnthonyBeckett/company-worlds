// The casino's rules as plain functions: dice, wheel and cards in, winnings out. Nothing here touches a player.
import type { Rec } from './world.ts';
export type Rand = () => number;
const pick = (r: Rand, n: number) => Math.floor(r() * n);

// ---- roulette
export function covers(game: Rec, bet: Rec, choice: number | undefined, n: number): boolean {
  if (bet.choose) return n === choice; if (n < 1) return false; const c = bet.numbers; if (Array.isArray(c)) return n >= c[0] && n <= c[1]; return c === 'red' ? game.red.includes(n) : c === 'black' ? !game.red.includes(n) : c === 'odd' ? n % 2 === 1 : n % 2 === 0;
}
// ---- orbit: roulette on a star system. The slingshot sends the comet round again, with winnings on that round multiplied.
export function orbitCovers(bet: Rec, choice: number | undefined, x: Rec): boolean { return bet.choose ? x.id === choice : bet.rings ? bet.rings.includes(x.ring) : bet.star ? x.star === bet.star : x.kind === bet.body; }
/** Where the comet went. All but the last landing are the slingshot. */
export function orbitFly(game: Rec, r: Rand): Rec[] { const path: Rec[] = []; do path.push(game.pockets[pick(r, game.pockets.length)]); while (path.at(-1)!.kind === 'sling'); return path; }
export const orbitTimes = (game: Rec, slings: number): number => Math.min(game.sling_most, game.sling_times ** slings);
/** The multiple of the stake that comes back after so many slingshots. The stake itself is never multiplied. */
export const orbitBack = (game: Rec, bet: Rec, choice: number | undefined, end: Rec, slings: number): number => (orbitCovers(bet, choice, end) ? 1 + bet.pays * orbitTimes(game, slings) : 0);
/** The house edge of a bet in percent, exactly: every pocket is counted, and the slingshot is followed until it stops growing. */
export function orbitEdge(game: Rec, bet: Rec): number { const all = game.pockets.length, sling = game.pockets.filter((x: Rec) => x.kind === 'sling').length, from = (n: number): number => { let here = 0; for (const x of game.pockets) if (x.kind !== 'sling') here += orbitBack(game, bet, 1, x, n); here /= all; return orbitTimes(game, n) >= game.sling_most ? here / (1 - sling / all) : here + sling / all * from(n + 1); }; return (1 - from(0)) * 100; }
// ---- craps: a bet either ends on this roll or stays. Returns the multiple of the stake that comes back, or null to stay.
export function crapsBet(bet: Rec, state: any, a: number, b: number): number | null {
  const t = a + b; if (bet.once) return bet.once[t] !== undefined ? 1 + bet.once[t] : 0;
  if (bet.until) { if (t === bet.until.lose) return 0; if (t !== bet.until.win) return null; return bet.until.hard && a !== b ? 0 : 1 + bet.pays; }
  const p = bet.line === 'pass'; if (!state.point) { if (t === 7 || t === 11) return p ? 2 : 0; if (t === 2 || t === 3) return p ? 0 : 2; if (t === 12) return p ? 0 : 1; state.point = t; return null; } if (t === state.point) return p ? 2 : 0; if (t === 7) return p ? 0 : 2; return null;
}
export const dice = (r: Rand): [number, number] => [pick(r, 6) + 1, pick(r, 6) + 1];

// ---- cards. A card is a number: rank is 1 (ace) to 13, suit 0 to 3.
export class Shoe { used = new Set<number>(); n: number; r: Rand; constructor(r: Rand, decks: number, used: number[] = []) { this.r = r; this.n = decks * 52; for (const u of used) this.used.add(u); } draw(): number { let c = pick(this.r, this.n); while (this.used.has(c)) c = pick(this.r, this.n); this.used.add(c); return c; } }
export const rank = (c: number) => c % 13 + 1;
export const face = (c: number) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'][c % 13] + '♠♥♦♣'[Math.floor(c / 13) % 4];
const ten = (c: number) => Math.min(10, rank(c));

// ---- baccarat
export const bac = (l: number[]) => l.reduce((a, c) => a + (ten(c) % 10), 0) % 10;
export const bankerDraws = (b: number, third: number | null) => (third === null ? b <= 5 : b <= 2 || (b === 3 && third !== 8) || (b === 4 && third >= 2 && third <= 7) || (b === 5 && third >= 4 && third <= 7) || (b === 6 && (third === 6 || third === 7)));
export function baccarat(r: Rand, decks: number) {
  const s = new Shoe(r, decks), p = [s.draw(), s.draw()], b = [s.draw(), s.draw()]; if (bac(p) < 8 && bac(b) < 8) { let t: number | null = null; if (bac(p) <= 5) { const c = s.draw(); p.push(c); t = ten(c) % 10; } if (bankerDraws(bac(b), t)) b.push(s.draw()); } const x = bac(p), y = bac(b); return { player: p, banker: b, winner: x > y ? 'player' : y > x ? 'banker' : 'tie' };
}
export const bacPays = (bet: Rec, winner: string) => (bet.side === winner ? 1 + bet.pays : winner === 'tie' ? 1 : 0);

// ---- blackjack: a hand in progress is plain data, so it survives a restart
export function total(l: number[]): { n: number; soft: boolean } { let n = 0, a = 0; for (const c of l) { n += ten(c); if (rank(c) === 1) a++; } return a && n + 10 <= 21 ? { n: n + 10, soft: true } : { n, soft: false }; }
const natural = (l: number[]) => l.length === 2 && total(l).n === 21;
export function bjDeal(r: Rand, decks: number, stake: number): any { const s = new Shoe(r, decks), h = [s.draw(), s.draw()], d = [s.draw(), s.draw()], g = { hands: [{ cards: h, stake, done: false }], dealer: d, at: 0, over: false, split: false, decks }; if (natural(h) || natural(d)) g.over = true; return g; }
export function bjMay(g: any, max: number): string[] { if (g.over) return []; const h = g.hands[g.at], two = h.cards.length === 2; return ['hit', 'stand', ...(two ? ['double'] : []), ...(two && ten(h.cards[0]) === ten(h.cards[1]) && g.hands.length < max ? ['split'] : [])]; }
const shoeOf = (g: any, r: Rand) => new Shoe(r, g.decks, [...g.dealer, ...g.hands.flatMap((h: any) => h.cards)]);
export function bjPlay(g: any, r: Rand, what: string): void {
  const h = g.hands[g.at], s = shoeOf(g, r); if (what === 'hit') { h.cards.push(s.draw()); if (total(h.cards).n >= 21) h.done = true; } if (what === 'stand') h.done = true; if (what === 'double') { h.stake *= 2; h.cards.push(s.draw()); h.done = true; }
  if (what === 'split') { g.split = true; const c = h.cards.pop(), aces = rank(c) === 1, n = { cards: [c, 0], stake: h.stake, done: aces }; h.cards.push(s.draw()); n.cards[1] = s.draw(); h.done = aces; g.hands.splice(g.at + 1, 0, n); for (const x of [h, n]) if (total(x.cards).n === 21) x.done = true; }
  while (g.at < g.hands.length && g.hands[g.at].done) g.at++; if (g.at >= g.hands.length) { g.at = g.hands.length - 1; g.over = true; if (g.hands.some((x: any) => total(x.cards).n <= 21)) { const d = shoeOf(g, r); for (;;) { const t = total(g.dealer); if (t.n > 17 || (t.n === 17 && !t.soft)) break; g.dealer.push(d.draw()); } } }
}
/** What comes back, in credits, for every hand. */
export function bjPays(g: any, bonus: number): number[] { const d = total(g.dealer).n, dn = natural(g.dealer); return g.hands.map((h: any) => { const t = total(h.cards).n, n = natural(h.cards) && !g.split; if (n) return dn ? h.stake : h.stake * (1 + bonus); if (dn || t > 21) return 0; return d > 21 || t > d ? h.stake * 2 : t === d ? h.stake : 0; }); }
/** Basic strategy for these rules. Used by the tests, and by the table's hint. */
export function basic(g: any, max: number): string {
  const h = g.hands[g.at].cards, may = bjMay(g, max), up = ten(g.dealer[0]) === 1 ? 11 : ten(g.dealer[0]), { n, soft } = total(h), dbl = (or: string) => (may.includes('double') ? 'double' : or);
  if (may.includes('split')) { const p = ten(h[0]); if (p === 1 || p === 8 || (p === 9 && ![7, 10, 11].includes(up)) || (p === 7 && up <= 7) || (p === 6 && up <= 6) || (p === 4 && (up === 5 || up === 6)) || ((p === 2 || p === 3) && up <= 7)) return 'split'; }
  if (soft) { if (n >= 20) return 'stand'; if (n === 19) return up === 6 ? dbl('stand') : 'stand'; if (n === 18) return up <= 6 ? dbl('stand') : up <= 8 ? 'stand' : 'hit'; if (n === 17) return up >= 3 && up <= 6 ? dbl('hit') : 'hit'; if (n >= 15) return up >= 4 && up <= 6 ? dbl('hit') : 'hit'; return up === 5 || up === 6 ? dbl('hit') : 'hit'; }
  if (n >= 17) return 'stand'; if (n >= 13) return up <= 6 ? 'stand' : 'hit'; if (n === 12) return up >= 4 && up <= 6 ? 'stand' : 'hit'; if (n === 11) return dbl('hit'); if (n === 10) return up <= 9 ? dbl('hit') : 'hit'; if (n === 9) return up >= 3 && up <= 6 ? dbl('hit') : 'hit'; return 'hit';
}
