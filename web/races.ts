// The race track: one lane for each ship, moving smoothly between the times the host sends. It decides nothing.
import { isCalm } from './scene.js';
type Any = any;
const CSS = `#screen>.panel.k-race{width:100%;max-width:64rem}.rc{position:relative;overflow:hidden;border:1px solid var(--line);border-radius:var(--r);background:radial-gradient(ellipse at 80% 20%,color-mix(in srgb,var(--accent) 12%,transparent),transparent 60%),#040914}
.rc-top{display:flex;margin-left:12rem;margin-right:3.5rem;font-size:.78rem;color:var(--dim)}.rc-top div{min-width:0;padding:.3rem .3rem;border-left:1px solid color-mix(in srgb,var(--line) 60%,transparent);overflow:hidden}.rc-top b{display:block;color:var(--ink);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rc-top span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rc-top .on{background:color-mix(in srgb,var(--accent) 16%,transparent)}
.rc-lane{display:flex;align-items:center;height:2.7rem;border-top:1px solid color-mix(in srgb,var(--line) 30%,transparent)}.rc-lane.you{background:color-mix(in srgb,var(--accent) 10%,transparent)}.rc-name{width:12rem;flex:none;padding:0 .6rem;line-height:1.15;font-size:.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rc-name small{display:block;color:var(--dim);font-size:.75rem;overflow:hidden;text-overflow:ellipsis}
.rc-road{position:relative;flex:1;height:100%;margin-right:.2rem}.rc-road::before{content:'';position:absolute;left:0;right:0;top:50%;border-top:1px dashed color-mix(in srgb,var(--line) 55%,transparent)}.rc-ship{position:absolute;left:0;top:50%;width:3rem;height:3rem;margin:-1.5rem 0 0 -1.5rem;object-fit:contain;will-change:left}.rc-trail{position:absolute;left:0;top:calc(50% - 1px);height:2px;background:linear-gradient(90deg,transparent,var(--accent))}.rc-at{width:3.3rem;flex:none;text-align:center;font-variant-numeric:tabular-nums;font-weight:600}
.rc-say{margin:.6rem 0 0}.rc-say p{margin:.15rem 0;color:var(--dim)}.rc-say p:first-child{color:var(--ink)}@media(max-width:700px){.rc-name{width:7rem}.rc-top{margin-left:7rem}.rc-top span{display:none}}`;
let timer = 0, frame = 0;
/** p is the panel; now() is host time; again() asks the host for the next part. */
export function drawRace(p: Any, { h, now, again }: { h: (tag: string, a?: Any, ...kids: Any[]) => Any; now: () => number; again: () => void }): Any {
  if (!document.getElementById('rc-css')) document.head.append(h('style', { id: 'rc-css' }, CSS));
  const n = p.legs.length, whole = p.legs.reduce((a: number, l: Any) => a + l.time, 0), ends = p.legs.map((_: Any, i: number) => p.legs.slice(0, i + 1).reduce((a: number, l: Any) => a + l.time, 0) / whole), sum = p.field.map(() => [0]); for (const t of p.times) p.field.forEach((_: Any, i: number) => sum[i].push(sum[i].at(-1) + t[i]));
  const ships = p.field.map((f: Any) => (f.pic ? h('img', { class: 'rc-ship', src: f.pic, alt: '' }) : h('b', { class: 'rc-ship' }, '>'))), trails = p.field.map(() => h('i', { class: 'rc-trail' })), ats = p.field.map(() => h('div', { class: 'rc-at' })), heads = p.legs.map((l: Any) => h('div', { style: `width:${l.time / whole * 100}%`, title: `${l.name}, past ${l.at}` }, h('b', {}, l.at), h('span', {}, l.name)));
  const place = () => {
    const done = p.times.length, x = p.over ? done : p.wait ? 0 : Math.max(0, Math.min(done, (now() - p.start) / p.leg_ms)), i = Math.min(Math.floor(x), Math.max(0, done - 1)), f = Math.min(1, x - i), step = isCalm() && !p.over ? 0 : f;
    const cum = sum.map((s: number[]) => (done ? s[i] + (s[i + 1] - s[i]) * step : 0)), best = Math.min(...cum), from = i ? ends[i - 1] : 0, lead = done ? from + (ends[i] - from) * step : 0, order = cum.map((_: number, k: number) => k).sort((a: number, b: number) => cum[a] - cum[b]);
    // Gaps are drawn four times their real size, or nobody could see who is winning.
    p.field.forEach((_: Any, k: number) => { const v = Math.max(0, Math.min(1, lead - (cum[k] - best) / whole * 4)); ships[k].style.left = trails[k].style.width = `${(v * 100).toFixed(2)}%`; ats[k].textContent = done && (x > 0.15 || p.over) ? String(order.indexOf(k) + 1) : ''; });
    heads.forEach((e: Any, k: number) => e.classList.toggle('on', !p.over && !p.wait && k === i));
  };
  const box = h('div', {}, h('div', { class: 'rc', role: 'img', 'aria-label': 'The race track' }, h('div', { class: 'rc-top' }, heads), p.field.map((f: Any, k: number) => h('div', { class: 'rc-lane' + (f.you ? ' you' : '') }, h('div', { class: 'rc-name' }, f.name, h('small', {}, f.you ? 'You' : f.pilot)), h('div', { class: 'rc-road' }, trails[k], ships[k]), ats[k]))), h('div', { class: 'rc-say', 'aria-live': 'polite' }, p.said.length ? p.said.map((s: string) => h('p', {}, s)) : h('p', {}, p.wait ? 'Bets are closed. The ships are lining up, more or less.' : 'And they are off.')));
  clearTimeout(timer); cancelAnimationFrame(frame); place();
  const next = () => { if (!box.isConnected) return; again(); timer = window.setTimeout(next, 3000); }; timer = window.setTimeout(next, Math.max(300, p.next_at - now() + 350));
  if (!p.over && !p.wait) { let seen = false; const go = () => { if (!box.isConnected && seen) return; seen ||= box.isConnected; if (!isCalm()) place(); frame = requestAnimationFrame(go); }; frame = requestAnimationFrame(go); }
  return box;
}
