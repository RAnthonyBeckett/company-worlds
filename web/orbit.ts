// Orbit: the star system that stands in for a roulette wheel, and the comet that stands in for the ball. The host has already decided where it lands.
import { still, style } from './slots.js';
type Any = any;
const NS = 'http://www.w3.org/2000/svg', CX = 340, CY = 200, FLAT = 0.68, R = [82, 128, 174, 220], LEG = 2100, RED = '#ff8a70', BLUE = '#7cc4ff';
const sv = (tag: string, a: Any = {}, ...kids: Any[]): Any => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) if (v !== undefined && v !== null) e.setAttribute(k, String(v)); e.append(...kids.flat(3).filter(Boolean)); return e; };
/** Where a pocket is: an angle and a distance on the flattened plane. */
function polar(x: Any): [number, number] { if (x.kind === 'sling') return [Math.PI * 0.83, 296]; if (x.kind === 'hole') return [-0.48, 300]; const i = (x.id - 1) % 8; return [i / 8 * Math.PI * 2 + x.ring * 0.32, R[x.ring - 1]]; }
const spot = (a: number, r: number): [number, number] => [CX + Math.cos(a) * r, CY + Math.sin(a) * r * FLAT];
const ease = (u: number) => 1 - (1 - u) ** 2.4;

let seen: { table: string; n: number } | null = null, t0 = -1e9, frame = 0;
export function drawOrbit(p: Any, h: Any): Any {
  style(h); cancelAnimationFrame(frame); frame = 0; const by = new Map<number, Any>(p.pockets.map((x: Any) => [x.id, x])), path = p.path.map((id: number) => by.get(id)), end = path.at(-1);
  if (seen?.table === p.table && p.n > seen!.n && !still()) t0 = performance.now(); seen = { table: p.table, n: p.n };
  const [hx, hy] = spot(...polar({ kind: 'hole' })), [sx, sy] = spot(...polar({ kind: 'sling' })), label = (x: number, y: number, t: string) => sv('text', { x, y, 'text-anchor': 'middle', fill: '#9db7d6', 'font-size': 11 }, t);
  const places = p.pockets.filter((x: Any) => x.ring).map((x: Any) => { const [cx, cy] = spot(...polar(x)), f = x.star === 'red' ? RED : BLUE, mine = p.mine.includes(x.id);
    const body = x.kind === 'belt' ? [[-8, 1, 3], [-2, -4, 2.4], [2, 3, 3.2], [8, -2, 2.6]].map(([dx, dy, r]) => sv('circle', { cx: cx + dx, cy: cy + dy, r, fill: f })) : x.kind === 'moon' ? [sv('circle', { cx, cy, r: 6, fill: f }), sv('circle', { cx: cx + 2.6, cy: cy - 1.6, r: 5, fill: '#060d18' })] : [sv('circle', { cx, cy, r: 9.5, fill: f }), sv('path', { d: `M${cx - 8} ${cy + 3}q8 5 16 0`, fill: 'none', stroke: '#06101c', 'stroke-opacity': 0.45, 'stroke-width': 2 })];
    return sv('g', {}, sv('title', {}, `${x.name}: ring ${x.ring}, ${x.kind}, ${x.star} star`), mine ? sv('circle', { cx, cy, r: 15, fill: 'none', stroke: '#ffd34d', 'stroke-width': 2, 'stroke-dasharray': '4 3' }) : null, body, label(cx, cy + 21, x.name)); });
  const tail = sv('g', {}), head = sv('circle', { r: 6, fill: '#fff', visibility: 'hidden' }), mark = sv('circle', { r: 17, fill: 'none', stroke: '#fff', 'stroke-width': 2.5, visibility: 'hidden' }), dots = Array.from({ length: 16 }, (_, i) => sv('circle', { r: 5 - i * 0.28, fill: '#cfeaff', opacity: 0.55 - i * 0.032, visibility: 'hidden' })); tail.append(...dots);
  const svg = sv('svg', { viewBox: '0 0 680 400', role: 'img', 'aria-label': 'A star system with four rings, a slingshot on the left and a black hole on the right', style: 'width:min(100%,52rem);display:block;border:1px solid var(--line);border-radius:10px;background:radial-gradient(circle at 50% 50%,#14233c,#04070d 75%)' },
    R.map((r, i) => [sv('ellipse', { cx: CX, cy: CY, rx: r, ry: r * FLAT, fill: 'none', stroke: '#2b6cb0', 'stroke-opacity': 0.55, 'stroke-width': i === 1 ? 2.4 : 1.2 }), sv('text', { x: CX, y: CY - r * FLAT + 11, 'text-anchor': 'middle', fill: '#5f86b5', 'font-size': 10 }, `ring ${i + 1}`)]),
    sv('circle', { cx: CX - 15, cy: CY, r: 17, fill: RED }), sv('circle', { cx: CX + 18, cy: CY - 3, r: 13, fill: BLUE }),
    sv('ellipse', { cx: hx, cy: hy, rx: 34, ry: 13, fill: 'none', stroke: '#ffb84d', 'stroke-width': 5, 'stroke-opacity': 0.8 }), sv('circle', { cx: hx, cy: hy, r: 15, fill: '#000', stroke: '#ffe2ad', 'stroke-width': 1.5 }), label(hx, hy + 32, 'the black hole'),
    sv('path', { d: `M${sx - 20} ${sy + 12}a20 20 0 1 1 34 6l12 8`, fill: 'none', stroke: '#6ee7a8', 'stroke-width': 4, 'stroke-linecap': 'round' }), sv('circle', { cx: sx, cy: sy, r: 7, fill: '#6ee7a8' }), label(sx, sy + 40, 'the slingshot'), places, mark, tail, head);
  const says = h('div', { role: 'status', style: 'min-height:3.4rem;margin-top:.4rem' });
  const put = (e: Any, x: number, y: number) => { e.setAttribute('cx', x); e.setAttribute('cy', y); e.setAttribute('visibility', 'visible'); };
  const land = () => { cancelAnimationFrame(frame); frame = 0; t0 = -1e9; delete document.body.dataset.spin; for (const d of dots) d.setAttribute('visibility', 'hidden'); if (end) { const [x, y] = spot(...polar(end)); put(head, x, y); put(mark, x, y); } says.replaceChildren(...p.said.map((t: string, i: number) => h('p', i || !end ? {} : { style: 'font-size:1.1rem;font-weight:600' }, t))); };
  /** A leg starts far out, or at the slingshot, and winds in to where it ends. */
  const at = (ms: number): [number, number] => { const i = Math.min(path.length - 1, Math.floor(Math.max(0, ms) / LEG)), u = ease(Math.min(1, Math.max(0, ms - i * LEG) / LEG)), [a, r] = polar(path[i]), [b, q] = i ? polar(path[i - 1]) : [a - Math.PI * 5, 330], turn = Math.PI * 2; let to = a; while (to < b + turn * 1.6) to += turn; return spot(b + (to - b) * u, q + (r - q) * u); };
  if (path.length && !still() && performance.now() - t0 < path.length * LEG) {
    document.body.dataset.spin = '1'; says.replaceChildren(h('p', {}, 'The comet is on its way in. Click the picture to skip.'));
    const step = () => { const ms = performance.now() - t0; if (ms >= path.length * LEG) return land(); if (frame && !svg.isConnected) { frame = 0; delete document.body.dataset.spin; return; } put(head, ...at(ms)); dots.forEach((d, i) => put(d, ...at(ms - (i + 1) * 16))); frame = requestAnimationFrame(step); }; step();
  } else land();
  svg.addEventListener('click', () => { if (frame) land(); }); return [svg, says];
}
