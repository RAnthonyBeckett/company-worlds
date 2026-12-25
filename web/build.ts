// The build screen: a picture of the station, world or ship, a glowing ring on every empty place, and what fits there.
// The host decides everything. This draws the panel it sends, shows the orders in it and plays back a fight.
import * as scene from './scene.js';
type Any = any;
type Api = { h: (tag: string, a?: Any, ...kids: Any[]) => Any; order: (name: string, args: Any) => Promise<boolean>; ask: (q: string, label: string) => Promise<boolean>; open: (id: string, q?: Any) => void; left: (t: number) => string; now: () => number };
type P2 = [number, number];
const NS = 'http://www.w3.org/2000/svg', wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

// ---- sparks, words and shaking come from scene.ts.
const fx: Any = scene;

const CSS = `
#toast{pointer-events:none}body.building #screen>.panel.k-build{min-height:0}
.bld{position:relative;height:var(--bld-h,36rem);min-height:24rem;overflow:hidden;--a:var(--accent);--glow:color-mix(in srgb,var(--accent) 65%,transparent)}
.bld-stage{position:absolute;inset:0;overflow:hidden}.bld-pan{position:absolute;aspect-ratio:16/11;transition:left .5s,top .5s,width .5s}
.bld-bob{position:absolute;inset:0;animation:bld-bob 9s infinite ease-in-out}@keyframes bld-bob{50%{transform:translateY(-.5rem)}}
.bld-bob>img{position:absolute;pointer-events:none;user-select:none}.bld-bob>img.wide{inset:0;width:100%;height:100%}.bld-bob>img.main{transform:translate(-50%,-50%);width:auto}
.bld-pic{position:absolute;transform:translate(-50%,-50%);pointer-events:none}.bld-pic.wide{inset:0;width:100%;transform:none}.bld-pic img{position:absolute;inset:0;width:100%;height:100%}.bld-pic.flip img{transform:scaleX(-1)}.bld-pic:not(.wide){aspect-ratio:1}
.bld-pic .holo,.bld-pic.ghost img{filter:brightness(1.5) sepia(1) hue-rotate(165deg) saturate(4);opacity:.5}.bld-pic.ghost img{animation:bld-blink 1.1s infinite}@keyframes bld-blink{50%{opacity:.18}}
.bld-pic.idle img{filter:brightness(1.2) sepia(1) hue-rotate(165deg) saturate(3);opacity:.35}.bld-pic.fresh img{animation:bld-fresh 1.2s}@keyframes bld-fresh{0%{filter:brightness(4)}}.bld-pic.gone{opacity:0;transition:opacity .3s}
.bld svg.links,.bld svg.cover{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}.bld svg.links line{stroke:var(--accent);stroke-opacity:.4;stroke-width:1.4;stroke-dasharray:3 5;vector-effect:non-scaling-stroke}.bld svg.links circle{fill:var(--accent);fill-opacity:.8}.bld svg.links .on{stroke-opacity:1;stroke-dasharray:none}
.bld svg.cover{opacity:0;transition:opacity .4s}.bld.covered svg.cover{opacity:1}
.bld-shield{position:absolute;inset:14% 16%;border-radius:50%;opacity:.75;pointer-events:none;border:1px solid rgba(120,240,190,.35);box-shadow:inset 0 0 60px rgba(120,240,190,.16)}.bld-shield.zap{opacity:1;filter:brightness(2.4)}
.bld button.slot{position:absolute;aspect-ratio:1;transform:translate(-50%,-50%);border:0;background:none;box-shadow:none;clip-path:none;padding:0;min-height:0;border-radius:50%;display:block}
.bld button.slot:hover:not(:disabled),.bld button.slot:active{background:none;box-shadow:none;transform:translate(-50%,-50%)}.bld .slot svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.bld .slot .r{fill:color-mix(in srgb,var(--accent) 6%,transparent);stroke:var(--accent);stroke-opacity:.85;stroke-width:1.8;stroke-dasharray:7 6;transform-origin:50% 50%;animation:bld-spin 18s linear infinite;filter:drop-shadow(0 0 4px var(--accent))}@keyframes bld-spin{to{transform:rotate(360deg)}}
.bld .slot:hover .r{fill:color-mix(in srgb,var(--accent) 24%,transparent)}.bld .slot.on .r{stroke:#fff;stroke-width:2.8;stroke-opacity:1;fill:color-mix(in srgb,var(--accent) 20%,transparent)}.bld .slot.shut .r{stroke:var(--dim);stroke-opacity:.6;filter:none}
.bld .slot.full .r{opacity:0}.bld .slot.full:hover .r,.bld .slot.full.on .r,.bld .slot.full:focus-visible .r{opacity:1}.bld .slot .p{fill:none;stroke:var(--good);stroke-width:4;stroke-linecap:round;transform:rotate(-90deg);transform-origin:50% 50%;filter:drop-shadow(0 0 4px var(--good))}
.bld .slot i{position:absolute;inset:0;display:grid;place-items:center;font:300 1.9rem system-ui;color:#fff;text-shadow:0 0 12px var(--accent),0 0 4px #000}.bld .slot.full i{display:none}
.bld .slot em{position:absolute;left:50%;top:86%;transform:translateX(-50%);white-space:nowrap;font:600 .78rem var(--font);color:#fff;background:rgba(3,10,22,.78);border-radius:1rem;padding:.05rem .55rem;font-variant-numeric:tabular-nums}.bld .slot b{position:absolute;right:4%;top:4%;font:700 .82rem var(--font);background:var(--accent);color:var(--bg);border-radius:1rem;padding:0 .4rem}
.bld .slot small{position:absolute;left:50%;bottom:98%;transform:translateX(-50%);white-space:nowrap;font-size:.8rem;color:var(--ink);text-shadow:0 0 5px #000,0 0 3px #000;opacity:0;transition:opacity .2s;pointer-events:none}.bld .slot:hover small,.bld .slot:focus-visible small,.bld .slot.on small{opacity:1}
.bld-stats{position:absolute;left:0;top:0;display:flex;flex-wrap:wrap;gap:.3rem 1.3rem;padding:.45rem .8rem;z-index:3;pointer-events:none;text-shadow:0 0 5px #000}.bld-stats span{color:var(--dim);font-size:.85rem}.bld-stats b{display:block;color:var(--ink);font-size:1.05rem;font-variant-numeric:tabular-nums}
.bld-acts{position:absolute;left:.6rem;bottom:.6rem;display:flex;flex-wrap:wrap;gap:.4rem;z-index:3}
.bld-shop{position:absolute;right:0;top:0;bottom:0;width:20rem;overflow:auto;z-index:4;padding:.8rem;background:color-mix(in srgb,var(--panel) 82%,transparent);border-left:1px solid var(--line);backdrop-filter:blur(7px)}
.bld-shop h3{margin:0 0 .5rem}.bld-shop p{margin:.35rem 0}.bld-shop .big{display:block;margin:0 auto .3rem;height:9rem}.bld-shop .big.flip{transform:scaleX(-1)}
.bld button.part{display:grid;grid-template-columns:4.6rem minmax(0,1fr);gap:.6rem;align-items:center;width:100%;text-align:left;margin:0 0 .5rem;padding:.4rem .5rem}.bld .part img{width:4.6rem;height:4.6rem;object-fit:contain}.bld .part.flip img{transform:scaleX(-1)}.bld .part b,.bld .part small{display:block}.bld .part small{line-height:1.35;color:var(--dim)}.bld .part small.cost{color:var(--ink)}.bld .part small.why{color:var(--warn)}.bld .part[aria-disabled=true]{cursor:not-allowed}.bld .part[aria-disabled=true] :is(img,b,small:not(.why)){opacity:.55}
.bld-shop .full{display:block;width:100%;margin:.35rem 0}.bld .aim{display:grid;grid-template-columns:1fr 1fr;gap:.4rem;margin:.3rem 0 .8rem}.bld .aimed{border-color:var(--good);background:color-mix(in srgb,var(--good) 28%,var(--panel))}
.bld canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5}.bld-words{position:absolute;left:0;right:20rem;top:16%;text-align:center;font-size:1.7rem;font-weight:300;letter-spacing:.04em;text-shadow:0 0 18px var(--accent),0 0 6px #000;opacity:0;transition:opacity .4s;pointer-events:none;z-index:6;padding:0 1rem}.bld-words.on{opacity:1}
.bld-ship{position:absolute;left:0;top:0;z-index:4;pointer-events:none;will-change:transform}.bld-ship.bad{filter:drop-shadow(0 0 10px rgba(255,80,60,.9))}.bld-ship.good{filter:brightness(1.3) drop-shadow(0 0 8px rgba(110,200,255,.9))}
.bld::after{content:'';position:absolute;inset:0;pointer-events:none;z-index:2;opacity:0;transition:opacity .5s;box-shadow:inset 0 0 7rem rgba(255,50,30,.55)}.bld.red::after{opacity:1}
.calm .bld *{animation:none!important}@media(prefers-reduced-motion:reduce){.bld *{animation:none!important}}
.bld.thin{height:auto;overflow:visible}.bld.thin .bld-stage{position:relative;height:min(70vh,82vw)}.bld.thin canvas{height:min(70vh,82vw)}.bld.thin .bld-shop{position:static;width:auto;border-left:0;border-top:1px solid var(--line)}.bld.thin .bld-acts{position:static;padding:.5rem 0}.bld.thin .bld-words{right:0;top:3rem;font-size:1.2rem}.bld.thin .slot i{font-size:1.3rem}
.bld.thin .bld-stats{position:static;padding:.2rem 0 .5rem}`;

let V: Any = null;
const svg = (tag: string, a: Any) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, String(a[k])); return e; };
const place = (id: string) => V.p.places.find((x: Any) => x.id === id);

export function drawBuild(p: Any, api: Api): Any {
  if (!document.querySelector('#bld-css')) document.head.append(api.h('style', { id: 'bld-css' }, CSS));
  const key = `${p.scene}|${p.image}`; if (!V || V.key !== key) make(key, p, api); const was = V.p; V.p = p; V.api = api; V.off = false;
  if (!was) { const d = p.replays?.find((x: Any) => x.practice); V.seen = d && api.now() - d.fight.at < 15000 ? 0 : d?.fight.at ?? 0; } // a practice raid ordered from another screen plays as this one opens
  update(was); return V.root;
}
/** True while the picture is on the page; the body carries a class so the rest of the screen can make room. */
new MutationObserver(() => { const on = !!V?.root.isConnected; if (document.body.classList.contains('building') !== on) document.body.classList.toggle('building', on); if (on) { fit(); run(); } }).observe(document.documentElement, { childList: true, subtree: true });
addEventListener('resize', () => { if (V?.root.isConnected) fit(); });

function make(key: string, p: Any, { h }: Api) {
  const links = svg('svg', { class: 'links', viewBox: '0 0 1600 1100' }), cover = svg('svg', { class: 'cover', viewBox: '0 0 1600 1100', preserveAspectRatio: 'none' }), bob = h('div', { class: 'bld-bob' }), pan = h('div', { class: 'bld-pan' }, cover, bob), stage = h('div', { class: 'bld-stage' }, pan), fxc = h('canvas', { 'aria-hidden': 'true' }), words = h('div', { class: 'bld-words', role: 'status' }), stats = h('div', { class: 'bld-stats' }), acts = h('div', { class: 'bld-acts' }), shop = h('aside', { class: 'bld-shop', 'aria-label': 'What fits here' });
  bob.append(links); V?.watch?.disconnect(); V = { key, p: null, root: h('div', { class: 'bld covered' }, stats, stage, fxc, words, shop, acts), stage, pan, bob, links, cover, fx: fxc, words, stats, acts, shop, sel: null, pics: new Map(), slots: new Map(), bits: [], beams: [], glow: 0, fight: null, seen: 0, layers: '' };
  V.root.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && V.sel) { e.stopPropagation(); const s = V.slots.get(V.sel); pick(null); s?.focus(); return; }
    const d: P2 | undefined = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Any)[e.key], at = (e.target as Any).dataset?.at, from = at && place(at); if (!d || !from) return; e.preventDefault();
    let best: Any = null, low = 1e9; for (const q of V.p.places) { const x = (q.x - from.x) * 1.45, y = q.y - from.y, on = x * d[0] + y * d[1], off = Math.abs(x * d[1]) + Math.abs(y * d[0]); if (q.id !== at && on > 0.01 && on + off * 2 < low) { low = on + off * 2; best = q; } } if (best) V.slots.get(best.id)?.focus();
  });
}
/** The picture fills what the list leaves free, and the list goes underneath when there is no room beside it. */
function fit() {
  const box = V.root.closest('#screen') as HTMLElement | null, wide = V.root.clientWidth, rem = parseFloat(getComputedStyle(document.documentElement).fontSize), thin = wide < 46 * rem; V.root.classList.toggle('thin', thin);
  if (box) { const top = V.root.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop; const under = V.root.parentElement ? V.root.parentElement.getBoundingClientRect().bottom - V.root.getBoundingClientRect().bottom + parseFloat(getComputedStyle(V.root.parentElement).marginBottom) + parseFloat(getComputedStyle(box).paddingBottom) : 0, hh = `${Math.max(24 * rem, Math.floor(box.clientHeight - top - under - 1))}px`; if (V.root.style.getPropertyValue('--bld-h') !== hh) V.root.style.setProperty('--bld-h', hh); }
  const W = V.stage.clientWidth - (thin ? 0 : 20 * rem), up = thin ? 0 : 1.7 * rem, H = V.stage.clientHeight - up * 2, z = V.p.zoom ?? 1, w = Math.min(W, H * 16 / 11) * z, hh = w * 11 / 16, [cx, cy] = V.p.centre ?? [0.5, 0.5]; Object.assign(V.pan.style, { width: `${w}px`, left: `${W / 2 - w * cx}px`, top: `${up * 1.25 + H / 2 - hh * cy}px` });
  const r = Math.min(devicePixelRatio || 1, 2); if (V.fx.width !== Math.round(V.fx.clientWidth * r)) V.fx.width = Math.round(V.fx.clientWidth * r); if (V.fx.height !== Math.round(V.fx.clientHeight * r)) V.fx.height = Math.round(V.fx.clientHeight * r);
}

const SIZE: Record<string, number> = { station: 12.4, planet: 11, ship: 10.5 };
function picture(img: Any, x: number, y: number, cls: string, twice = false) {
  const h = V.api.h, size = SIZE[V.p.scene] * (img.w ?? 1); return h('div', { class: `bld-pic ${img.full ? 'wide' : ''} ${img.flip ? 'flip' : ''} ${cls}`, style: img.full ? '' : `left:${x * 100}%;top:${y * 100}%;width:${size}%` }, twice ? h('img', { class: 'holo', src: img.url, alt: '' }) : null, h('img', { class: 'real', src: img.url, alt: '' }));
}
/** How far along a piece of work is, from the host's own start and end. */
const share = (i: Any) => (i?.ready_at ? Math.min(1, Math.max(0, (V.api.now() - i.started_at) / Math.max(1, i.ready_at - i.started_at))) : 0);
const middle = (id: string): P2 => { const e = V.slots.get(id); if (!e) return [innerWidth / 2, innerHeight / 2]; const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };

function update(was: Any) {
  const { p, api } = V, h = api.h; if (V.layers !== p.layers.join()) { V.layers = p.layers.join(); V.bob.querySelectorAll(':scope>img').forEach((e: Any) => e.remove()); V.links.after(...p.layers.map((u: string) => h('img', { src: u, alt: '', class: p.box ? 'main' : 'wide', style: p.box ? `left:${p.box[0] * 100}%;top:${p.box[1] * 100}%;height:${p.box[2] * 100}%` : '' }))); }
  if (V.sel && !place(V.sel)) V.sel = null; const done: Any[] = [];
  for (const [id, e] of V.slots) if (!place(id)) { e.remove(); V.slots.delete(id); } for (const [id, e] of V.pics) if (!place(id)?.item) { e.el.remove(); V.pics.delete(id); }
  for (const q of p.places) {
    const it = q.item, old = was?.places.find((x: Any) => x.id === q.id)?.item, busy = !!it && (it.ready_at || it.waits), stood = !it?.waits && !it?.ready_at || it.count > 0, state = !it ? '' : `${it.image.url}|${it.image.flip}|${busy ? (it.ready_at ? 'work' : 'line') : 'up'}|${stood}|${q.x},${q.y}`, have = V.pics.get(q.id);
    if (it && have?.state !== state) { have?.el.remove(); const el = picture(it.image, q.x, q.y, stood ? '' : it.ready_at ? 'work' : 'idle', !stood && !!it.ready_at); V.links.parentNode.insertBefore(el, V.bob.querySelector('.slot')); V.pics.set(q.id, { el, state }); }
    if (old && it && old.name === it.name && ((old.ready_at && !busy) || (it.count ?? 0) > (old.count ?? 0) || ((old.waits || old.ready_at) && !busy))) done.push(q);
    let b = V.slots.get(q.id); if (!b) { b = h('button', { class: 'slot', type: 'button', 'data-at': q.id, 'data-key': 'bld.' + q.id, onclick: () => pick(V.sel === q.id ? null : q.id) }); b.innerHTML = '<svg viewBox="0 0 100 100"><circle class="r" cx="50" cy="50" r="42"/><circle class="p" cx="50" cy="50" r="46" pathLength="100" stroke-dasharray="0 200"/></svg>'; V.bob.append(b); V.slots.set(q.id, b); }
    const open = q.options.some((o: Any) => !o.why_not); Object.assign(b.style, { left: q.x * 100 + '%', top: q.y * 100 + '%', width: SIZE[p.scene] * (q.group === 'ring' ? 0.62 : it ? 0.95 : 0.78) + '%' }); b.classList.toggle('full', !!it); b.classList.toggle('shut', !it && !open);
    b.setAttribute('aria-label', `${q.name}: ${it ? `${it.name}${it.count > 1 ? `, ${it.count} of them` : ''}${busy ? ', being built' : ''}` : 'empty'}`); b.querySelectorAll('i,em,b,small').forEach((e: Any) => e.remove());
    if (!it) b.append(h('i', { 'aria-hidden': 'true' }, '+')); if (it?.count > 1) b.append(h('b', {}, '×' + it.count)); if (it?.ready_at) b.append(h('em', { 'data-until': it.ready_at }, api.left(it.ready_at))); else if (it?.waits) b.append(h('em', {}, it.waits === 'In line' ? 'In line' : 'Waiting')); b.append(h('small', {}, it ? it.name : q.name)); b.querySelector('.p').style.display = it?.ready_at ? '' : 'none';
  }
  V.links.replaceChildren(...p.places.filter((q: Any) => q.to).flatMap((q: Any) => [svg('line', { x1: q.x * 1600, y1: q.y * 1100, x2: q.to[0] * 1600, y2: q.to[1] * 1100, 'data-l': q.id }), svg('circle', { cx: q.to[0] * 1600, cy: q.to[1] * 1100, r: 4 })]));
  let sh = V.bob.querySelector('.bld-shield'); if (p.shield) { if (!sh) V.bob.insertBefore(sh = h('div', { class: 'bld-shield' }), V.bob.querySelector('.slot')); const c = p.shield.corner; sh.style.background = `radial-gradient(circle at ${c % 2 ? 90 : 10}% ${c > 1 ? 88 : 12}%,rgba(120,240,190,.5),rgba(120,240,190,.13) 38%,rgba(120,240,190,.02) 72%)`; } else sh?.remove();
  V.stats.replaceChildren(...(p.stats ?? []).map(([a, b]: Any) => h('span', {}, a, h('b', {}, b))));
  if (V.fight) skipOnly(); else V.acts.replaceChildren(...(p.buttons ?? []).map((a: Any) => h('button', { class: a.kind ?? '', 'data-key': 'bld.do.' + a.label, onclick: () => (a.open ? api.open(a.open, a.q) : api.order(a.do, a.args)) }, a.label)), ...(p.replays ?? []).filter((r: Any) => r.log?.length).map((r: Any) => h('button', { 'data-key': 'bld.' + r.label, onclick: () => playFight(r.log, r.fight) }, r.label)), ...(p.cover ? [h('button', { 'data-key': 'bld.cover', 'aria-pressed': String(V.root.classList.contains('covered')), onclick: (e: Any) => { const on = V.root.classList.toggle('covered'); e.target.textContent = on ? 'Hide cover' : 'Show cover'; } }, V.root.classList.contains('covered') ? 'Hide cover' : 'Show cover')] : []));
  cover(); mark(); shop(); tick(); if (V.root.isConnected) fit();
  requestAnimationFrame(() => { for (const q of done) { const [x, y] = middle(q.id); V.pics.get(q.id)?.el.classList.add('fresh'); fx.burst(x, y, 90, '140,215,255', 9); fx.burst(x, y, 40, '255,235,190', 5); fx.say(`${q.item.name} is ready`); } });
  const drill = p.replays?.find((x: Any) => x.practice); if (drill?.log.length && drill.fight.at > V.seen) { V.seen = drill.fight.at; setTimeout(() => playFight(drill.log, drill.fight), 350); }
}
/** While a fight plays there is one thing to press. */
function skipOnly() { V.acts.replaceChildren(V.api.h('button', { 'data-key': 'bld.skip', onclick: () => { if (V.fight) V.fight.skip = true; } }, 'Skip to the end')); }
function cover() {
  const c = V.p.cover; if (!c) { V.cover.replaceChildren(); return; } const C: Any = { turret: '90,200,255', satellite: '95,150,255', scanner: '255,205,110', mines: '225,110,255', none: '255,90,70' }, sel = /^(?:gun|sat)([0-3])$/.exec(V.sel ?? '')?.[1];
  let s = '<defs>'; for (const k in C) s += `<radialGradient id="bld_${k}" gradientUnits="userSpaceOnUse" cx="800" cy="550" r="800"><stop offset=".25" stop-color="rgb(${C[k]})" stop-opacity="0"/><stop offset=".58" stop-color="rgb(${C[k]})" stop-opacity="${k === 'none' ? 0.17 : 0.28}"/><stop offset="1" stop-color="rgb(${C[k]})" stop-opacity="0"/></radialGradient>`; s += '</defs>';
  for (const { corner, by } of c) { const x = corner % 2 ? 1 : -1, y = corner > 1 ? 1 : -1, a = Math.atan2(y * 0.35, x), b = Math.atan2(y, x * 0.18), P = (t: number) => `${(800 + 800 * Math.cos(t)).toFixed()} ${(550 + 610 * Math.sin(t)).toFixed()}`; s += `<path d="M800 550L${P(a)}A800 610 0 0 ${x * y > 0 ? 1 : 0} ${P(b)}Z" fill="url(#bld_${by})" ${String(corner) === sel ? `stroke="rgb(${C[by]})" stroke-width="2" stroke-opacity=".6"` : ''}/>`; } V.cover.innerHTML = s;
}
function pick(id: string | null) { V.sel = id; ghost(null); mark(); cover(); shop(); if (id && V.root.classList.contains('thin')) V.shop.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); V.shop.scrollTop = 0; }
function mark() { for (const [id, e] of V.slots) { e.classList.toggle('on', id === V.sel); e.setAttribute('aria-pressed', String(id === V.sel)); } V.links.querySelectorAll('line').forEach((l: Any) => l.classList.toggle('on', l.dataset.l === V.sel)); }
function ghost(o: Any) { V.bob.querySelector('.ghost')?.remove(); const q = V.sel && place(V.sel); if (o?.image && q && !q.item) V.bob.insertBefore(picture(o.image, q.x, q.y, 'ghost'), V.bob.querySelector('.slot')); }

function shop() {
  const { p, api } = V, h = api.h, q = V.sel && place(V.sel), S = V.shop, keep = S.scrollTop, out: Any[] = [];
  if (!q) {
    const work = p.places.filter((x: Any) => x.item?.ready_at || x.item?.waits).sort((a: Any, b: Any) => (a.item.ready_at ?? 9e15) - (b.item.ready_at ?? 9e15)); out.push(h('h3', {}, 'Pick a place'), h('p', {}, p.hint)); const drill = p.replays?.find((x: Any) => x.practice); if (drill && !V.fight && drill.fight.at <= V.seen) out.push(h('h3', { style: 'margin-top:1rem' }, 'Last practice raid'), h('p', {}, drill.fight.words));
    if (work.length) out.push(h('h3', { style: 'margin-top:1rem' }, 'Being built'), ...work.map((x: Any) => h('button', { class: 'full', 'data-key': 'bld.w.' + x.id, style: 'text-align:left', onclick: () => pick(x.id) }, x.item.name, ': ', x.item.ready_at ? h('span', { class: 'num', 'data-until': x.item.ready_at }, api.left(x.item.ready_at)) : x.item.waits)));
  } else if (q.item) {
    const it = q.item, aims = it.buttons.filter((b: Any) => /^aim/.test(b.kind ?? '')), rest = it.buttons.filter((b: Any) => !/^aim/.test(b.kind ?? '')), press = async (b: Any) => { if (b.confirm && !await api.ask(b.confirm, b.label)) return; const at = middle(q.id); if (await api.order(b.do, b.args) && b.kind === 'danger') fx.burst(...at, 50, '255,170,90', 7); };
    out.push(h('h3', {}, q.name), h('img', { class: `big ${it.image.flip ? 'flip' : ''}`, src: it.image.thumb ?? it.image.url, alt: '' }), h('b', {}, it.name), h('p', {}, it.text), it.ready_at ? h('p', {}, 'Ready in ', h('b', { class: 'num', 'data-until': it.ready_at }, api.left(it.ready_at))) : it.waits ? h('p', {}, it.waits) : null, ...(it.notes ?? []).map((n: string) => h('p', { class: 'dim' }, n)), aims.length ? h('p', {}, 'Point the strong side:') : null, aims.length ? h('div', { class: 'aim' }, aims.map((b: Any) => h('button', { class: b.kind === 'aimed' ? 'aimed' : '', 'aria-pressed': String(b.kind === 'aimed'), 'data-key': 'bld.aim.' + b.label, onclick: () => press(b) }, b.label))) : null,
      ...rest.map((b: Any) => h('button', { class: `full ${b.kind ?? ''}`, 'data-key': `bld.b.${b.label}`, disabled: !!b.off, onclick: () => press(b) }, b.off ? `${b.label} (${b.off.toLowerCase()})` : b.label)));
  } else {
    out.push(h('h3', {}, q.name), ...(q.options.length ? q.options.map((o: Any) => h('button', { class: `part ${o.image?.flip ? 'flip' : ''}`, type: 'button', 'data-key': `bld.o.${o.id}`, 'aria-disabled': o.why_not ? 'true' : null, onmouseenter: () => ghost(o), onfocus: () => ghost(o), onmouseleave: () => ghost(null), onblur: () => ghost(null), onclick: async () => { if (o.why_not) return fx.say(o.why_not); const at = middle(q.id); ghost(null); if (await api.order(o.order, o.args)) { if (V.root.classList.contains('thin')) V.stage.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); fx.burst(...at, 40, '255,210,120', 6); } } },
      h('img', { src: o.image?.thumb ?? o.image?.url, alt: '' }), h('span', {}, h('b', {}, o.name), h('small', {}, o.text), h('small', { class: 'cost' }, `${o.cost}. ${o.time}.`), o.note ? h('small', {}, o.note + '.') : null, o.why_not ? h('small', { class: 'why' }, o.why_not) : null)))
      : [h('p', { class: 'dim' }, 'Nothing fits here yet.')]));
  }
  if (q) out.push(h('button', { class: 'full', 'data-key': 'bld.back', onclick: () => pick(null) }, 'Back')); S.replaceChildren(...out.filter(Boolean)); S.scrollTop = keep;
}

// ---- what moves
/** Shows work rising out of its outline, from the host's times. */
function tick() { for (const q of V.p.places) { if (!q.item?.ready_at) continue; const k = share(q.item), ring = V.slots.get(q.id)?.querySelector('.p'), img = V.pics.get(q.id)?.el; ring?.setAttribute('stroke-dasharray', `${k * 100} 200`); if (img?.classList.contains('work')) { const [a, b] = q.item.image.full ? [0.4, 0.66] : [0.08, 0.92]; img.querySelector('.real').style.clipPath = `inset(${(b - (b - a) * k) * 100}% 0 0 0)`; } } }
let running = false, last = 0;
function run() {
  if (running) return; running = true; const step = (t: number) => {
    if (!V?.root.isConnected) { running = false; return; } requestAnimationFrame(step); if (t - last > 200) { last = t; tick(); if (!fx.isCalm()) for (const q of V.p.places) if (q.item?.ready_at && Math.random() < 0.35) { const [x, y] = middle(q.id), r = V.slots.get(q.id).offsetWidth * 0.4; fx.burst(x + (Math.random() - 0.5) * r * 1.6, y + r * (1 - 2 * share(q.item)), 7, '255,210,120', 3); } }
    const g = V.fx.getContext('2d'), r = V.fx.width / Math.max(1, V.fx.clientWidth); if (!V.bits.length && !V.beams.length && V.glow <= 0) { if (V.dirty) { g.clearRect(0, 0, V.fx.width, V.fx.height); V.dirty = false; } return; }
    V.dirty = true; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, V.fx.clientWidth, V.fx.clientHeight); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    if (V.glow > 0) { g.fillStyle = `rgba(255,220,170,${V.glow * 0.35})`; g.fillRect(0, 0, V.fx.clientWidth, V.fx.clientHeight); V.glow -= 0.05; }
    V.beams = V.beams.filter((m: Any) => { m.l -= 0.06; if (m.l <= 0) return false; for (const [w, c] of [[m.w * 3, 0.25], [m.w, 1]]) { g.strokeStyle = `rgba(${m.c},${m.l * c})`; g.lineWidth = w; g.beginPath(); g.moveTo(m.a[0], m.a[1]); g.lineTo(m.b[0], m.b[1]); g.stroke(); } return true; });
    V.bits = V.bits.filter((b: Any) => { b.x += b.vx; b.y += b.vy; b.vx *= 0.96; b.vy *= 0.96; b.l -= 0.022; if (b.l <= 0) return false; g.fillStyle = `rgba(${b.c},${b.l})`; g.beginPath(); g.arc(b.x, b.y, b.s, 0, 7); g.fill(); return true; }); g.globalCompositeOperation = 'source-over';
  }; requestAnimationFrame(step);
}

// ---- a fight, played back from the host's record of it. Nothing here changes what happened.
type Shot = { t: number; who: string; to: string; kind: string };
export async function playFight(log: Shot[], fight: Any = {}) {
  const v = V; if (!v || v.fight) return; const here = () => V === v && v.root.isConnected; v.fight = { skip: false }; pick(null); skipOnly(); const alarm = document.body.classList.contains('red'); fx.red(true); fx.say('Raiders');
  const box = v.stage.getBoundingClientRect(), org = v.fx.getBoundingClientRect(), W = v.fx.clientWidth - (v.root.classList.contains('thin') ? 0 : v.shop.offsetWidth), H = box.height, c = fight.corner ?? Number(/^(?:gun|sat)(\d)/.exec(log.find(e => /^(gun|sat)/.test(e.to))?.to ?? 'gun0')![1]), sx = c % 2 ? 1 : -1, sy = c > 1 ? 1 : -1, size = Math.min(150, W * 0.14);
  const spot = (id: string): P2 => { const s = ships.get(id); if (s) return s.p; const e = v.slots.get(id); if (!e) { const q = v.pan.getBoundingClientRect(), k = /^gun|^sat/.test(id) ? 0.7 : 0; return [q.left - org.left + q.width * (0.5 + sx * 0.22 * k), q.top - org.top + q.height * (0.5 + sy * 0.3 * k)]; } const [x, y] = middle(id); return [x - org.left, y - org.top]; }, page = (p: P2): P2 => [p[0] + org.left, p[1] + org.top];
  const ships = new Map<string, Any>(), n = fight.wave ?? 1 + Math.max(0, ...log.flatMap(e => [e.who, e.to]).filter(x => /^r\d+$/.test(x)).map(x => Number(x.slice(1)))), G = spot('gun' + c), T = spot('sat' + c), edge: P2 = [sx < 0 ? -size : W + size, sy < 0 ? H * 0.12 : H * 0.88];
  const ship = (id: string, src: string, cls: string, p: P2, w: number) => { const e = v.api.h('img', { class: `bld-ship ${cls}`, src, alt: '', style: `width:${w}px` }), o: Any = { e, p, w, up: true, flip: 1, t: Math.random() * 9 }; v.stage.append(e); ships.set(id, o); const put = () => { if (!e.isConnected) return; e.style.transform = `translate(${o.p[0] - w / 2}px,${o.p[1] - w / 2 + (fx.isCalm() ? 0 : Math.sin(performance.now() / 420 + o.t) * 5)}px) scaleX(${o.flip})`; requestAnimationFrame(put); }; put();
    o.fly = (q: P2, ms: number) => { const a = o.p, t0 = performance.now(), me = (o.leg = {}); if (Math.abs(q[0] - a[0]) > 25) o.flip = q[0] > a[0] ? 1 : -1; const f = (t: number) => { if (o.leg !== me || !e.isConnected) return; const k = Math.min(1, Math.max(0, (t - t0) / ms)), z = 1 - (1 - k) ** 3; o.p = [a[0] + (q[0] - a[0]) * z, a[1] + (q[1] - a[1]) * z]; if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }; return o; };
  const near = (p: P2, d: number): P2 => [p[0] + (Math.random() - 0.5) * d, p[1] + (Math.random() - 0.5) * d], beam = (a: P2, b: P2, rgb: string, w: number) => v.beams.push({ a, b, c: rgb, w, l: 1 }), gone = (id: string) => v.pics.get(id)?.el.classList.add('gone');
  // A long siege can be thousands of shots. The whole record is shown in about twenty seconds, and no slower than it was written.
  const end = log.at(-1)?.t ?? 0, pace = Math.max(1, end / 20000), lead = 1500;
  for (let i = 0; i < n; i++) { const p: P2 = [Math.max(size * 0.5, Math.min(W - size * 0.5, (G[0] + T[0]) / 2 + sx * (size * 0.45 - (i % 4) * size * 0.42))), Math.max(size * 0.35, Math.min(H - size * 0.35, (G[1] + T[1]) / 2 + sy * (size * 0.75 - (i % 4) * size * 0.55)))]; ship('r' + i, v.p.raider ?? '/art/ships/ship_raider.png', 'bad', [edge[0] + sx * i * 110, edge[1] + i * 40], size).fly(p, lead + i * 160); ships.get('r' + i).home = p; } await wait(lead * 0.75);
  try {
    let t0 = performance.now(); for (const e of log) {
      const due = t0 + e.t / pace - performance.now(); if (due > 8) await wait(due); if (!here()) return; if (v.fight.skip) break; const s = ships.get(e.who); if (s?.up && s.home && e.kind !== 'launch') s.fly(near(s.home, size * 0.5), 650); const a = spot(e.who), b = spot(e.to), bad = /^r/.test(e.who);
      if (e.kind === 'launch') { const o = ship(e.who, v.p.fighter ?? '/art/ships/ship_scout_core.png', 'good', near(spot(e.to), 24), size * 0.42), i = Number(e.who.slice(1)); o.home = [G[0] - sx * (30 + i * 46), G[1] - sy * (60 - i * 34)]; o.fly(o.home, 900 + i * 150); if (i === 0) fx.say('Fighters away'); }
      else if (e.kind === 'mine') { gone(e.who); fx.flash(); fx.burst(...page(a), 150, '225,130,255', 12); fx.burst(...page(b), 60, '255,190,110', 8); fx.say('They flew into the mines'); }
      else if (e.kind === 'boom') { const o = ships.get(e.to); if (o) { beam(a, b, '255,170,90', 5); o.up = false; o.e.remove(); fx.flash(); fx.burst(...page(b), 180, '255,165,75', 14); fx.burst(...page(b), 80, '255,245,215', 8); } }
      else if (e.kind === 'lost') { beam(a, b, '255,70,60', 5); gone(e.to); fx.flash(); fx.burst(...page(b), 130, '255,150,80', 11); fx.say(/^sat/.test(e.to) ? 'Satellite lost' : `${place(e.to)?.item?.name ?? 'Something'} lost`); }
      else if (e.kind === 'shield') { const s = v.bob.querySelector('.bld-shield'); beam(a, near(G, 50), '255,70,60', 3.5); s?.classList.add('zap'); setTimeout(() => s?.classList.remove('zap'), 110); fx.burst(...page(near(G, 50)), 34, '130,255,200', 7); }
      else if (e.kind === 'hull') { const q = near(b, 60); beam(a, q, '255,70,60', 4); fx.shake(); fx.burst(...page(q), 60, '255,160,80', 10); }
      else { const q = near(b, bad ? 26 : 18); beam(a, q, bad ? '255,70,60' : /^f/.test(e.who) ? '120,220,255' : /^sat/.test(e.who) ? '120,190,255' : '255,200,110', bad ? 4 : /^gun/.test(e.who) ? 5 : 3); fx.burst(...page(q), 14, '255,190,110', 5); }
    }
    if (v.fight.skip) { for (let i = 0, k = (fight.killed ?? 0) - [...ships].filter(([id, s]) => id[0] === 'r' && !s.up).length; i < n && k > 0; i++) { const s = ships.get('r' + i); if (s?.up) { s.up = false; s.e.remove(); k--; } } } await wait(500); if (!here()) return; const left = [...ships].filter(([id, s]) => id[0] === 'r' && s.up); fx.say((fight.killed ?? 0) >= n || !left.length ? 'All of them destroyed' : fight.got_in ? (fight.held ? 'They got in, and your crew threw them out' : 'They got in') : 'They gave up'); for (const [id, s] of ships) { if (!s.up) continue; if (id[0] === 'r') s.fly(fight.got_in ? spot('ring0') : [edge[0], edge[1]], 1400); else { const bay = log.find(e => e.kind === 'launch')?.to; if (bay) s.fly(spot(bay), 1000); } } await wait(1500);
  } finally { for (const s of ships.values()) s.e.remove(); v.fight = null; if (!alarm) fx.red(false); for (const x of v.pics.values()) x.el.classList.remove('gone'); if (here()) update(v.p); }
}
