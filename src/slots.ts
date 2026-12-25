// The slot machines and their one shared jackpot. Machines, symbols and finds are rows in data/slots.json. The picture is drawn in web/slots.ts; everything is decided here.
import { World, refuse, type Rec } from './world.ts';
import { order, earn, spend, cr, level, news } from './people.ts';
import { noDoor } from './casino.ts';
import { casinoRoom } from './screens_social.ts';
import { go, type Panel } from './screens.ts';
import type { Rand } from './games.ts';

const T = (w: World) => w.D.t.slots;
type Pay = { line: string[]; pays: number; find?: string };
/** One symbol from a weighted reel. */
function stop(reel: Record<string, number>, r: Rand): string { const e = Object.entries(reel); let x = r() * e.reduce((a, [, n]) => a + n, 0); for (const [id, n] of e) { x -= n; if (x < 0) return id; } return e.at(-1)![0]; }
export const spinReels = (m: Rec, r: Rand): string[] => m.reels.map((q: any) => stop(q, r));
/** Lines are read from the left, and only the best one pays. */
export function payFor(m: Rec, got: string[]): Pay | null { let best: Pay | null = null; for (const p of m.pays as Pay[]) if ((!best || p.pays > best.pays) && p.line.every((s, i) => got[i] === s)) best = p; return best; }
/** Every way the reels can stop, counted. back is what comes back for each credit staked, without the jackpot; sd is how far one spin strays from it. */
const sums = new WeakMap<object, { back: number; hit: number; sd: number; odds: Map<Pay, number> }>();
export function odds(m: Rec) {
  const had = sums.get(m); if (had) return had; let back = 0, hit = 0, sq = 0; const by = new Map<Pay, number>(), reels = m.reels.map((q: any) => { const all = Object.values<number>(q).reduce((a, b) => a + b, 0); return Object.entries<number>(q).map(([id, n]) => [id, n / all] as const); });
  const walk = (i: number, got: string[], p: number) => { if (i === reels.length) { const x = payFor(m, got); if (x) { back += p * x.pays; hit += p; sq += p * x.pays * x.pays; by.set(x, (by.get(x) ?? 0) + p); } return; } for (const [id, q] of reels[i]) { got[i] = id; walk(i + 1, got, p * q); } };
  walk(0, [], 1); const out = { back, hit, sd: Math.sqrt(sq - back * back), odds: by }; sums.set(m, out); return out;
}
/** The chance that a spin wins the jackpot. It grows with the stake, so each credit buys the same chance. */
export const jackpotChance = (w: World, stake: number) => stake / T(w).jackpot.one_in_credits;
export const pot = (w: World): number => w.U.jackpot?.pot ?? T(w).jackpot.seed;
/** The house edge in percent, the jackpot at its present size included. */
export const edgeNow = (w: World, m: Rec, stake: number) => { const q = jackpotChance(w, stake); return (1 - (1 - q) * odds(m).back - q * pot(w) / stake) * 100; };
export const shareOf = (w: World, stake: number) => Math.round(stake * T(w).jackpot.share);
const most = (w: World, me: Rec) => w.D.t.casino.stake.max_per_level * level(w, me);

order('spin', (w, me, a) => {
  const no = noDoor(w, me); if (no) refuse(no + '.'); const m = T(w).byId.get(String(a.machine)) ?? refuse('There is no such machine.'), stake = Number(a.stake); if (!T(w).stakes.includes(stake)) refuse('The machine does not take that.'); if (stake > most(w, me)) refuse(`The most you can stake at your level is ${cr(most(w, me))}.`);
  spend(w, me, stake, `Slots: ${m.name}`); const J = (w.U.jackpot ??= { pot: T(w).jackpot.seed, won: 0 }); J.pot += shareOf(w, stake);
  const top = w.rand() < jackpotChance(w, stake), got = top ? m.reels.map(() => T(w).jackpot.symbol) : spinReels(m, () => w.rand()), p = top ? null : payFor(m, got); let back = p ? Math.floor(stake * p.pays + 1e-6) : 0, find: string | null = null;
  if (top) { back = J.pot; J.pot = T(w).jackpot.seed; J.won++; J.last = { name: me.name, n: back, t: w.now() }; news(w, `${me.name} hit the casino jackpot on ${m.name} and walked out with ${cr(back)}. The machine is said to be resting.`); }
  if (p?.find && !(me.slot_finds ??= []).includes(p.find)) { me.slot_finds.push(p.find); find = p.find; }
  if (back) earn(w, me, back, top ? 'Slots: the jackpot' : `Slots: ${m.name}, winnings`); const n = back - stake; me.stats.casino = (me.stats.casino ?? 0) + n; me.slot = { n: (me.slot?.n ?? 0) + 1, machine: m.id, stake, got, back, top, line: p ? p.line.length : top ? got.length : 0, find: p?.find ?? null, fresh: !!find }; w.emit('gambled', { player: me, stake, won: n }); return '';
});

/** One chance in so many, in plain figures. */
const oneIn = (p: number) => (p > 0 ? `1 in ${Math.max(1, Math.round(1 / p)).toLocaleString('en-US')}` : 'never');
casinoRoom('slots', 'Slots', 30, ({ w, me, q }) => {
  const S = T(w), sym = Object.fromEntries(S.symbols.map((s: any) => [s.id, s.name])), have: string[] = me.slot_finds ?? [], finds: any[] = S.finds, last = w.U.jackpot?.last, P: Panel[] = [], m = S.byId.get(String(q.m));
  const potPanel = { k: 'jackpot', pot: pot(w), last: last ? `Last won by ${last.name}: ${cr(last.n)}.` : 'Nobody has won it yet.', note: `Every machine in the universe feeds it: ${S.jackpot.share * 100}% of each spin.` };
  const seen: Panel = { k: 'finds', title: `Things you have seen in the machines, ${have.length} of ${finds.length}`, items: finds.map(f => (have.includes(f.id) ? { name: f.name, text: f.text, line: S.rows.flatMap((r: any) => r.pays).find((p: any) => p.find === f.id).line } : null)) };
  if (!m) return [potPanel, { k: 'machines', items: S.rows.map((r: any) => ({ name: r.name, text: r.text, show: r.show, meta: `${r.reels.length} reels. House edge ${r.edge.toFixed(2)}% before the jackpot. Pays something ${oneIn(odds(r).hit)}.`, actions: [go('Sit down', 'casino', { tab: 'slots', m: r.id })] })) }, seen];
  const l = me.slot?.machine === m.id ? me.slot : null, max = most(w, me), can = (s: number) => s <= max && s <= me.credits, want = Number(q.stake), stake = S.stakes.includes(want) && want <= max ? want : l && l.stake <= max ? l.stake : S.stakes[0], O = odds(m), used = [...new Set<string>(m.reels.flatMap((r: any) => Object.keys(r)))], f = l?.find ? finds.find(x => x.id === l.find) : null;
  P.push(potPanel, { k: 'slots', title: m.name, machine: m.id, symbols: sym, strip: m.reels, n: me.slot?.n ?? 0, got: l?.got ?? m.show, line: l?.line ?? 0, top: !!l?.top, stake, again: !!l && l.stake === stake, stakes: S.stakes.filter((s: number) => s <= max).map((s: number) => ({ s, off: !can(s) })), off: can(stake) ? null : 'Not enough money',
    won: !l ? 0 : l.top ? 2 : l.back > l.stake ? 1 : 0, said: !l ? 'The machine hums. It has all day.' : l.top ? `The jackpot. ${cr(l.back)}, and the whole room is pretending not to look.` : l.back > l.stake ? `You win ${cr(l.back)}.` : l.back ? `You get ${cr(l.back)} back.` : 'Nothing. The machine thanks you.', find: f ? { name: f.name, text: f.text, fresh: l.fresh } : null,
    edge: `At ${cr(stake)}: house edge ${m.edge.toFixed(2)}% before the jackpot, ${edgeNow(w, m, stake).toFixed(2)}% with the jackpot at its present size. The jackpot comes up in ${oneIn(jackpotChance(w, stake))} spins. Double the stake, double the chance.` });
  P.push({ k: 'paytable', title: 'What it pays', rows: [{ line: m.reels.map(() => S.jackpot.symbol), pays: 'The jackpot', odds: oneIn(jackpotChance(w, stake)) }, ...m.pays.filter((p: any) => !p.find || have.includes(p.find)).map((p: any) => ({ line: p.line, pays: p.pays === 1 ? 'Your stake back' : `${p.pays} times`, odds: oneIn(O.odds.get(p) ?? 0) }))], note: `Read from the left. Only the best line pays.${m.pays.some((p: any) => p.find && !have.includes(p.find)) ? ' A few odd lines are not listed. They are counted in the house edge.' : ''}`, jokes: [S.jackpot.symbol, ...used].map(id => ({ id, name: sym[id], text: S.symbols.find((s: any) => s.id === id).text })) }, seen, { k: 'text', lines: [], actions: [go('Other machines', 'casino', { tab: 'slots' })] });
  return P;
});
