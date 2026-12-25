// Map questions: neighbours, routes, distances.
import { World, type Rec } from './world.ts';

export function links(w: World): Map<string, string[]> {
  if (w.graph) return w.graph;
  const g = new Map<string, string[]>();
  for (const p of w.table('point').values()) g.set(p.id, []);
  for (const l of w.table('lane').values()) { g.get(l.a)!.push(l.b); g.get(l.b)!.push(l.a); }
  return w.graph = g;
}
export const visible = (w: World, id: string) => { const p = w.get('point', id); return !!p && !p.hidden; };
/** Lanes a player may know about. Hidden points are never included. */
export const openLinks = (w: World, id: string) => links(w).get(id)!.filter(x => visible(w, x));

export function distances(w: World, from: string): Map<string, number> {
  const d = new Map([[from, 0]]); const q = [from];
  for (let i = 0; i < q.length; i++) for (const n of openLinks(w, q[i])) if (!d.has(n)) { d.set(n, d.get(q[i])! + 1); q.push(n); }
  return d;
}
/** Cheapest path; cost(point) is added on top of one per jump. Avoided points are only used as the destination. */
export function path(w: World, from: string, to: string, cost: (id: string) => number = () => 0, avoid: Set<string> = new Set()): string[] | null {
  if (!visible(w, from) || !visible(w, to)) return null;
  const dist = new Map([[from, 0]]), prev = new Map<string, string>(), open = new Set([from]), shut = new Set<string>();
  while (open.size) {
    let u = '', best = Infinity; for (const x of open) if (dist.get(x)! < best) { best = dist.get(x)!; u = x; }
    if (u === to) break; open.delete(u); shut.add(u);
    for (const n of openLinks(w, u)) {
      if (shut.has(n) || (avoid.has(n) && n !== to)) continue;
      const d = best + 1 + (n === to ? 0 : cost(n)); if (d < (dist.get(n) ?? Infinity)) { dist.set(n, d); prev.set(n, u); open.add(n); }
    }
  }
  if (from !== to && !prev.has(to)) return null;
  const out = [to]; while (out[0] !== from) out.unshift(prev.get(out[0])!); return out;
}
export const placesAt = (w: World, point: string): Rec[] => [...w.where('station', s => s.point === point), ...w.where('planet', p => p.point === point)];
