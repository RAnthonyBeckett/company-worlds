// The HUD. One renderer for every screen: the host sends plain panels, this draws them and sends orders back.
type Any = any;
const $ = (s: string, r: ParentNode = document) => r.querySelector(s) as HTMLElement;
const app = $('#app');
let F: Any = null, S: Any = null, at = { id: 'home', q: {} as Any }, lastScreen = '', lastFrame = '', skew = 0, shift = 0, cueSeen: number | null = null, urgentSeen = '', es: EventSource | null = null, busy = false, playing: null | (() => void) = null, homeSlot: Any = null;
const drafts = new Map<string, Any>(), openAsk = new Set<string>();
const mapView = { x: 0, y: 0, z: 0 };

function h(tag: string, a: Any = {}, ...kids: Any[]): Any {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(a ?? {})) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v as Any); else if (k === 'class') e.className = v as string; else if (k === 'style') e.style.cssText = v as string; else if (k === 'value') (e as Any).value = v; else e.setAttribute(k, v === true ? '' : String(v)); }
  for (const c of kids.flat(3)) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c)); return e;
}
const sv = (tag: string, a: Any = {}, ...kids: Any[]): Any => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(a)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v as Any); else if (v !== undefined && v !== null) e.setAttribute(k, String(v)); } for (const c of kids.flat()) if (c) e.append(c); return e; };
async function call(path: string, body?: Any, head: Any = {}): Promise<Any> {
  const r = await fetch(path, body === undefined ? { headers: head } : { method: 'POST', headers: { 'content-type': 'application/json', ...head }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({ error: 'The host did not answer.' }));
  if (!r.ok) { const e: Any = new Error(j.error ?? 'That did not work.'); e.status = r.status; throw e; } return j;
}
let toastTimer = 0;
function toast(m: string, bad = false) { if (!m) return; const t = $('#toast'); t.replaceChildren(h('div', { class: bad ? 'bad-news' : '' }, m)); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.replaceChildren(), Math.max(4500, m.length * 70)); }

// ---- time: everything is an end time on the host's clock; here it becomes "left" and local time
const uniNow = () => (F?.clock.paused ? F.clock.now : Date.now() + skew);
const left = (t: number) => { let s = Math.max(0, Math.round((t - uniNow()) / 1000)); if (!s) return 'now'; const d = Math.floor(s / 86400); s -= d * 86400; const hh = Math.floor(s / 3600); s -= hh * 3600; const m = Math.floor(s / 60); s -= m * 60; return d ? `${d} d ${hh} h` : hh ? `${hh} h ${m} min` : m ? `${m} min ${s} s` : `${s} s`; };
const local = (t: number) => { const d = new Date(t + shift), today = new Date(); const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === today.toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`; };
setInterval(() => { document.querySelectorAll<HTMLElement>('[data-until]').forEach(e => { const v = left(Number(e.dataset.until)); if (e.textContent !== v) e.textContent = v; }); const c = $('#clock'); if (c && F) c.textContent = dayText(); }, 1000);
const dayText = () => { const t = uniNow() - F.clock.started; return `Day ${Math.floor(t / 864e5) + 1}, ${new Date(uniNow() + shift).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${F.clock.paused ? ' (paused)' : ''}`; };

// ---- art slots: the file if there is one, else the card that says what goes there
function card(s: Any) {
  return h('div', { class: 'card' }, h('b', {}, s.name), h('span', {}, s.brief), h('dl', {}, ...[['Size', s.size], ['Length', s.length], ['Format', s.format], ['Loops', s.loop ? 'yes' : 'no'], ['File name', s.file], ['Folder', s.folder]].filter(x => x[1]).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
}
function video(s: Any, o: { loop?: boolean; done?: () => void } = {}) {
  const v = h('video', { src: s.url, playsinline: true, autoplay: true }) as HTMLVideoElement; v.muted = !(F?.settings?.sound); v.loop = !!o.loop && s.start === null;
  v.addEventListener('loadedmetadata', () => { if (s.start) v.currentTime = s.start; });
  v.addEventListener('timeupdate', () => { if (s.end && v.currentTime >= s.end) { if (o.loop) v.currentTime = s.start ?? 0; else o.done?.(); } });
  v.addEventListener('ended', () => o.done?.()); v.addEventListener('error', () => { v.replaceWith(card(s)); if (o.done) setTimeout(o.done, 1500); }); v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); return v;
}
const inside = (s: Any, o: Any = {}) => (s.kind === 'clip' && s.url ? video(s, o) : s.url || s.still ? h('img', { class: 'fill', src: s.url ?? s.still, alt: s.name }) : card(s));
/** With pick set, the picture is part of a button around it, so a click on it picks. */
function mini(layers: Any[], label: string, pick = false) {
  const list = (layers ?? []).filter(Boolean), full = list.filter(s => s.url), want = list.find(s => !s.url);
  const kids = [full.map(s => h('img', { src: s.url, alt: '' })), full.length ? null : h('span', {}, list[0]?.name ?? label)], cls = 'mini' + (full.length ? ' has' : ''), tip = want ? `${want.name}: ${want.size}, ${want.format}, ${want.folder}${want.file}` : label;
  if (pick) return h('span', { class: cls, title: tip }, ...kids);
  return h('button', { type: 'button', class: cls, title: tip, 'aria-label': `${label}. Show the picture slot.`, onclick: (e: Event) => { e.stopPropagation(); showSlots(list, label); } }, ...kids);
}
function showSlots(list: Any[], label: string) {
  const d = h('dialog', {}, h('h2', {}, label), ...list.map(s => h('div', { class: 'shape', style: `aspect-ratio:${s.width || 4}/${s.height || 3};margin:.6rem 0` }, inside(s))), list.length ? null : h('p', {}, 'Nothing to show.'), h('div', { class: 'acts' }, h('button', { onclick: () => d.close() }, 'Close'))) as HTMLDialogElement;
  d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
}
/** Plays clips over the viewscreen, one after another. Any click or key skips. Missing clips show their card briefly. */
function play(list: Any[]): Promise<void> {
  if (!list?.length || F?.settings?.clips === false) return Promise.resolve();
  return new Promise(ok => {
    playing?.(); const view = $('#view'); if (!view) return ok(); let i = 0, timer = 0; const box = h('div', { id: 'clip', role: 'button', tabindex: 0, 'aria-label': 'Clip playing. Press any key to skip.' });
    const end = () => { clearTimeout(timer); document.removeEventListener('keydown', key, true); box.remove(); playing = null; ok(); };
    const next = () => { clearTimeout(timer); if (i >= list.length) return end(); const s = list[i++], fr = h('div', { class: 'frame' + (s.signal === 'bad' ? ' bad' : '') }, inside(s, { done: next })); box.replaceChildren(fr, h('span', { class: 'skip dim' }, 'Click or press a key to skip')); timer = window.setTimeout(next, s.url ? Math.min(20000, ((s.end ? s.end - (s.start ?? 0) : 12) + 1) * 1000) : 1600); };
    const key = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); end(); }; box.addEventListener('click', end); document.addEventListener('keydown', key, true); playing = end; view.append(box); next();
  });
}
function sound(k: string) { if (!F?.settings?.sound || !F.sounds?.[k]) return; const a = new Audio(F.sounds[k]); a.volume = 0.5; a.play().catch(() => {}); }

// ---- talking to the host
async function load(open = false): Promise<void> {
  const want = JSON.stringify(at), r = await call(`/api/state?screen=${at.id}&q=${encodeURIComponent(JSON.stringify(at.q))}${open ? '&open=1' : ''}`).catch(e => { if (e.status === 401) { F = null; gate(); } else toast(e.message, true); return null; });
  if (!r || want !== JSON.stringify(at)) return; F = r.frame; S = r.screen; skew = F.clock.now - Date.now(); shift = F.clock.real - F.clock.now;
  if (!$('#hud')) shell(); if (open && r.clips.length && at.id === 'home') homeSlot = r.clips[0]; if (!homeSlot && at.id === 'home') homeSlot = r.clips[0] ?? null;
  drawFrame(); const u = F.urgent ? JSON.stringify(F.urgent) : ''; if (u && u !== urgentSeen) { urgentSeen = u; if (at.id !== F.urgent.screen) { at = { id: F.urgent.screen, q: F.urgent.q ?? {} }; sound('danger'); return load(true); } } urgentSeen = u;
  if (cueSeen === null) cueSeen = F.cue?.n ?? 0; else if (F.cue && F.cue.n !== cueSeen) { cueSeen = F.cue.n; play(F.cue.clip); }
  if (open && at.id !== 'home') { drawScreen(true); await play(r.clips); } else drawScreen(open);
}
async function open(id: string, q: Any = {}) { if (id !== at.id) { drafts.clear(); openAsk.clear(); } at = { id, q }; playing?.(); sound('open'); await load(true); }
async function order(name: string, args: Any, key = ''): Promise<boolean> {
  if (busy) return false; busy = true; const from = at; // a menu click while the order or its clip runs replaces at, and wins
  try { const r = await call('/api/order', { name, args }); sound('click'); if (key) for (const k of [...drafts.keys()]) if (k.startsWith(key)) drafts.delete(k); openAsk.clear(); if (r.msg) toast(r.msg); if (r.clip?.length && at === from) await play(r.clip); if (at === from && r.open && (r.open !== at.id || r.q)) { at = { id: r.open, q: r.q ?? {} }; drafts.clear(); } lastScreen = ''; await load(); return true; }
  catch (e: Any) { toast(e.message, true); return false; } finally { busy = false; }
}
function listen() { es?.close(); es = new EventSource('/api/events'); let t = 0; es.onmessage = () => { clearTimeout(t); t = window.setTimeout(() => { if (!busy) load(); }, 120); }; }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && F && at.id !== 'home' && !document.querySelector('dialog[open]')) open('home'); });
setInterval(() => { if (F && !document.hidden && !busy) load(); }, 20000);

// ---- the frame
function shell() { homeSlot = null; lastFrame = lastScreen = ''; app.replaceChildren(h('div', { id: 'hud' }, h('header', { id: 'top', class: 'box' }), h('nav', { id: 'left', class: 'box', 'aria-label': 'Screens' }), h('main', { id: 'view', class: 'box' }, h('div', { id: 'screen', tabindex: -1 })), h('aside', { id: 'right', class: 'box', 'aria-label': 'Alerts' }), h('footer', { id: 'bottom', class: 'box' }))); listen(); }
function applySkin(s: Any, text = 100) { const r = document.documentElement.style; for (const [k, v] of Object.entries(s.colours)) r.setProperty('--' + k, v as string); r.setProperty('--font', s.font); r.setProperty('--scale', String(text / 100)); for (const k of ['backdrop', 'panel', 'button', 'gauge']) r.setProperty('--art-' + k, s.art?.[k] ? `url("${s.art[k]}")` : 'none'); document.body.dataset.shape = s.shape; document.body.dataset.skin = s.id; }
function drawFrame() {
  const { clock, ...rest } = F, k = JSON.stringify([rest, clock.paused, at.id]); if (k === lastFrame) return; const fresh = lastFrame && F.alerts[0] && !lastFrame.includes(`"n":${F.alerts[0].n},`); lastFrame = k; if (fresh) sound(F.alerts[0].kind === 'danger' ? 'danger' : 'alert');
  applySkin(F.skin, F.settings.text); const st = (a: string, b: Any, c = '') => h('div', { class: 'stat ' + c }, h('span', {}, a), h('span', { class: 'num' }, b));
  $('#top').replaceChildren(h('div', { class: 'who' }, h('div', { class: 'avatar' }, mini([F.avatar], F.name)), h('div', {}, h('b', {}, F.name), h('span', { class: 'dim' }, `${F.title}, level ${F.level}${F.company ? ', ' + F.company : ''}`))), st('Credits', F.credits.toLocaleString('en-US')), ...(F.debt ? [st('You owe', '▼ ' + F.debt.toLocaleString('en-US'), 'debt')] : []), st('Alignment', `${F.alignment > 0 ? '+' : ''}${F.alignment}`), st('Trust', F.trust), st('Where', F.place), h('div', { class: 'stat push' }, h('span', {}, `${F.game}: ${F.universe}`), h('span', { id: 'clock', class: 'num' }, dayText())), h('button', { onclick: async () => { await call('/api/logout', {}); es?.close(); F = null; gate(); } }, 'Sign out'));
  $('#left').replaceChildren(...F.buttons.map((b: Any) => h('button', { 'aria-current': at.id === b.id ? 'page' : null, disabled: !!b.off, title: b.off ?? b.text, onclick: () => open(b.id) }, b.name, b.off ? h('span', { class: 'why' }, b.off) : null)));
  $('#right').replaceChildren(h('h3', {}, 'Alerts'), ...(F.alerts.length ? F.alerts.map((a: Any) => h('div', { class: 'alert ' + a.kind }, h('div', { class: 'tag' }, `${{ info: 'Note', good: '✓ Good', warn: '! Careful', danger: '!! Danger' }[a.kind as string]}, ${local(a.t)}`), a.text, a.ends_at ? h('div', { class: 'num' }, 'Time left: ', h('span', { 'data-until': a.ends_at }, left(a.ends_at))) : null, a.screen ? h('div', {}, h('button', { onclick: () => open(a.screen, a.q ?? {}) }, 'Open')) : null)) : [h('p', { class: 'dim' }, 'All quiet.')]));
  const g = (x: Any) => { const v = Math.round(Math.min(1, Math.max(0, x.value / (x.max || 1))) * 100), low = x.full_is_bad ? v >= 95 : v < 25; return h('div', { class: 'gauge' }, h('div', { class: 'ring', role: 'img', 'aria-label': `${x.label} ${x.text}`, style: `--v:${v};--c:var(--${low ? 'warn' : 'accent'})` }, h('span', { class: 'num' }, x.text)), `${low ? '! ' : ''}${x.label}`); };
  $('#bottom').replaceChildren(h('div', { class: 'own' }, mini(F.picture.layers, F.picture.name), h('div', { class: 'dmg' }, F.picture.damage > 0 ? `Damage ${F.picture.damage}%` : 'No damage')), h('div', { class: 'gauges' }, F.gauges.map(g)), h('div', { class: 'quick' }, F.buttons.filter((b: Any) => ({ ship: ['market', 'map', 'scan', 'missions'], planet: ['planet', 'industry', 'people', 'defence'], station: ['station', 'docking', 'modules', 'sysdef'] } as Any)[F.seat].includes(b.id)).map((b: Any, i: number) => h('button', { disabled: !!b.off, onclick: () => open(b.id) }, b.name))), localMap());
}
function localMap() { const L = F.local, R = Math.max(12, ...L.points.map((p: Any) => Math.hypot(p.x - L.x, p.y - L.y))) * 1.25; return sv('svg', { id: 'local', class: 'map', viewBox: `${L.x - R * 1.5} ${L.y - R} ${R * 3} ${R * 2}`, style: 'height:6.2rem', role: 'img', 'aria-label': 'Nearby points' }, L.points.filter((p: Any) => !p.here).map((p: Any) => sv('line', { class: 'lane', x1: L.x, y1: L.y, x2: p.x, y2: p.y })), L.points.map((p: Any) => sv('circle', { class: `pt known ${p.here ? 'here' : ''}`, cx: p.x, cy: p.y, r: R / 14, onclick: () => open('map', { sel: p.n }) })), L.points.map((p: Any) => { const t = sv('text', { x: p.x + R / 10, y: p.y - R / 14, style: `font-size:${R / 6}px` }); t.textContent = p.name ?? p.n; return t; })); }

// ---- the screen
function drawScreen(top = false) {
  const k = JSON.stringify([S, at.id === 'home' ? homeSlot?.id : '', [...openAsk]]); if (k === lastScreen && !top) return; lastScreen = k;
  const box = $('#screen'), scroll = top ? 0 : box.scrollTop, act = document.activeElement as Any, fk = act?.dataset?.key, sel = fk && act.selectionStart !== undefined ? [act.selectionStart, act.selectionEnd] : null;
  box.replaceChildren(h('header', {}, h('h2', {}, S.title), at.id === 'home' ? null : h('button', { 'aria-label': 'Close and go home', onclick: () => open('home') }, 'X')), ...(at.id === 'home' && homeSlot ? [h('div', { id: 'stage' }, inside(homeSlot, { loop: true }))] : []), ...S.panels.map((p: Any, i: number) => panel(p, `${at.id}.${i}.${p.title ?? ''}`)));
  box.scrollTop = scroll; if (fk) { const e = box.querySelector(`[data-key="${CSS.escape(fk)}"]`) as Any; if (e) { e.focus({ preventScroll: true }); try { if (sel) e.setSelectionRange(...sel); } catch { /* number fields have no caret position */ } } }
}
function redraw() { if (!F) return redrawJoin(); lastScreen = ''; drawScreen(); }
const PANELS: Record<string, (p: Any, k: string) => Any> = {
  text: p => (p.lines ?? []).map((l: string) => h('p', {}, l)),
  stats: p => [h('dl', { class: 'stats' }, p.items.map(([a, b]: Any) => h('div', {}, h('dt', {}, a), h('dd', { class: 'num' }, cell(b, ''))))), p.note ? h('p', { class: 'hint' }, p.note) : null],
  bars: p => p.items.map((b: Any) => { const v = Math.round(Math.min(1, Math.max(0, b.value / (b.max || 100))) * 100); return h('div', { class: 'bar' + (b.low ? ' low' : '') }, h('span', {}, (b.low ? '! ' : '') + b.label), h('div', { class: 'track' }, h('i', { style: `width:${v}%` })), h('span', { class: 'num' }, b.text ?? `${v}%`), b.why ? h('span', { class: 'why' }, b.why) : null); }),
  table: (p, k) => [p.rows.length ? h('div', { class: 'wide' }, h('table', {}, h('thead', {}, h('tr', {}, p.head.map((x: string) => h('th', {}, x)))), h('tbody', {}, p.rows.map((r: Any, i: number) => h('tr', {}, r.map((c: Any, j: number) => h('td', { class: typeof c === 'number' ? 'num' : '' }, cell(c, `${k}.${i}.${j}`)))))))) : h('p', { class: 'dim' }, p.empty ?? 'Nothing here.'), p.note ? h('p', { class: 'hint' }, p.note) : null],
  cards: (p, k) => (p.items.length ? h('div', { class: 'items' }, p.items.map((c: Any, i: number) => h('div', { class: 'item' }, c.pic ? h('div', { class: 'art' }, mini([c.pic], c.title)) : null, h('b', {}, c.title), c.text ? h('p', {}, c.text) : null, (c.meta ?? []).map((m: Any) => h('div', { class: 'meta' }, Array.isArray(m) ? [`${m[0]}: `, cell(m[1], '')] : m)), acts(c.actions, `${k}.${i}`)))) : h('p', { class: 'dim' }, p.empty ?? 'Nothing here.')),
  columns: (p, k) => h('div', { class: 'cols' }, p.cols.map((c: Any, i: number) => h('div', {}, panel(c, `${k}.${i}`)))),
  tabs: p => h('div', { class: 'tabs', role: 'tablist' }, p.tabs.map((t: Any) => h('button', { role: 'tab', 'aria-selected': t.id === p.on ? 'true' : 'false', onclick: () => { at = { id: at.id, q: t.q }; load(); } }, t.label))),
  form: (p, k) => form(p, k),
  pic: p => h('div', { class: 'pics' }, h('div', { class: 'big' }, mini(p.layers, p.name)), h('div', {}, h('b', {}, p.name), h('p', { class: 'dim' }, p.damage > 0 ? `Damage ${p.damage}%` : 'No damage'), (p.slots ?? []).map((s: string) => h('div', {}, '● ' + s)))),
  chat: (p, k) => [h('div', { class: 'chat', tabindex: 0 }, p.messages.map((m: Any) => h('p', {}, h('span', { class: 'dim num' }, local(m.t) + ' '), m.from ? h('b', {}, m.from + ': ') : null, m.text))), p.order ? form({ order: p.order, args: p.args, fields: [{ id: 'text', label: 'Say', type: 'text', value: '', wide: true, max_length: 500 }], submit: 'Send', clear: true }, k) : null],
  hand: p => p.hands.map((x: Any) => h('div', {}, h('p', {}, h('b', {}, x.name), x.note ? ' ' + x.note : ''), h('div', { class: 'hand' }, x.cards.map((c: string) => h('div', { class: `pc ${/[♥♦]/.test(c) ? 'red' : ''} ${c === '?' ? 'back' : ''}` }, c))))),
  slot: p => h('div', { id: 'stage' }, inside(p.slot, { loop: p.slot.loop })),
  map: p => drawMap(p),
};
function panel(p: Any, k: string): Any { if (!p) return null; return h('section', { class: 'panel' }, p.title ? h('h3', {}, p.title) : null, PANELS[p.k]?.(p, k) ?? null, acts(p.actions, k)); }
function cell(c: Any, k: string): Any {
  if (c === null || c === undefined) return ''; if (Array.isArray(c)) return acts(c, k); if (typeof c === 'number') return c.toLocaleString('en-US'); if (typeof c !== 'object') return String(c);
  if (c.until !== undefined) return h('span', { class: 'num', 'data-until': c.until }, left(c.until)); if (c.at !== undefined) return h('span', { class: 'num' }, local(c.at)); if (c.t !== undefined) return [c.t, c.sub ? h('span', { class: 'sub' }, c.sub) : null]; return '';
}
function acts(list: Any[] | undefined, k: string): Any { return list?.length ? h('div', { class: 'acts' }, list.map((a, i) => action(a, `${k}.${a.label}.${i}`))) : null; }
function action(a: Any, k: string): Any {
  if (a.open) return h('button', { onclick: () => open(a.open, a.q ?? {}) }, a.label); if (a.off) return h('button', { disabled: true, title: a.off }, `${a.label} (${a.off.toLowerCase()})`);
  const send = async (extra: Any) => { if (a.confirm && !await confirmBox(a.confirm, a.label)) return; await order(a.do, { ...a.args, ...extra }, k); };
  if (!a.fields) return h('button', { class: a.kind ?? '', onclick: () => send({}) }, a.label);
  if (!openAsk.has(k)) return h('button', { class: a.kind ?? '', 'aria-expanded': 'false', onclick: () => { openAsk.clear(); openAsk.add(k); redraw(); ($(`[data-key^="${CSS.escape(k)}"]`) as Any)?.focus(); } }, a.label + '…');
  const vals = (e: Event) => { e.preventDefault(); send(collect(a.fields, k)); };
  return h('form', { class: 'ask', onsubmit: vals }, a.fields.map((f: Any) => h('label', {}, f.label, input(f, k))), h('button', { class: 'primary', type: 'submit' }, a.label), h('button', { type: 'button', onclick: () => { openAsk.clear(); redraw(); } }, 'Not now'));
}
function confirmBox(q: string, label: string): Promise<boolean> { return new Promise(ok => { let v = false; const d = h('dialog', {}, h('p', {}, q), h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: () => { v = true; d.close(); } }, label), h('button', { onclick: () => d.close() }, 'No'))) as HTMLDialogElement; d.addEventListener('close', () => { d.remove(); ok(v); }); document.body.append(d); d.showModal(); }); }
const valOf = (f: Any, k: string) => { const d = drafts.get(`${k}.${f.id}`); return d !== undefined ? d : f.value ?? (f.type === 'select' ? f.options[0]?.[0] : f.type === 'check' ? false : ''); };
const collect = (fields: Any[], k: string) => Object.fromEntries(fields.map(f => { const v = valOf(f, k); return [f.id, f.type === 'number' || f.type === 'range' ? Number(v) : v]; }));
function input(f: Any, k: string, changed: () => void = () => {}): Any {
  const key = `${k}.${f.id}`, v = valOf(f, k), set = (x: Any) => { drafts.set(key, x); changed(); };
  if (f.type === 'select') { const s = h('select', { 'data-key': key, onchange: (e: Any) => set(e.target.value) }, f.options.map(([a, b]: Any) => h('option', { value: a, selected: String(a) === String(v) }, b))); return s; }
  if (f.type === 'check') return h('input', { type: 'checkbox', 'data-key': key, checked: !!v, onchange: (e: Any) => set(e.target.checked) });
  if (f.type === 'avatar') return h('div', { class: 'avatars' }, f.options.map((o: Any) => h('button', { type: 'button', 'aria-pressed': o.id === v ? 'true' : 'false', onclick: () => { set(o.id); redraw(); } }, h('div', { class: 'pic' }, mini([o.slot], o.name, true)), o.name)));
  if (f.type === 'range') { const out = h('span', { class: 'out num' }, `${v}${f.unit ?? ''}`); return [h('input', { type: 'range', 'data-key': key, min: f.min, max: f.max, step: f.step ?? 1, value: v, oninput: (e: Any) => { out.textContent = `${e.target.value}${f.unit ?? ''}`; set(e.target.value); } }), out]; }
  if (f.type === 'area') return h('textarea', { 'data-key': key, rows: 3, cols: 50, maxlength: f.max_length ?? 2000, oninput: (e: Any) => set(e.target.value) }, v);
  return h('input', { type: f.type, 'data-key': key, min: f.min, max: f.max, step: f.type === 'number' ? f.step ?? 1 : null, maxlength: f.max_length, style: f.wide ? 'flex:1;min-width:14rem' : '', autocomplete: 'off', value: v, oninput: (e: Any) => set(e.target.value) });
}
function form(p: Any, k: string): Any {
  const note = h('div', { class: 'hint' }); let t = 0;
  const look = () => { if (!p.preview) return; clearTimeout(t); t = window.setTimeout(async () => { const r = await call('/api/preview', { name: p.preview, args: { ...p.args, ...collect(p.fields, k) } }).catch(() => null); if (r) note.replaceChildren(...r.lines.map((l: string) => h('p', {}, l))); }, 200); };
  const send = async (e: Event) => { e.preventDefault(); if (p.confirm && !await confirmBox(p.confirm, p.submit)) return; const v = collect(p.fields, k); const ok = await order(p.order, { ...p.args, ...v }, k); if (ok && p.clear) for (const f of p.fields) drafts.delete(`${k}.${f.id}`); };
  look(); return h('form', { onsubmit: send }, p.fields.map((f: Any) => h('div', { class: 'field' }, h(f.type === 'avatar' ? 'span' : 'label', {}, f.label), input(f, k, look), f.hint ? h('span', { class: 'hint' }, f.hint) : null)), note, h('div', { class: 'acts' }, h('button', { class: 'primary', type: 'submit' }, p.submit ?? 'Save')));
}

// ---- the jump map
function drawMap(p: Any): Any {
  const P = new Map<number, Any>(p.points.map((x: Any) => [x[0], x])), xs = p.points.map((x: Any) => x[1]), ys = p.points.map((x: Any) => x[2]), x0 = Math.min(...xs) - 8, y0 = Math.min(...ys) - 8, W = Math.max(...xs) - x0 + 16, H = Math.max(...ys) - y0 + 10;
  if (!mapView.z) { const me = P.get(p.here); mapView.z = Math.min(W, 130); mapView.x = me[1]; mapView.y = me[2]; }
  const on = new Set<string>(); for (let i = 1; i < p.route.length; i++) on.add([p.route[i - 1], p.route[i]].sort((a, b) => a - b).join());
  const svg = sv('svg', { role: 'img', 'aria-label': 'Jump map. Use the number box to pick a point from the keyboard.', preserveAspectRatio: 'xMidYMid slice' }), vb = () => svg.setAttribute('viewBox', `${mapView.x - mapView.z / 2} ${mapView.y - mapView.z / 3.4} ${mapView.z} ${mapView.z / 1.7}`); vb();
  for (const [a, b] of p.lanes) { const A = P.get(a), B = P.get(b); svg.append(sv('line', { class: 'lane' + (on.has([a, b].sort((x, y) => x - y).join()) ? ' on' : ''), x1: A[1], y1: A[2], x2: B[1], y2: B[2] })); }
  let drag: Any = null, moved = false;
  for (const [n, x, y, name, kind, f] of p.points) {
    const g = sv('g', { onclick: () => { if (!moved) { at = { id: 'map', q: { ...p.query, sel: n, route: undefined, short: undefined } }; load(); } } }), big = kind && kind !== 'd';
    if (name) g.append(sv('circle', { class: 'halo', cx: x, cy: y, r: 4 })); if (f & 4) g.append(sv('circle', { class: 'hot', cx: x, cy: y, r: 3.4 })); if (n === p.sel || n === p.here) g.append(sv('circle', { class: 'ringed', cx: x, cy: y, r: 3 }));
    g.append(sv('circle', { class: `pt ${name ? 'known' : ''} ${f & 1 ? 'own' : ''} ${n === p.here ? 'here' : ''}`, cx: x, cy: y, r: big ? 2 : name ? 1.4 : 1 }), sv('circle', { cx: x, cy: y, r: 4, fill: 'transparent', style: 'cursor:pointer' }));
    if (big) { const t = sv('text', { class: 'mk', x, y: y + 0.95 }); t.textContent = kind; g.append(t); } if (name) { const t = sv('text', { x: x + 2.6, y: y - 1.6 }); t.textContent = `${n} ${name}${f & 2 ? ' ◆' : ''}${f & 8 ? ' ✕' : ''}${f & 16 ? ' ⚑' : ''}`; g.append(t); }
    svg.append(g);
  }
  const zoom = (k: number) => { mapView.z = Math.min(Math.max(W, H) * 1.6, Math.max(30, mapView.z * k)); vb(); };
  svg.addEventListener('wheel', (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87); }, { passive: false });
  svg.addEventListener('pointerdown', (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, a: mapView.x, b: mapView.y }; moved = false; });
  svg.addEventListener('pointermove', (e: PointerEvent) => { if (!drag) return; const k = mapView.z / svg.clientWidth, dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > 4) { moved = true; mapView.x = drag.a - dx * k; mapView.y = drag.b - dy * k; vb(); } });
  for (const ev of ['pointerup', 'pointerleave']) svg.addEventListener(ev, () => { drag = null; });
  const pick = h('form', { class: 'acts', onsubmit: (e: Event) => { e.preventDefault(); const n = Number(drafts.get('map.pick')); if (P.has(n)) { mapView.x = P.get(n)[1]; mapView.y = P.get(n)[2]; at = { id: 'map', q: { ...p.query, sel: n } }; lastScreen = ''; load(); } else toast('There is no point with that number.', true); } }, h('label', {}, 'Point number '), input({ id: 'pick', type: 'number', min: 1, value: p.sel ?? '' }, 'map'), h('button', {}, 'Show'));
  return [h('div', { class: 'map' }, svg, h('div', { class: 'tools' }, h('button', { 'aria-label': 'Closer', onclick: () => zoom(0.75) }, '+'), h('button', { 'aria-label': 'Further', onclick: () => zoom(1.33) }, '−'), h('button', { onclick: () => { const m = P.get(p.here); mapView.x = m[1]; mapView.y = m[2]; vb(); } }, 'Find me'))), h('p', { class: 'hint' }, 'R Republic port, I independent, J junkyard, S player station, ◆ contract, ✕ avoided, ⚑ marker, dashed ring: trouble seen'), pick];
}

// ---- joining
const J: Any = { step: 'in', name: '', password: '', avatar: 'a01', code: '', role: '', start: {} };
async function gate(err = '') {
  if (location.pathname === '/host') return hostPage(); es?.close(); cueSeen = null; urgentSeen = '';
  const I = await call('/api/start' + (J.code ? `?code=${encodeURIComponent(J.code)}` : '')).catch(() => null); if (!I) { app.replaceChildren(h('div', { id: 'gate' }, h('main', { class: 'box' }, h('h1', {}, 'The host is not answering'), h('p', {}, 'The person running this universe may have stopped it. Try again in a while.'), h('button', { onclick: () => gate() }, 'Try again')))); return; }
  applySkin(I.skin); const goto = (s: string) => { J.step = s; gate(); }, field = (id: string, label: string, type = 'text', extra: Any = {}) => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type, value: J[id], oninput: (e: Any) => { J[id] = e.target.value; }, ...extra }));
  const steps: Record<string, () => Any[]> = {
    in: () => [h('h1', {}, I.game.title), h('p', {}, I.game.tagline), h('p', { class: 'dim' }, `${I.universe}: ${I.players} ${I.players === 1 ? 'person is' : 'people are'} playing here.`), h('form', { onsubmit: async (e: Event) => { e.preventDefault(); try { await call('/api/login', { name: J.name, password: J.password }); J.password = ''; at = { id: 'home', q: {} }; load(true); } catch (x: Any) { gate(x.message); } } }, field('name', 'Name', 'text', { autocomplete: 'username' }), field('password', 'Password', 'password', { autocomplete: 'current-password' }), h('div', { class: 'acts' }, h('button', { class: 'primary' }, 'Sign in'), h('button', { type: 'button', onclick: () => goto('who') }, 'I am new here')))],
    who: () => [h('h1', {}, 'Name and picture'), h('form', { onsubmit: (e: Event) => { e.preventDefault(); if (J.name.trim().length < 2) return gate('Pick a name of 2 to 24 letters or numbers.'); if (J.password.length < 8) return gate('Pick a password of at least 8 characters.'); goto('company'); } }, field('name', 'Name', 'text', { maxlength: 24, autocomplete: 'username' }), field('password', 'New password', 'password', { autocomplete: 'new-password' }), h('p', { class: 'hint' }, 'Use one you do not use anywhere else. The host keeps only a scrambled copy.'), input({ id: 'avatar', type: 'avatar', options: I.avatars.map((a: Any) => ({ ...a })), value: J.avatar }, 'join'), h('div', { class: 'acts' }, h('button', { class: 'primary' }, 'Next'), h('button', { type: 'button', onclick: () => goto('in') }, 'Back')))],
    company: () => [h('h1', {}, 'Are you joining a company?'), h('p', {}, 'If somebody gave you an invitation code, enter it here. You can also found or join a company later.'), h('form', { onsubmit: async (e: Event) => { e.preventDefault(); if (!J.code.trim()) return gate('Enter the code, or choose No.'); const r = await call('/api/start?code=' + encodeURIComponent(J.code)); if (!r.invite) return gate('That code does not work. It may have been used or run out.'); J.role = r.invite.role; goto('confirm'); } }, field('code', 'Code', 'text', { autocomplete: 'off' }), h('div', { class: 'acts' }, h('button', { class: 'primary' }, 'Yes, use this code'), h('button', { type: 'button', onclick: () => { J.code = ''; goto('role'); } }, 'No, I am on my own'), h('button', { type: 'button', onclick: () => goto('who') }, 'Back')))],
    confirm: () => (I.invite ? [h('h1', {}, I.invite.company), h('p', {}, `This code makes you their ${I.invite.role_name}${I.invite.place ? `, at ${I.invite.place}` : ''}. Is that the right company?`), I.invite.needs_start ? h('p', { class: 'dim' }, 'You will choose your start next.') : null, h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: () => goto(I.invite.needs_start ? 'start' : 'begin') }, 'Yes, that is them'), h('button', { onclick: () => goto('company') }, 'No, go back'))] : (J.step = 'company', steps.company())),
    role: () => [h('h1', {}, 'What will you be?'), h('div', { class: 'pick' }, I.roles.map((r: Any) => h('button', { onclick: () => { J.role = r.id; J.start = {}; goto(r.seat === 'ship' ? 'begin' : 'start'); } }, h('b', {}, r.name), h('p', {}, r.text), h('p', { class: 'dim' }, `You start with: ${r.start}`)))), h('button', { onclick: () => goto('company') }, 'Back')],
    start: () => { const seat = I.roles.find((r: Any) => r.id === J.role).seat, one = (k: string, list: Any[]) => h('div', { class: 'pick' }, list.map(x => h('button', { 'aria-pressed': J.start[k] === x.id ? 'true' : 'false', disabled: !!x.off, onclick: () => { J.start[k] = x.id; gate(); } }, x.slot ? h('div', { class: 'pic' }, mini([x.slot], x.name, true)) : null, h('b', {}, x.name), h('p', {}, x.text ?? x.catch), x.off ? h('p', { class: 'dim' }, x.off) : null)));
      return [h('h1', {}, seat === 'planet' ? 'Your colony' : 'Your station'), ...(seat === 'planet' ? [one('gov', [{ id: 'republic', name: 'Republic colony', text: 'The Republic helps you and wants a monthly share of what you make.' }, { id: 'independent', name: 'Independent colony', text: 'Nobody takes a share. Less help comes when you call.' }]), h('h3', {}, 'What kind of world?'), one('type', I.planet_types)] : [one('kind', I.station_starts ?? [])]), h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: () => { if (seat === 'planet' ? !J.start.gov || !J.start.type : !J.start.kind) return gate('Pick one of each first.'); goto('begin'); } }, 'Next'), h('button', { onclick: () => goto('role') }, 'Back'))]; },
    begin: () => [h('h1', {}, 'Ready'), h('p', {}, 'Work carries on while you are away. Ten minutes a day is enough to play.'), h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: async () => { try { await call('/api/join', { name: J.name, password: J.password, avatar: drafts.get('join.avatar') ?? J.avatar, role: J.role, code: J.code, start: J.start }); J.password = ''; J.code = ''; drafts.clear(); at = { id: 'help', q: { tab: 'tutorial' } }; load(true); } catch (x: Any) { J.step = /name|password/i.test(x.message) ? 'who' : J.step; gate(x.message); } } }, 'Begin'), h('button', { onclick: () => goto('role') }, 'Back'))],
  };
  redrawJoin = () => gate(); app.replaceChildren(h('div', { id: 'gate' }, h('main', { class: 'box' }, ...steps[J.step](), err ? h('p', { class: 'err', role: 'alert' }, err) : null)));
}
let redrawJoin: () => void = () => {};

// ---- the host panel
let hostKey = sessionStorage.getItem('host-key') ?? '', hostTab = 'universe';
async function hostPage(err = '') {
  const css = await call('/api/start').catch(() => null); if (css) applySkin(css.skin); const H = hostKey ? await call('/api/host', undefined, { 'x-host-key': hostKey }).catch(e => { err = e.message; hostKey = ''; return null; }) : null;
  const shellBox = (...k: Any[]) => app.replaceChildren(h('div', { id: 'gate' }, h('main', { class: 'box' }, h('h1', {}, 'Host panel'), css ? h('p', { class: 'dim' }, css.game.title) : null, ...k, err ? h('p', { class: 'err' }, err) : null)));
  if (!H) { let v = ''; return shellBox(h('form', { onsubmit: (e: Event) => { e.preventDefault(); hostKey = v.trim(); sessionStorage.setItem('host-key', hostKey); hostPage(); } }, h('p', {}, 'The host key is in the window where the game was started.'), h('div', { class: 'field' }, h('label', { for: 'hk' }, 'Host key'), h('input', { id: 'hk', type: 'password', autocomplete: 'off', oninput: (e: Any) => { v = e.target.value; } })), h('button', { class: 'primary' }, 'Open'))); }
  const doit = async (name: string, args: Any = {}, ask = '') => { if (ask && !await confirmBox(ask, 'Yes')) return; try { const r = await call('/api/host', { name, args }, { 'x-host-key': hostKey }); toast(r.msg); hostPage(); } catch (e: Any) { toast(e.message, true); } }, T = (t: string, l: string) => h('button', { role: 'tab', 'aria-selected': hostTab === t ? 'true' : 'false', onclick: () => { hostTab = t; hostPage(); } }, l), tbl = (head: string[], rows: Any[]) => h('div', { class: 'wide' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map((c: Any) => h('td', {}, c))))))); shift = Date.now() - H.universe.now;
  const V: Record<string, () => Any[]> = {
    universe: () => [h('p', {}, `${H.universe.name}: ${H.universe.points} points, ${H.players.length} players, ${H.universe.paused ? 'paused' : 'running'}.`), h('div', { class: 'acts' }, H.universe.paused ? h('button', { class: 'primary', onclick: () => doit('resume') }, 'Start the clock') : h('button', { onclick: () => doit('pause') }, 'Pause'), h('button', { onclick: () => doit('backup') }, 'Back up now')), h('h3', {}, 'Backups'), tbl(['File', 'Size', ''], H.backups.map((b: Any) => [b.file, `${Math.round(b.size / 1024)} KB`, h('button', { onclick: () => doit('restore', { file: b.file }, `Put the universe back to ${b.file}? Everything since then is undone. The current save is kept beside it.`) }, 'Restore')])), h('h3', {}, 'Start a new universe'), (() => { const n: Any = { name: '', size: 'medium', players: 12 }; return h('form', { onsubmit: (e: Event) => { e.preventDefault(); doit('new_universe', n, 'End this universe and make a new one? The old one is backed up first.'); } }, h('div', { class: 'field' }, h('label', {}, 'Name'), h('input', { oninput: (e: Any) => { n.name = e.target.value; } })), h('div', { class: 'field' }, h('label', {}, 'Size'), h('select', { onchange: (e: Any) => { n.size = e.target.value; } }, H.sizes.map((s: string) => h('option', { value: s, selected: s === n.size }, s)))), h('div', { class: 'field' }, h('label', {}, 'Players expected'), h('input', { type: 'number', value: 12, min: 1, max: 150, oninput: (e: Any) => { n.players = Number(e.target.value); } })), h('button', {}, 'Make it')); })()],
    players: () => [tbl(['Name', 'Role', 'Last seen', 'Credits', ''], H.players.map((p: Any) => [p.name, p.role, local(p.seen), p.credits.toLocaleString(), h('button', { class: 'danger', onclick: () => doit('remove', { player: p.id }, `Remove ${p.name} from this universe?`) }, 'Remove')]))],
    numbers: () => [h('p', {}, 'Every rule number. A change takes effect at once and is kept in the save file.'), tbl(['Number', 'Value', ''], H.numbers.map((n: Any) => { let v = n.value; return [n.path, h('input', { type: 'number', step: 'any', value: n.value, 'aria-label': n.path, oninput: (e: Any) => { v = Number(e.target.value); } }), h('button', { onclick: () => doit('number', { path: n.path, value: v }) }, 'Set')]; }))],
    art: () => [h('p', {}, `${H.art.filter((a: Any) => a.filled).length} of ${H.art.length} slots filled. Drop a file with the right name in its folder and refresh.`), h('button', { onclick: () => doit('shot_list') }, 'Write the shot list again'), h('div', { class: 'items', style: 'margin-top:.8rem' }, [...H.art].sort((a, b) => b.notes.length - a.notes.length || Number(b.filled) - Number(a.filled)).map((a: Any) => h('div', { class: 'item' }, a.filled ? [h('b', {}, a.name), a.kind === 'sound' ? h('audio', { controls: true, src: a.url }) : h('div', { style: `aspect-ratio:${a.width}/${a.height}` }, a.kind === 'clip' ? h('video', { src: a.url, controls: true, preload: 'metadata' }) : h('img', { class: 'fill', src: a.url, loading: 'lazy', alt: a.name })), a.notes.length ? a.notes.map((n: string) => h('p', { class: 'err' }, n)) : h('p', { class: 'dim' }, '✓ Fits')] : h('div', { class: 'whole' }, card(a)))))],
    notes: () => [...H.notes.map((n: Any) => [h('h3', {}, n.title), n.text ? h('p', {}, n.text) : null, n.rows.length ? tbl(n.head, n.rows) : h('p', { class: 'dim' }, 'Nothing.')]), h('h3', {}, 'Faults set aside'), H.errors.length ? tbl(['When', 'Job', 'What happened'], H.errors.map((e: Any) => [local(e.t), e.kind, e.error])) : h('p', { class: 'dim' }, 'None.')],
  };
  shellBox(h('div', { class: 'tabs', role: 'tablist' }, T('universe', 'Universe'), T('players', 'Players'), T('numbers', 'Numbers'), T('art', 'Art slots'), T('notes', 'Host notes')), h('div', { style: 'margin-top:1rem' }, ...V[hostTab]().flat()));
}

if (location.pathname === '/host') hostPage(); else load(true);
