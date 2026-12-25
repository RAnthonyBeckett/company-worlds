// Orders a governor gives the whole colony: three kind, three harsh. What each one does is a row in data/decrees.json.
import { World, refuse, clamp, onJob, HOUR, span, type Rec } from './world.ts';
import { order, spend, earn, align, xp, alert, cr } from './people.ts';
import { myWorld, workNow, hourly, targets } from './planet.ts';

const eatsADay = (w: World, p: Rec) => hourly(w, { ...p, decrees: [] }).eats * 24;
/** What it takes to give this order here and now. */
export const price = (w: World, p: Rec, r: Rec) => ({ credits: Math.round((r.cost.credits ?? 0) * p.pop), food: Math.round((r.cost.food_days ?? 0) * eatsADay(w, p)) });
/** Why this order cannot be given yet, or null. */
export function notYet(w: World, p: Rec, r: Rec): string | null {
  const d = (p.decrees ?? []).filter((d: any) => d.id === r.id && w.now() < (r.again === 'after' ? d.end : d.turn)).sort((a: any, b: any) => b.end - a.end)[0]; return d ? `Again in ${span((r.again === 'after' ? d.end : d.turn) - w.now())}` : null;
}
order('decree', (w, me, a) => {
  const p = myWorld(w, me), r = w.D.row('decrees', String(a.id)), no = notYet(w, p, r); if (no) refuse(`${no}.`); const c = price(w, p, r), n = r.now, said: string[] = [];
  if ((p.stock.food ?? 0) < c.food) refuse(`That takes ${c.food.toLocaleString('en-US')} food, and there is not that much in store.`); if (c.credits) spend(w, me, c.credits, `${r.name}, ${p.name}`); p.stock.food -= c.food;
  if (n.ore_hours) { workNow(w, p, n.ore_hours); said.push(`${n.ore_hours} hours of work came in at once.`); }
  if (n.sell_food_days) { const q = Math.min(p.stock.food, n.sell_food_days * eatsADay(w, p)), worth = q * w.D.good('food').price, Q = p.quota, ore = Q ? w.D.good(Q.good).price : 1, owed = Q ? Math.max(0, Q.need - Q.given) : 0, put = Math.min(owed, Math.floor(worth / ore)); p.stock.food -= q;
    if (put) { Q.given += put; said.push(`The Republic counts it as ${put.toLocaleString('en-US')} ${w.D.good(Q.good).name.toLowerCase()}.`); if (Q.given >= Q.need) w.emit('quota_met', { player: me, planet: p }); } const rest = Math.round(worth - put * ore); if (rest > 0) { earn(w, me, rest, `Food taken from ${p.name}`); said.push(`The food sold for ${cr(rest)}.`); } }
  for (const k of ['morale', 'health', 'unrest', 'crime'] as const) if (n[k]) p[k] = clamp(p[k] + n[k], 0, 98); if (n.align) align(w, me, n.align);
  const t = w.now(), turn = t + r.during.hours * HOUR, end = turn + (r.after.hours ?? 0) * HOUR; p.decrees = [...(p.decrees ?? []).filter((d: any) => d.end > t), { id: r.id, from: t, turn, end }]; w.job('decree', turn, { planet: p.id, player: me.id, row: r.id, title: `${r.name}, ${p.name}` });
  xp(w, me, 'people', 'decree' + r.id); w.emit('decreed', { player: me, planet: p, row: r.id, side: r.side }); return [r.done, ...said].join(' ');
});
onJob('decree', (w, j) => { const p = w.get('planet', j.planet), r = w.D.t.decrees.byId.get(j.row); if (p && r && r.over && w.get('player', p.owner)) alert(w, p.owner, `${p.name}: ${r.over}`, { screen: 'people', kind: r.side === 'kind' ? 'good' : 'warn' }); });

// ---- saying what an order does before it is given
const HOW: [number, string][] = [[6, 'a little '], [13, ''], [99, 'a lot ']], way = (n: number, name: string) => `${name} ${HOW.find(x => Math.abs(n) <= x[0])![1]}${n > 0 ? 'up' : 'down'}`;
const pc = (v: number) => `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}%`;
const part = (o: any): string => [o.ore_hours && `${o.ore_hours} hours of work done`, o.sell_food_days && 'food taken for the quota, or sold', o.output && `output ${pc(o.output)}`, o.eats && `food eaten ${pc(o.eats)}`, o.growth && 'more families', ...['morale', 'health', 'unrest', 'crime'].map(k => o[k] && way(o[k], k))].filter(Boolean).join(', ');
export function effectOf(w: World, p: Rec, r: Rec): any[] {
  const c = price(w, p, r), cost = [c.credits && cr(c.credits), c.food && `${c.food.toLocaleString('en-US')} food`].filter(Boolean).join(', ');
  return [...(cost ? [['Costs', cost]] : []), ['At once', part(r.now)], [`For ${span(r.during.hours * HOUR)}`, part(r.during)], ...(r.after.hours ? [[`Then ${span(r.after.hours * HOUR)}`, part(r.after)]] : []), ['Your name', `alignment ${r.now.align > 0 ? '+' : '−'}${Math.abs(r.now.align)}`]];
}
export { targets };
