// Prices and stock. Ports drift back toward their normal stock, worked out only when someone looks.
import { World, DAY, clamp, refuse, type Rec } from './world.ts';

export const isPort = (s: Rec) => !!s.npc && !!s.sells;
export function capOf(w: World, s: Rec, g: string): number {
  if (isPort(s)) return Math.round(s.cap * (w.D.good(g).kind === 'ore' ? 1.4 : g === 'circuitry' || g === 'medicine' ? 0.4 : 1));
  return w.D.rules.market.holding_capacity * (s.tier ?? s.level ?? 1);
}
export const priceTargets = (w: World, s: Rec, g: string) => capOf(w, s, g) * (s.sells.includes(g) ? w.D.rules.market.sell_side_target : w.D.rules.market.buy_side_target);

export function refreshStock(w: World, s: Rec) {
  if (!isPort(s)) return;
  const days = (w.now() - s.stock_at) / DAY; if (days <= 0) return;
  for (const g of Object.keys(s.stock)) {
    const goal = priceTargets(w, s, g), step = capOf(w, s, g) * w.D.rules.market.recover_share_per_day * days;
    s.stock[g] = s.stock[g] < goal ? Math.min(goal, s.stock[g] + step) : Math.max(goal, s.stock[g] - step);
  }
  s.stock_at = w.now();
}
export function unitPrice(w: World, s: Rec, g: string, stock: number): number {
  const M = w.D.rules.market; return w.D.good(g).price * clamp(M.intercept - stock / capOf(w, s, g), M.floor, M.ceiling);
}
/** Total for moving qty: the price is averaged over the stock before and after, so big deals move it. */
export function quote(w: World, s: Rec, g: string, qty: number, side: 'buy' | 'sell'): number {
  const st = s.stock[g] ?? 0, a = unitPrice(w, s, g, st), b = unitPrice(w, s, g, side === 'buy' ? st - qty : st + qty);
  let p = (a + b) / 2;
  if (s.kind === 'independent' && side === 'buy') p *= w.D.rules.market.independent_markup;
  if (!isPort(s) && s.policy?.[g]?.price) p = s.policy[g].price;
  return Math.max(1, Math.round(p * qty));
}
export const wholeNumber = (v: any, what = 'amount', max = 1e9): number => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > max) refuse(`Give a whole number for the ${what}.`); return n; };
