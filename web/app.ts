// The HUD. One renderer for every screen: the host sends plain panels, this draws them and sends orders back.
import { drawSystem } from './system.js';
import { effect, tune } from './sound.js';
import { drawBuild } from './build.js';
import { slotPanels } from './slots.js';
import { drawRace } from './races.js';
import { showing } from './showoff.js';
import { look, setCalm, isCalm, say, burst, red, hit, flare } from './scene.js';
type Any = any;
const $ = (s: string, r: ParentNode = document) => r.querySelector(s) as HTMLElement;
const app = $('#app');
let F: Any = null, S: Any = null, at = { id: 'home', q: {} as Any }, lastScreen = '', lastFrame = '', skew = 0, shift = 0, cueSeen: number | null = null, alertSeen: number | null = null, urgentSeen = '', es: EventSource | null = null, busy = false, playing: null | (() => void) = null, homeSlot: Any = null;
const drafts = new Map<string, Any>(), openAsk = new Set<string>();
import { ReelBalance } from './reel_balance.js';
const reels=new ReelBalance();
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
/** What an order answers takes the place of the last answer; news that comes in by itself stands beside it. */
function toast(m: string, bad = false, news = false) { if (!m) return; const t = $('#toast'), d = h('div', { class: `${bad ? 'bad-news' : ''}${news ? '' : ' said'}` }, m); if (!news) t.querySelector('.said')?.remove(); while (t.children.length > 2) t.firstChild!.remove(); t.append(d); window.setTimeout(() => d.remove(), Math.max(4500, m.length * 70)); }

// ---- time: everything is an end time on the host's clock; here it becomes "left" and local time
const uniNow = () => (F?.clock.paused ? F.clock.now : Date.now() + skew);
const left = (t: number) => { let s = Math.max(0, Math.round((t - uniNow()) / 1000)); if (!s) return 'now'; const d = Math.floor(s / 86400); s -= d * 86400; const hh = Math.floor(s / 3600); s -= hh * 3600; const m = Math.floor(s / 60); s -= m * 60; return d ? `${d} d ${hh} h` : hh ? `${hh} h ${m} min` : m ? `${m} min ${s} s` : `${s} s`; };
const local = (t: number) => { const d = new Date(t + shift), today = new Date(); const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === today.toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`; };
/** How far along something with a start and an end is, in percent. */
const along = (a: number, b: number) => Math.round(Math.min(1, Math.max(0, (uniNow() - a) / Math.max(1, b - a))) * 1000) / 10;
setInterval(() => {
  let done = false; document.querySelectorAll<HTMLElement>('[data-until]').forEach(e => { const v = left(Number(e.dataset.until)); if (e.textContent !== v) { e.textContent = v; done ||= v === 'now'; } }); if (done) for (const ms of [300, 1500]) setTimeout(() => { if (F && !busy) load(); }, ms); // work that has just run out shows its result at once
  document.querySelectorAll<HTMLElement>('[data-run]').forEach(e => { const [a, b] = e.dataset.run!.split(',').map(Number); e.style.width = along(a, b) + '%'; });
  const c = $('#clock'); if (c && F) c.textContent = dayText(); }, 1000);
const dayText = () => { const t = uniNow() - F.clock.started; return `Day ${Math.floor(t / 864e5) + 1}, ${new Date(uniNow() + shift).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${F.clock.paused ? ' (paused)' : ''}`; };

// ---- numbers that roll and bars that move: what was shown last time is where the next one starts
const EASE = 900, shown = new Map<string, { text: string; to: number; from: number; t: number }>(), widths = new Map<string, number>();
const parts = (s: string) => /^(\D*?)(-?[\d,]*\d(?:\.\d+)?)(.*)$/s.exec(s);
/** Puts text in e. When only its first number changed since key was last drawn, the number rolls there, green up and amber down. */
function roll(e: HTMLElement, key: string, text: string) {
  const p = parts(text), was = shown.get(key), now = performance.now(), to = p ? Number(p[2].replace(/,/g, '')) : NaN, rolling = was && now - was.t < EASE; e.textContent = text;
  if (!was || !p || isNaN(to)) { shown.set(key, { text, to, from: to, t: 0 }); return e; }
  if (was.to !== to) { const from = rolling ? was.from + (was.to - was.from) * (1 - (1 - (now - was.t) / EASE) ** 3) : was.to; shown.set(key, { text, to, from, t: now }); } else was.text = text;
  const v = shown.get(key)!; if (isCalm() || isNaN(v.from) || now - v.t >= EASE || v.from === v.to) return e;
  const dot = /\.(\d+)/.exec(p[2])?.[1].length ?? 0, sign = p[1].endsWith('+') ? p[1].slice(0, -1) : p[1], plus = p[1].endsWith('+'), step = (t: number) => { const q = Math.min(1, (t - v.t) / EASE), x = v.from + (v.to - v.from) * (1 - (1 - q) ** 3); if (q >= 1) { e.textContent = text; e.classList.remove('up', 'down'); return; } if (shown.get(key) !== v) return; e.textContent = `${sign}${plus && x > 0 ? '+' : ''}${x.toLocaleString('en-US', { minimumFractionDigits: dot, maximumFractionDigits: dot })}${p[3]}`; requestAnimationFrame(step); };
  e.classList.add(v.to > v.from ? 'up' : 'down'); step(now); return e;
}
/** Once a bar or dial is on the page: from where it stood to where it stands now. */
function settle(root: Element) {
  const go: (() => void)[] = []; root.querySelectorAll<HTMLElement>('[data-w]').forEach(e => { const k = e.dataset.w!, to = Number(e.dataset.v), was = widths.get(k) ?? 0, put = (v: number) => (e.dataset.dial ? e.style.setProperty('--v', String(v)) : (e.style.width = v + '%')); widths.set(k, to); e.style.setProperty('--at', `-${Math.round(performance.now()) % 60000}ms`); if (was !== to && !isCalm()) { put(was); go.push(() => put(to)); } else put(to); });
  if (go.length) { void (root as HTMLElement).offsetWidth; go.forEach(f => f()); }
}

// ---- tips: what a word means and what moves it, on hover, on focus and on a tap
type Tip = { title: string; text: string }; let TIPS: Record<string, Any> = {}; const byLabel = new Map<string, Any>(); let tipFor: Any = null, tipT = 0;
const tipBox = h('div', { id: 'tip', role: 'tooltip' }); document.body.append(tipBox);
const tipsIn = fetch('/tips.json').then(r => r.json()).then(j => { TIPS = j.tips; for (const t of Object.values<Any>(TIPS)) for (const l of t.labels ?? []) for (const where of [...(t.screens ?? []), ...(t.seats ?? []), ...(t.screens || t.seats ? [] : ['*'])]) byLabel.set(`${where}|${l.toLowerCase()}`, t); }).catch(() => {});
/** A label's own tip if it names one, else the one written for that word on this screen, in this seat, or anywhere. */
function tipOf(label: Any, own?: Any): Tip | null { if (own) return typeof own === 'string' ? TIPS[own] ?? { title: String(label), text: own } : own; const l = String(label ?? '').replace(/^[!▼\s]+/, '').toLowerCase(); return byLabel.get(`${at.id}|${l}`) ?? byLabel.get(`${F?.seat}|${l}`) ?? byLabel.get(`*|${l}`) ?? null; }
/** Makes e explain itself. */
function tipped(e: Any, label: Any, own?: Any, key = '') { const t = tipOf(label, own); if (!t) return e; e.tip = t; e.classList.add('tipped'); if (!/^(BUTTON|INPUT|SELECT|A)$/.test(e.tagName)) e.setAttribute('tabindex', '0'); e.setAttribute('aria-describedby', 'tip'); if (!e.dataset.key) e.dataset.key = `tip.${key || at.id}.${label}`; return e; }
function showTip(e: Any) { const t = e.tip as Tip; tipFor = e; tipBox.replaceChildren(h('b', {}, t.title), h('span', {}, t.text)); tipBox.style.left = '0'; const r = e.getBoundingClientRect(), H = tipBox.offsetHeight, W = tipBox.offsetWidth; const beside = !!e.closest('#left') && innerWidth > 900; tipBox.style.left = (beside ? r.right + 12 : Math.max(8, Math.min(innerWidth - W - 8, r.left))) + 'px'; tipBox.style.top = (beside ? Math.min(r.top, innerHeight - H - 8) : r.bottom + H + 14 < innerHeight ? r.bottom + 9 : Math.max(8, r.top - H - 9)) + 'px'; tipBox.classList.add('on'); }
function hideTip() { clearTimeout(tipT); tipFor = null; tipBox.classList.remove('on'); }
const tipAt = (e: Event): Any => { let n = e.target as Any; while (n && n !== document.body) { if (n.tip) return n; n = n.parentElement; } return null; };
document.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const n = tipAt(e); if (n === tipFor) return; hideTip(); if (n) tipT = window.setTimeout(() => showTip(n), n.tagName === 'BUTTON' ? 700 : 250); });
document.addEventListener('focusin', e => { const n = tipAt(e); if (n && (e.target as HTMLElement).matches(':focus-visible')) showTip(n); else hideTip(); });
document.addEventListener('click', e => { const n = tipAt(e); clearTimeout(tipT); if (n && !n.closest('button')) showTip(n); else hideTip(); });
document.addEventListener('scroll', () => { if (tipFor) hideTip(); }, true);
/** After a redraw the word under the tip is a new element: keep the tip on it, or put it away. */
function keepTip() { if (!tipFor || tipFor.isConnected) return; const k = tipFor.dataset.key, n = k && document.querySelector(`[data-key="${CSS.escape(k)}"]`) as Any; if (n?.tip) showTip(n); else hideTip(); }

// ---- calm: less movement, kept for each player in this browser
const calmKey = () => 'calm:' + (F?.name ?? ''), stored = () => { try { return localStorage.getItem(calmKey()); } catch { return null; } };
const wantsCalm = () => { const v = stored(); return v === null ? matchMedia('(prefers-reduced-motion: reduce)').matches : v === '1'; };
function pickCalm(on: boolean) { try { localStorage.setItem(calmKey(), on ? '1' : '0'); } catch { /* private window: it lasts until the page closes */ } setCalm(on); toast(on ? 'Calm is on. Things stay still.' : 'Calm is off.'); redraw(); }

// ---- the console feels what happens: the last frame against this one
let before: Any = null;
const mid = (sel: string): [number, number] => { const r = $(sel)?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2] : [innerWidth / 2, 60]; };
/** Trouble that is still running: a fight, or any danger with a clock on it. A friend calling for help is not your own trouble. */
const threatened = () => !!F.urgent?.q?.pinned || ['battle', 'ground'].includes(F.urgent?.screen) || F.alerts.some((a: Any) => a.kind === 'danger' && a.ends_at > uniNow() && !String(a.key ?? '').startsWith('call-'));
const strength = (f: Any) => Object.fromEntries((f.gauges ?? []).filter((g: Any) => ['Shields', 'Hull'].includes(g.label)).map((g: Any) => [g.label, g.value / (g.max || 1)]));
function react(fresh: Any[]) {
  const was = before, now = { name: F.name, credits: reels.show(F.credits), level: F.level, seat: F.seat, thing: F.picture.name, strength: strength(F), threat: threatened() }; before = now;
  if (!was || was.name !== now.name) { red(now.threat); return; }
  const hurt = was.seat === now.seat && was.thing === now.thing && Object.entries(now.strength).some(([k, v]) => (v as number) < (was.strength[k] ?? 0) - 0.004), bad = fresh.find(a => a.kind === 'danger'), done = fresh.find(a => a.kind === 'good' && /\b(finished|done|now tier)\b/i.test(a.text)), short = (s: string) => s.split(/[.:](?:\s|$)/)[0].slice(0, 70);
  if (hurt) hit(); if (now.threat) red(true); else if (was.threat) red(false); else if (hurt || bad) red(true, 6);
  if (now.level > was.level) { flare(); say(`Level ${now.level}`); } else if (now.threat && !was.threat) say(fresh.some(a => a.kind === 'danger' && /attack/i.test(a.text)) ? 'Under attack' : 'Battle stations'); else if (hurt) say('We are hit'); else if (bad) say(short(bad.text)); else if (done) { say(short(done.text)); burst(innerWidth / 2, innerHeight * .24, 70, '150,255,190', 7); }
  if (now.credits > was.credits) burst(...mid('#credits'), 40, '150,255,190', 5);
}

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
/** Where one piece of a station sits in its small picture. The hull is drawn on a sheet 16 wide and 11 high, z percent as wide as the frame. */
const piece = (s: Any) => { const high = s.z * 11 / 16, [x, y, w] = s.spot ?? [0.5, 0.5, 1], size = s.spot ? s.z * 0.124 * w : s.z; return `inset:auto;left:${50 + (x - 0.5) * s.z - size / 2}%;top:${50 + (y - 0.5) * high - (s.spot ? size : high) / 2}%;width:${size}%;height:${s.spot ? size : high}%;${s.flip ? 'transform:scaleX(-1)' : ''}`; };
/** With pick set, the picture is part of a button around it, so a click on it picks. */
function mini(layers: Any[], label: string, pick = false) {
  const list = (layers ?? []).filter(Boolean), full = list.filter(s => s.url), want = list.find(s => !s.url);
  const kids = [full.map(s => h('img', { src: s.url, alt: '', style: s.z ? piece(s) : '' })), full.length ? null : h('span', {}, list[0]?.name ?? label)], cls = 'mini' + (full.length ? ' has' : ''), tip = want ? `${want.name}: ${want.size}, ${want.format}, ${want.folder}${want.file}` : label;
  if (pick) return h('span', { class: cls, title: tip }, ...kids);
  return h('button', { type: 'button', class: cls, title: tip, 'aria-label': `${label}. Show the picture slot.`, onclick: (e: Event) => { e.stopPropagation(); showSlots(list, label); } }, ...kids);
}
function showSlots(list: Any[], label: string) {
  const d = h('dialog', {}, h('h2', {}, label), list[0]?.z ? h('div', { style: 'width:min(34rem,80vw);aspect-ratio:1' }, mini(list, label, true)) : list.map(s => h('div', { class: 'shape', style: `aspect-ratio:${s.width || 4}/${s.height || 3};margin:.6rem 0` }, inside(s))), list.length ? null : h('p', {}, 'Nothing to show.'), h('div', { class: 'acts' }, h('button', { onclick: () => d.close() }, 'Close'))) as HTMLDialogElement;
  d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
}
/** Plays clips over the viewscreen, one after another. Any click or key skips. Missing clips show their card briefly. */
function play(list: Any[]): Promise<void> {
  if (!list?.length || F?.settings?.clips === false) return Promise.resolve();
  return new Promise(ok => {
    playing?.(); const view = $('#view'); if (!view) return ok(); let i = 0, timer = 0; const box = h('div', { id: 'clip', role: 'button', tabindex: 0, 'aria-label': 'Clip playing. Press any key to skip.' });
    const end = () => { clearTimeout(timer); document.removeEventListener('keydown', key, true); box.remove(); playing = null; ok(); };
    const next = () => { clearTimeout(timer); if (i >= list.length) return end(); const s = list[i++], fr = h('div', { class: 'frame' + (s.signal === 'bad' ? ' bad' : '') }, inside(s, { done: next })); if (/^jump_/.test(s.id)) sound('jump'); else if (/^(fight|boom)_/.test(s.id)) sound('hit'); box.replaceChildren(fr, h('span', { class: 'skip dim' }, 'Click or press a key to skip')); timer = window.setTimeout(next, s.url ? Math.min(20000, ((s.end ? s.end - (s.start ?? 0) : 12) + 1) * 1000) : 1600); };
    const key = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); end(); }; box.addEventListener('click', end); document.addEventListener('keydown', key, true); playing = end; view.append(box); next();
  });
}
export function sound(k: string) { if (F?.settings?.sound) effect(F.sounds?.[k]); }
/** The casino has music: one tune for the tables, one for the lounge and bar, one for the races. */
let raceHeard = 0;
const music = () => tune(F?.settings?.sound && at.id === 'casino' ? F.sounds?.['music_' + (['lounge', 'bar', 'backroom'].includes(at.q.tab) ? 'lounge' : at.q.tab === 'races' ? 'races' : 'casino')] ?? null : null, F?.settings?.music ?? 40);

// ---- talking to the host
async function load(open = false): Promise<void> {
  const want = JSON.stringify(at), r = await call(`/api/state?screen=${at.id}&q=${encodeURIComponent(JSON.stringify(at.q))}${open ? '&open=1' : ''}`).catch(e => { if (e.status === 401) { F = null; gate(); } else toast(e.message, true); return null; });
  if (!r || want !== JSON.stringify(at)) return;
  reels.update(S,r.screen,F,r.frame);
  const notice=r.frame.soundNotice;
  if(F&&notice&&notice.n!==F.soundNotice?.n)sound(notice.key);
  F = r.frame; S = r.screen; skew = F.clock.now - Date.now(); shift = F.clock.real - F.clock.now;
  if (!$('#hud')) shell(); if (open && r.clips.length && at.id === 'home') homeSlot = r.clips[0]; if (!homeSlot && at.id === 'home') homeSlot = r.clips[0] ?? null;
  if (isCalm() !== wantsCalm()) setCalm(wantsCalm()); look(S.panels.some((p: Any) => p?.k === 'build' && p.scene === 'planet') ? { ...F.outside, planet: null } : F.outside ?? {}); await tipsIn; drawFrame(); music(); const u = F.urgent ? JSON.stringify(F.urgent) : ''; if(F.urgent?.q?.pinned){
    playing?.();
    if(at.id!=='event'||at.q.id!==F.urgent.q.id){at={id:'event',q:F.urgent.q};return load(true);}
    if(urgentSeen!==u) $('#screen').scrollTop=0;
    open=false;
  }
  if (u && u !== urgentSeen) { urgentSeen = u; if (at.id !== F.urgent.screen) { at = { id: F.urgent.screen, q: F.urgent.q ?? {} }; sound('danger'); return load(true); } } urgentSeen = u;
  const first = alertSeen === null, fresh = F.alerts.filter((a: Any) => a.n > (alertSeen ?? 0)); alertSeen = Math.max(alertSeen ?? 0, ...F.alerts.map((a: Any) => a.n ?? 0)); react(first ? [] : fresh); if (!first) for (const a of fresh.filter((a: Any) => a.kind === 'good').slice(0, 2).reverse()) toast(a.text, false, true);
  if (F.urgent?.q?.pinned) cueSeen=F.cue?.n??0;
  else if (cueSeen === null) cueSeen = F.cue?.n ?? 0; else if (F.cue && F.cue.n !== cueSeen) { cueSeen = F.cue.n; play(F.cue.clip); }
  if (open && at.id !== 'home') { drawScreen(true); if (!at.q.list && !S.panels.some((p: Any) => p?.k === 'build')) await play(r.clips); } else drawScreen(open); // the build picture is not covered by a clip
}
async function open(id: string, q: Any = {}) { if (id !== at.id) { drafts.clear(); openAsk.clear(); } at = { id, q }; playing?.(); sound('open'); await load(true); }
async function order(name: string, args: Any, key = '', quiet = false): Promise<boolean> {
  if (busy) return false; busy = true; const from = at, had = F.credits; // a menu click while the order or its clip runs replaces at, and wins
  try { const r = await call('/api/order', { name, args }); sound(name==='site_build'?'placement':['commission_watch','watch_order'].includes(name)?'fleet_order':'click'); if(name==='hud_reset'||name==='hud_colour'||name==='hud_layout') drafts.clear(); if (key) for (const k of [...drafts.keys()]) if (k.startsWith(key)) drafts.delete(k); openAsk.clear(); if (r.msg && name !== 'drill') toast(r.msg); if (r.clip?.length && !quiet && at === from) await play(r.clip); if (at === from && r.open && (r.open !== at.id || r.q)) { at = { id: r.open, q: r.q ?? {} }; drafts.clear(); } lastScreen = ''; await load(); if (F && from.id === 'casino' && name !== 'spin' && F.credits !== had) sound(F.credits > had ? 'win' : 'chips'); return true; }
  catch (e: Any) { toast(e.message, true); return false; } finally { busy = false; }
}
function listen() { es?.close(); es = new EventSource('/api/events'); let t = 0; es.onmessage = () => { clearTimeout(t); t = window.setTimeout(() => { if (!busy) load(); }, 120); }; }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && tipFor) hideTip(); else if (e.key === 'Escape' && F && at.id !== 'home' && !document.querySelector('dialog[open]')) open('home'); });
setInterval(() => { if (F && !document.hidden && !busy) load(); }, 20000);

// ---- the frame
function shell() { homeSlot = null; lastFrame = lastScreen = ''; app.replaceChildren(h('div', { id: 'hud' }, h('header', { id: 'top', class: 'box' }), h('nav', { id: 'left', class: 'box', 'aria-label': 'Screens' }), h('main', { id: 'view', class: 'box' }, h('div', { id: 'screen', tabindex: -1 })), h('aside', { id: 'right', class: 'box', 'aria-label': 'Alerts' }), h('footer', { id: 'bottom', class: 'box' }))); listen(); }
function applySkin(s: Any, text = 100) { const r = document.documentElement.style; for (const [k, v] of Object.entries(s.colours)) r.setProperty('--' + k, v as string); r.setProperty('--font', s.font); r.setProperty('--scale', String(text / 100)); for (const k of ['backdrop', 'panel', 'button', 'gauge']) r.setProperty('--art-' + k, s.art?.[k] ? `url("${s.art[k]}")` : 'none'); document.body.dataset.shape = s.shape; document.body.dataset.skin = s.id; }
function drawFrame() {
  const { clock, ...rest } = F, k = JSON.stringify([rest, clock.paused, at.id]); if (k === lastFrame) return; const fresh = lastFrame && F.alerts[0] && !lastFrame.includes(`"n":${F.alerts[0].n},`); lastFrame = k; if (fresh) sound(F.alerts[0].kind === 'danger' ? 'danger' : 'alert');
  applySkin(F.skin, F.settings.text);
  const hud=$('#hud');hud.classList.toggle('swapSides',!!F.layout?.swap);
  hud.style.setProperty('--menuWidth',(F.layout?.left??13.6)+'rem');hud.style.setProperty('--alertWidth',(F.layout?.right??16.5)+'rem'); const held = (document.activeElement as Any)?.closest?.('#top,#left,#right,#bottom') ? (document.activeElement as Any).dataset.key : null, st = (a: string, b: Any, c = '', id: Any = null) => tipped(h('div', { class: 'stat ' + c }, h('span', {}, a), roll(h('span', { class: 'num', id }), `top.${a}`, String(b))), a, null, 'top');
  $('#top').replaceChildren(h('div', { class: 'who' }, h('div', { class: 'avatar scope' }, mini([F.avatar], F.name)), h('div', {}, h('b', {}, F.name), h('span', { class: 'dim' }, `${F.title}${F.company ? ', ' + F.company : ''}`, F.logo ? h('img', { class: 'crest', src: F.logo, alt: `${F.company} logo` }) : null))), st('Credits', (reels.show(F.credits)).toLocaleString('en-US'), '', 'credits'), ...(F.debt ? [st('You owe', '▼ ' + F.debt.toLocaleString('en-US'), 'debt')] : []), st('Alignment', `${F.alignment > 0 ? '+' : ''}${F.alignment}`), st('Trust', F.trust), tipped(h('div', { class: 'stat lv' }, h('span', {}, `Level ${F.level}`), h('div', { class: 'track' }, h('i', { 'data-w': `climb.${F.level}`, 'data-v': Math.round(F.climb.value / F.climb.max * 100) }))), 'Level', null, 'top'), tipped(h('div', { class: 'stat' }, h('span', {}, 'Where'), h('span', {}, F.place)), 'Where', null, 'top'), h('div', { class: 'stat push' }, h('span', {}, `${F.game}: ${F.universe}`), h('span', { id: 'clock', class: 'num' }, dayText())), h('button', { 'data-key': 'top.sound', 'aria-pressed': F.settings.sound ? 'true' : 'false', onclick: () => order('settings', { sound: !F.settings.sound }) }, F.settings.sound ? 'Sound on' : 'Sound off'), h('button', { onclick: async () => { await call('/api/logout', {}); es?.close(); F = null; gate(); } }, 'Sign out'));
  $('#left').replaceChildren(...F.buttons.map((b: Any) => h('button', { 'aria-current': at.id === b.id ? 'page' : null, 'data-key': 'nav.' + b.id, disabled: !!b.off, title: b.off ?? null, onclick: () => open(b.id) }, b.name, b.off ? h('span', { class: 'why' }, b.off) : null)));
  if(!F.buttons.some((b:Any)=>b.id==='help'))$('#left').append(h('button',{class:'hudDoor',onclick:()=>open('hud')},F.hudName));
  F.buttons.forEach((b: Any, i: number) => { if(b.id==='help'&&at.id==='hud')$('#left').children[i].classList.add('hudDoor'); if (!b.off) tipped($('#left').children[i], b.name, { title: b.name, text: b.text }, 'nav'); });
  $('#right').replaceChildren(h('h3', {}, 'Alerts'), ...(F.alerts.length ? F.alerts.map((a: Any) => h('div', { class: 'alert ' + a.kind }, h('div', { class: 'tag' }, `${{ info: 'Note', good: '✓ Good', warn: '! Careful', danger: '!! Danger' }[a.kind as string]}, ${local(a.t)}`), a.text, a.ends_at ? h('div', { class: 'num' }, 'Time left: ', h('span', { 'data-until': a.ends_at }, left(a.ends_at))) : null, a.screen ? h('div', {}, h('button', { onclick: () => open(a.screen, a.q ?? {}) }, 'Open')) : null)) : [h('p', { class: 'dim' }, 'All quiet.')]));
  const g = (x: Any) => { const v = Math.round(Math.min(1, Math.max(0, x.value / (x.max || 1))) * 100), low = x.full_is_bad ? v >= 95 : v < 25; const text = h('span', { class: 'num' }); roll(text, `gauge.${x.label}`, String(x.text)); return tipped(h('div', { class: 'gauge' + (low ? ' low' : '') }, h('div', { class: 'ring', role: 'img', 'aria-label': `${x.label} ${x.text}`, 'data-w': `gauge.${F.seat}.${x.label}`, 'data-v': v, 'data-dial': 1 }, sv('svg', { viewBox: '0 0 78 78' }, sv('circle', { class: 'tick', cx: 39, cy: 39, r: 38 }), sv('circle', { class: 'back', cx: 39, cy: 39, r: 32 }), sv('circle', { class: 'val', cx: 39, cy: 39, r: 32, pathLength: 100 })), text), `${low ? '! ' : ''}${x.label}`), x.label, x.tip, 'gauge'); };
  $('#bottom').replaceChildren(h('div', { class: 'own' }, mini(F.picture.layers, F.picture.name), h('div', { class: 'dmg' }, F.picture.damage > 0 ? `Damage ${F.picture.damage}%` : 'No damage')), h('div', { class: 'gauges' }, F.gauges.map(g)), h('div', { class: 'quick' }, F.quick.map((b: Any, i: number) => h('button', { disabled: !!b.off, onclick: () => open(b.id) }, b.name))), localMap());
  settle($('#top')); settle($('#bottom')); if (held) (document.querySelector(`[data-key="${CSS.escape(held)}"]`) as Any)?.focus({ preventScroll: true }); keepTip();
}
function localMap() { const L = F.local, R = Math.max(12, ...L.points.map((p: Any) => Math.hypot(p.x - L.x, p.y - L.y))) * 1.25; return sv('svg', { id: 'local', class: 'map', viewBox: `${L.x - R * 1.5} ${L.y - R} ${R * 3} ${R * 2}`, style: 'height:6.2rem', role: 'img', 'aria-label': 'Nearby points' }, L.points.filter((p: Any) => !p.here).map((p: Any) => sv('line', { class: 'lane', x1: L.x, y1: L.y, x2: p.x, y2: p.y })), L.points.map((p: Any) => sv('circle', { class: `pt known ${p.here ? 'here' : ''}`, cx: p.x, cy: p.y, r: R / 14, onclick: () => open('map', { sel: p.n }) })), L.points.map((p: Any) => { const t = sv('text', { x: p.x + R / 10, y: p.y - R / 14, style: `font-size:${R / 6}px` }); t.textContent = p.name ?? p.n; return t; })); }

// Home bearing scale. Its reference marks carry no contact or route information.
function bearingScale() {
  const ticks = Array.from({length:120},(_,i) =>
    sv('path',{transform:'rotate('+i*3+')',d:'M0 -185v'+(i%10===0?16:i%5===0?10:5)}));
  const labels = Array.from({length:12},(_,i) =>
    sv('text',{transform:'rotate('+i*30+') translate(0 -198) rotate('+(-i*30)+')'},String(i*30).padStart(3,'0')));
  return sv('svg', {class:'bearing',viewBox:'-390 -218 780 436','aria-hidden':true},
    sv('g',{fill:'none',stroke:'currentColor'},
      sv('circle',{r:186}),sv('circle',{r:164,opacity:.5}),ticks,
      sv('ellipse',{rx:328,ry:85,transform:'rotate(-18)',opacity:.68}),
      sv('path',{d:'M-367 0H-154M154 0H367M0 -154V-28M0 28V154',opacity:.65,'stroke-dasharray':'2 5'}),
      sv('circle',{r:30,'stroke-dasharray':'2 4'}),
      sv('path',{d:'M-44 0h33M11 0h33M0 -17v10M0 7v10M-8 -159L0 -147 8 -159Z','stroke-width':2})),
    sv('circle',{cx:273,cy:-126,r:4,fill:'currentColor'}),labels);
}
// ---- the screen
let freshT = 0;
const calmPanel = () => h('section', { class: 'panel' }, h('h3', {}, 'Movement'), h('div', { class: 'field' }, h('label', { for: 'calm' }, 'Calm'), h('input', { id: 'calm', type: 'checkbox', 'data-key': 'calm', checked: isCalm(), onchange: (e: Any) => pickCalm(e.target.checked) }), h('span', { class: 'hint' }, 'Stops the shaking, sparks, sweeps and the moving sky. Kept in this browser, for you only.')));
function drawScreen(top = false) {
  const k = JSON.stringify([S, at.id === 'home' ? homeSlot?.id : '', [...openAsk]]); if (k === lastScreen && !top) return; lastScreen = k;
  const box = $('#screen'), scroll = top ? 0 : box.scrollTop, act = document.activeElement as Any, fk = act?.dataset?.key, sel = fk && act.selectionStart !== undefined ? [act.selectionStart, act.selectionEnd] : null;
  const draw = (first: boolean) => S.panels.map((p: Any, i: number) => (!!p?.first === first ? panel(p, `${at.id}.${i}.${p?.title ?? ''}`, true) : null)).filter(Boolean);
  const kept = at.id === 'home' && homeSlot ? box.querySelector(`#stage[data-slot="${CSS.escape(homeSlot.id)}"]`) as Any : null; // the clip keeps running while the numbers change
  box.classList.toggle('bridgeHome',at.id==='home');
  box.replaceChildren(h('header', {}, h('h2', {}, S.title), at.id === 'home' ? null : h('button', { 'aria-label': 'Close and go home', onclick: () => open('home') }, 'X')), ...(at.id === 'home' ? [kept ?? h('div', { id: 'stage', 'data-slot': homeSlot?.id },
    homeSlot && (homeSlot.url || homeSlot.still) ? inside(homeSlot, { loop: true }) : null,
    bearingScale(),h('button', {class:'boardDoor','data-key':'boardDoor',onclick:()=>open('system')}, S.boardTitle))] : []), ...draw(true), ...draw(false));
  const chart=box.querySelector('.k-system');
  if(chart){
    const details=h('div',{class:'siteDesk'},Array.from(box.querySelectorAll(':scope > .panel:not(.k-system)')));
    box.append(h('div',{class:'systemLayout'},chart,details),chart.querySelector('.siteList')!);
  }
  if (at.id === 'help' && at.q.tab === 'settings') box.querySelector('.panel.k-form')?.after(calmPanel());
  if (top) { box.classList.remove('fresh'); void box.offsetWidth; box.classList.add('fresh'); clearTimeout(freshT); freshT = window.setTimeout(() => box.classList.remove('fresh'), 1100); } settle(box); keepTip();
  kept?.querySelector('video')?.play().catch(() => {});
  box.scrollTop = scroll; if (fk) { const e = box.querySelector(`[data-key="${CSS.escape(fk)}"]`) as Any; if (e) { e.focus({ preventScroll: true }); try { if (sel) e.setSelectionRange(...sel); } catch { /* number fields have no caret position */ } } }
}
function redraw() { if (!F) return redrawJoin(); lastScreen = ''; drawScreen(); }
const PANELS: Record<string, (p: Any, k: string) => Any> = {
  signal: p => h('div',{class:'transmission'},h('div',{class:'pic scope'},mini([p.face].filter(Boolean),p.name,true)),
    h('div',{},h('strong',{},p.name),p.lines.map((l:string)=>h('p',{},l)))),
  text: p => (p.lines ?? []).map((l: string) => h('p', {}, l)),
  stats: (p, k) => [h('dl', { class: 'stats' }, p.items.map(([a, b, tip]: Any) => tipped(h('div', {}, h('dt', {}, a), typeof b === 'string' || typeof b === 'number' ? roll(h('dd', { class: 'num' }), `${k}.${a}`, typeof b === 'number' ? b.toLocaleString('en-US') : b) : h('dd', { class: 'num' }, cell(b, ''))), a, tip, k))), p.note ? h('p', { class: 'hint' }, p.note) : null],
  bars: (p, k) => p.items.map((b: Any) => {
    const v = b.run ? along(b.run[0], b.run[1]) : Math.round(Math.min(1, Math.max(0, b.value / (b.max || 100))) * 100), text = b.text === undefined ? `${v}%` : b.text;
    return tipped(h('div', { class: 'bar' + (b.low ? ' low' : '') }, h('span', {}, (b.low ? '! ' : '') + b.label), h('div', { class: 'track' }, h('i', { 'data-w': `${k}.${b.label}`, 'data-v': v, 'data-run': b.run?.join() })), typeof text === 'string' && !b.run ? roll(h('span', { class: 'num' }), `${k}.bar.${b.label}`, text) : h('span', { class: 'num' }, cell(text, '')), b.why ? h('span', { class: 'why' }, b.why) : null), b.label, b.tip, k);
  }).concat(p.note ? h('p', { class: 'hint' }, p.note) : []),
  table: (p, k) => [p.rows.length ? h('div', { class: 'wide' }, h('table', {}, h('thead', {}, h('tr', {}, p.head.map((x: Any) => { const t = typeof x === 'object' && x ? x : { t: x }; return h('th', {}, t.t ? tipped(h('span', {}, t.t), t.t, t.tip, k) : ''); }))), h('tbody', {}, p.rows.map((r: Any, i: number) => h('tr', {}, r.map((c: Any, j: number) => h('td', { class: typeof c === 'number' ? 'num' : '' }, cell(c, `${k}.${i}.${j}`)))))))) : h('p', { class: 'dim' }, p.empty ?? 'Nothing here.'), p.note ? h('p', { class: 'hint' }, p.note) : null],
  cards: (p, k) => (p.items.length ? h('div', { class: 'items' }, p.items.map((c: Any, i: number) => h('div', { class: 'item' }, c.pic ? h('div', { class: 'art' }, mini([c.pic], c.title)) : null, h('b', {}, c.title), c.text ? h('p', {}, c.text) : null, (c.meta ?? []).map((m: Any) => h('div', { class: 'meta' }, Array.isArray(m) ? [tipped(h('span', {}, `${m[0]}:`), m[0], m[2], `${k}.${i}`), ' ', cell(m[1], '')] : m)), acts(c.actions, `${k}.${i}`)))) : h('p', { class: 'dim' }, p.empty ?? 'Nothing here.')),
  columns: (p, k) => h('div', { class: 'cols' }, p.cols.map((c: Any, i: number) => h('div', {}, panel(c, `${k}.${i}`)))),
  tabs: p => h('div', { class: 'tabs', role: 'tablist' }, p.tabs.map((t: Any) => h('button', { role: 'tab', 'aria-selected': t.id === p.on ? 'true' : 'false', onclick: () => { at = { id: at.id, q: t.q }; load(); } }, t.label))),
  form: (p, k) => form(p, k),
  own: p => [p.pic ? h('img', { class: 'mine', src: p.pic.url, alt: p.label }) : null, h('p', { class: 'hint' }, p.off ?? p.note), p.off ? null : h('div', { class: 'acts' }, bring(p.pic ? 'Change it' : 'Choose a picture', async (data: string) => { const r = await call('/api/picture', { for: p.for, data }); toast(r.msg); load(); }))],
  pic: p => h('div', { class: 'pics' }, h('div', { class: 'big' }, mini(p.layers, p.name)), h('div', {}, h('b', {}, p.name), h('p', { class: 'dim' }, p.damage > 0 ? `Damage ${p.damage}%` : 'No damage'), (p.slots ?? []).map((s: string) => h('div', {}, '● ' + s)))),
  chat: (p, k) => [h('div', { class: 'chat', tabindex: 0 }, p.messages.map((m: Any) => h('p', {}, h('span', { class: 'dim num' }, local(m.t) + ' '), m.from ? h('b', {}, m.from + ': ') : null, m.text))), p.order ? form({ order: p.order, args: p.args, fields: [{ id: 'text', label: 'Say', type: 'text', value: '', wide: true, max_length: 500 }], submit: 'Send', clear: true }, k) : null],
  hand: p => p.hands.map((x: Any) => h('div', {}, h('p', {}, h('b', {}, x.name), x.note ? ' ' + x.note : ''), h('div', { class: 'hand' }, x.cards.map((c: string) => h('div', { class: `pc ${/[♥♦]/.test(c) ? 'red' : ''} ${c === '?' ? 'back' : ''}` }, c))))),
  ...slotPanels({ h, acts, landed:n=>{if(reels.land(n)){lastFrame='';drawFrame();}}, order: (name: string, args: Any) => order(name, args), pick: (q: Any) => { at = { id: at.id, q }; load(); }, sound }),
  ...showing(h, mini, acts, local),
  slot: p => h('div', { id: 'stage' }, inside(p.slot, { loop: p.slot.loop })),
  lookup: p => {
    const W=p.words,q=p.query;
    const field=h('input',{type:'search',value:q.find??'',placeholder:W.find,'aria-label':W.find});
    const pick=(keys:string[],v:string)=>h('select',{},keys.map(key=>h('option',{value:key,selected:v===key},W[key])));
    const side=pick(['any','buy','sell'],q.side), sort=pick(['near','recent'],q.sort);
    return h('form',{class:'acts',onsubmit:(e:Event)=>{e.preventDefault();open('logbook',{find:field.value,side:side.value,sort:sort.value});}},
      field,side,sort,h('button',{},W.search),h('button',{type:'button',onclick:()=>open('logbook')},W.all));
  },
  system: p => drawSystem(p,h,sv,(q:Any)=>open('system',q)),
  map: p => drawMap(p),
  race: p => { if (!p.wait && !p.over && raceHeard !== p.start) { if (uniNow() - p.start < p.leg_ms) sound('race_start'); raceHeard = p.start; } return drawRace(p, { h, now: uniNow, again: () => { if (!busy) load(); } }); },
  build: p => drawBuild(p, { h, left, open, now: uniNow, ask: confirmBox, order: (name, args) => order(name, args, '', true) }),
};
function panel(p: Any, k: string, own = false): Any { if (!p) return null; return h('section', { class: `panel k-${p.k}${own ? '' : ' in'}` }, p.title ? h('h3', {}, p.title) : null, PANELS[p.k]?.(p, k) ?? null, acts(p.actions, k)); }
function cell(c: Any, k: string): Any {
  if (c === null || c === undefined) return ''; if (Array.isArray(c)) return acts(c, k); if (typeof c === 'number') return c.toLocaleString('en-US'); if (typeof c !== 'object') return String(c);
  if (c.until !== undefined) return h('span', { class: 'num', 'data-until': c.until }, left(c.until)); if (c.at !== undefined) return h('span', { class: 'num' }, local(c.at)); if (c.t !== undefined) return [c.pic ? h('img', { class: 'face', src: c.pic, alt: '' }) : null, c.t, c.sub ? h('span', { class: 'sub' }, c.sub) : null]; return '';
}
function acts(list: Any[] | undefined, k: string): Any { return list?.length ? h('div', { class: 'acts' }, list.map((a, i) => action(a, `${k}.${a.label}.${i}`))) : null; }
function action(a: Any, k: string): Any {
  if (a.open) return h('button', { class: a.kind ?? '', onclick: () => open(a.open, a.q ?? {}) }, a.label); if (a.off) return h('button', { disabled: true, title: a.off }, `${a.label} (${a.off.toLowerCase()})`);
  const send = async (extra: Any) => { if (a.confirm && !await confirmBox(a.confirm, a.label)) return; await order(a.do, { ...a.args, ...extra }, k); };
  if (!a.fields) return h('button', { class: a.kind ?? '', onclick: () => send({}) }, a.label);
  if (!openAsk.has(k)) return h('button', { class: a.kind ?? '', 'aria-expanded': 'false', onclick: () => { openAsk.clear(); openAsk.add(k); redraw(); ($(`[data-key^="${CSS.escape(k)}"]`) as Any)?.focus(); } }, a.label + '…');
  const vals = (e: Event) => { e.preventDefault(); send(collect(a.fields, k)); };
  return h('form', { class: 'ask', onsubmit: vals }, a.fields.map((f: Any) => h('label', {}, f.label, input(f, k))), h('button', { class: 'primary', type: 'submit' }, a.label), h('button', { type: 'button', onclick: () => { openAsk.clear(); redraw(); } }, 'Not now'));
}
function confirmBox(q: string, label: string): Promise<boolean> { return new Promise(ok => { let v = false; const d = h('dialog', {}, h('p', {}, q), h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: () => { v = true; d.close(); } }, label), h('button', { onclick: () => d.close() }, 'No'))) as HTMLDialogElement; d.addEventListener('close', () => { d.remove(); ok(v); }); document.body.append(d); d.showModal(); }); }
const valOf = (f: Any, k: string) => { const d = drafts.get(`${k}.${f.id}`); return d !== undefined ? d : f.value ?? (f.type === 'select' ? f.options[0]?.[0] : f.type === 'check' ? false : ''); };
const collect = (fields: Any[], k: string) => Object.fromEntries(fields.map(f => { const v = valOf(f, k); return [f.id, f.type === 'number' || f.type === 'range' ? Number(v) : v]; }));
/** A picture from this computer, cut to a square and made small here before it is sent, so nothing else in the file leaves the machine. */
async function shrink(file: Any): Promise<string> {
  const b = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture this browser can read.'); }), n = Math.min(b.width, b.height), c = h('canvas', { width: 384, height: 384 }) as Any, g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(b, (b.width - n) / 2, (b.height - n) / 2, n, n, 0, 0, 384, 384); const u = c.toDataURL('image/webp', 0.9); return u.slice(u.indexOf(',') + 1);
}
function bring(label: string, done: (data: string) => Any): Any {
  const f = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, onchange: async (e: Any) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) try { await done(await shrink(x)); } catch (err: Any) { toast(err.message, true); } } }) as Any;
  return [f, h('button', { type: 'button', onclick: () => f.click() }, label)];
}
function input(f: Any, k: string, changed: () => void = () => {}): Any {
  const key = `${k}.${f.id}`, v = valOf(f, k), set = (x: Any) => { drafts.set(key, x); changed(); };
  if (f.type === 'select') { const s = h('select', { 'data-key': key, onchange: (e: Any) => set(e.target.value) }, f.options.map(([a, b]: Any) => h('option', { value: a, selected: String(a) === String(v) }, b))); return s; }
  if (f.type === 'check') return h('input', { type: 'checkbox', 'data-key': key, checked: !!v, onchange: (e: Any) => set(e.target.checked) });
  if (f.type === 'avatar') return h('div', { class: 'avatars' }, f.options.map((o: Any) => h('button', { type: 'button', 'aria-pressed': o.id === v ? 'true' : 'false', onclick: () => { set(o.id); redraw(); } }, h('div', { class: 'pic scope' }, mini([o.slot], o.name, true)), o.name)));
  if (f.type === 'range') { const out = h('span', { class: 'out num' }, `${v}${f.unit ?? ''}`); return [h('input', { type: 'range', 'data-key': key, min: f.min, max: f.max, step: f.step ?? 1, value: v, oninput: (e: Any) => { out.textContent = `${e.target.value}${f.unit ?? ''}`; set(e.target.value); } }), out]; }
  if (f.type === 'area') return h('textarea', { 'data-key': key, rows: 3, cols: 50, maxlength: f.max_length ?? 2000, oninput: (e: Any) => set(e.target.value) }, v);
  return h('input', { type: f.type, 'data-key': key, min: f.min, max: f.max, step: f.type === 'number' ? f.step ?? 1 : null, maxlength: f.max_length, style: f.wide ? 'flex:1;min-width:14rem' : '', autocomplete: 'off', value: v, oninput: (e: Any) => set(e.target.value) });
}
function form(p: Any, k: string): Any {
  const note = h('div', { class: 'hint' }); let t = 0;
  const seek = () => { if (!p.preview) return; clearTimeout(t); t = window.setTimeout(async () => { const r = await call('/api/preview', { name: p.preview, args: { ...p.args, ...collect(p.fields, k) } }).catch(() => null); if (r) note.replaceChildren(...r.lines.map((l: string) => h('p', {}, l))); }, 200); };
  const send = async (e: Event) => { e.preventDefault(); if (p.confirm && !await confirmBox(p.confirm, p.submit)) return; const v = collect(p.fields, k); const ok = await order(p.order, { ...p.args, ...v }, k); if (ok && p.clear) for (const f of p.fields) drafts.delete(`${k}.${f.id}`); };
  seek(); return h('form', { onsubmit: send }, p.fields.map((f: Any) => h('div', { class: 'field' }, tipped(h(f.type === 'avatar' ? 'span' : 'label', {}, f.label), f.label, f.tip, k), input(f, k, seek), f.hint ? h('span', { class: 'hint' }, f.hint) : null)), note, h('div', { class: 'acts' }, h('button', { class: 'primary', type: 'submit' }, p.submit ?? 'Save')));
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
    const g = sv('g', { onclick: () => { if (!moved) { at = { id: 'map', q: { ...p.query, sel: n, route: undefined, short: undefined } }; load(true); } } }), big = kind && kind !== 'd';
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
  const options = p.names.map(([name,n]:Any) => ({label:name+' · '+n,n}));
  const field = h('input',{type:'search',list:'charts',placeholder:p.words.find,'aria-label':p.words.find,style:'width:min(24rem,100%)'});
  const search = h('form',{class:'acts',onsubmit:(e:Event)=>{
    e.preventDefault();
    const term=field.value.trim().toLowerCase();
    const hit=options.find((x:Any)=>x.label.toLowerCase()===term) ?? options.find((x:Any)=>term && x.label.toLowerCase().includes(term));
    if(!hit) return toast(p.words.miss,true);
    const pt=P.get(hit.n); mapView.x=pt[1]; mapView.y=pt[2];
    open('map',{sel:hit.n});
  }},field,h('datalist',{id:'charts'},options.map((x:Any)=>h('option',{value:x.label}))),h('button',{},p.words.show));
  return [search,h('div', { class: 'map' }, svg, h('div', { class: 'tools' }, h('button', { 'aria-label': 'Closer', onclick: () => zoom(0.75) }, '+'), h('button', { 'aria-label': 'Further', onclick: () => zoom(1.33) }, '−'), h('button', { onclick: () => { const m = P.get(p.here); mapView.x = m[1]; mapView.y = m[2]; vb(); } }, 'Find me'))), h('p', { class: 'hint' }, 'R Republic port, I independent, J junkyard, S player station, ◆ contract, ✕ avoided, ⚑ marker, dashed ring: trouble seen'), pick];
}

// ---- joining
const J: Any = { step: 'in', name: '', password: '', avatar: 'a01', code: '', role: '', start: {} };
async function gate(err = '') {
  if (location.pathname === '/host') return hostPage(); es?.close(); cueSeen = null; alertSeen = null; urgentSeen = ''; before = null; shown.clear(); widths.clear(); red(false); look({}); hideTip();
  const I = await call('/api/start' + (J.code ? `?code=${encodeURIComponent(J.code)}` : '')).catch(() => null); if (!I) { app.replaceChildren(h('div', { id: 'gate' }, h('main', { class: 'box' }, h('h1', {}, 'The host is not answering'), h('p', {}, 'The person running this universe may have stopped it. Try again in a while.'), h('button', { onclick: () => gate() }, 'Try again')))); return; }
  applySkin(I.skin); const goto = (s: string) => { J.step = s; gate(); }, field = (id: string, label: string, type = 'text', extra: Any = {}) => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type, value: J[id], oninput: (e: Any) => { J[id] = e.target.value; }, ...extra }));
  const steps: Record<string, () => Any[]> = {
    in: () => [h('h1', {}, I.game.title), h('p', {}, I.game.tagline), h('p', { class: 'dim' }, `${I.universe}: ${I.players} ${I.players === 1 ? 'person is' : 'people are'} playing here.`), h('form', { onsubmit: async (e: Event) => { e.preventDefault(); try { await call('/api/login', { name: J.name, password: J.password }); J.password = ''; at = { id: 'home', q: {} }; load(true); } catch (x: Any) { gate(x.message); } } }, field('name', 'Name', 'text', { autocomplete: 'username' }), field('password', 'Password', 'password', { autocomplete: 'current-password' }), h('div', { class: 'acts' }, h('button', { class: 'primary' }, 'Sign in'), h('button', { type: 'button', onclick: () => goto('who') }, 'I am new here')))],
    who: () => [h('h1', {}, 'Name and picture'), h('form', { onsubmit: (e: Event) => { e.preventDefault(); if (J.name.trim().length < 2) return gate('Pick a name of 2 to 24 letters or numbers.'); if (J.password.length < 8) return gate('Pick a password of at least 8 characters.'); goto('company'); } }, field('name', 'Name', 'text', { maxlength: 24, autocomplete: 'username' }), field('password', 'New password', 'password', { autocomplete: 'new-password' }), h('p', { class: 'hint' }, 'Use one you do not use anywhere else. The host keeps only a scrambled copy.'), input({ id: 'avatar', type: 'avatar', options: I.avatars.map((a: Any) => ({ ...a })), value: J.avatar }, 'join'), I.uploads ? h('div', { class: 'acts', style: 'margin:.6rem 0' }, J.own ? h('img', { class: 'mine', src: 'data:image/webp;base64,' + J.own, alt: 'Your picture' }) : null, bring(J.own ? 'Change your picture' : 'Use my own picture', (d: string) => { J.own = d; goto('who'); })) : null, h('div', { class: 'acts' }, h('button', { class: 'primary' }, 'Next'), h('button', { type: 'button', onclick: () => goto('in') }, 'Back')))],
    company: () => [h('h1', {}, 'Are you joining a company?'), h('p', {}, 'If somebody gave you an invitation code, enter it here. You can also found or join a company later.'), h('form', { onsubmit: async (e: Event) => { e.preventDefault(); if (!J.code.trim()) return gate('Enter the code, or choose No.'); const r = await call('/api/start?code=' + encodeURIComponent(J.code)); if (!r.invite) return gate('That code does not work. It may have been used or run out.'); J.role = r.invite.role; goto('confirm'); } }, field('code', 'Code', 'text', { autocomplete: 'off' }), h('div', { class: 'acts' }, h('button', { class: 'primary' }, 'Yes, use this code'), h('button', { type: 'button', onclick: () => { J.code = ''; goto('role'); } }, 'No, I am on my own'), h('button', { type: 'button', onclick: () => goto('who') }, 'Back')))],
    confirm: () => (I.invite ? [h('h1', {}, I.invite.company), h('p', {}, `This code makes you their ${I.invite.role_name}${I.invite.place ? `, at ${I.invite.place}` : ''}. Is that the right company?`), I.invite.needs_start ? h('p', { class: 'dim' }, 'You will choose your start next.') : null, h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: () => goto(I.invite.needs_start ? 'start' : 'begin') }, 'Yes, that is them'), h('button', { onclick: () => goto('company') }, 'No, go back'))] : (J.step = 'company', steps.company())),
    role: () => [h('h1', {}, 'What will you be?'), h('div', { class: 'pick' }, I.roles.map((r: Any) => h('button', { onclick: () => { J.role = r.id; J.start = {}; goto(r.seat === 'ship' ? 'begin' : 'start'); } }, h('b', {}, r.name), h('p', {}, r.text), h('p', { class: 'dim' }, `You start with: ${r.start}`)))), h('button', { onclick: () => goto('company') }, 'Back')],
    start: () => { const seat = I.roles.find((r: Any) => r.id === J.role).seat, one = (k: string, list: Any[]) => h('div', { class: 'pick' }, list.map(x => h('button', { 'aria-pressed': J.start[k] === x.id ? 'true' : 'false', disabled: !!x.off, onclick: () => { J.start[k] = x.id; gate(); } }, x.slot ? h('div', { class: 'pic' }, mini([x.slot], x.name, true)) : null, h('b', {}, x.name), x.ground ? h('div', { class: 'ground' }, PANELS.bars({ items: x.ground }, `ground.${x.id}`), h('div', { class: 'meta' }, `Room for ${x.room} thousand people`)) : null, h('p', {}, x.text ?? x.catch), x.off ? h('p', { class: 'dim' }, x.off) : null)));
      return [h('h1', {}, seat === 'planet' ? 'Your colony' : 'Your station'), ...(seat === 'planet' ? [one('gov', [{ id: 'republic', name: 'Republic colony', text: 'The Republic helps you and wants a monthly share of what you make.' }, { id: 'independent', name: 'Independent colony', text: 'Nobody takes a share. Less help comes when you call.' }]), h('h3', {}, 'What kind of world?'), one('type', I.planet_types.map((t: Any) => ({ ...t, off: (I.free_worlds?.[t.id] ?? 0) ? undefined : 'None left' })))] : [one('kind', I.station_starts ?? [])]), h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: () => { if (seat === 'planet' ? !J.start.gov || !J.start.type : !J.start.kind) return gate('Pick one of each first.'); goto('begin'); } }, 'Next'), h('button', { onclick: () => goto('role') }, 'Back'))]; },
    begin: () => [h('h1', {}, 'Ready'), h('p', {}, 'Work carries on while you are away. Ten minutes a day is enough to play.'), h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: async () => { try { await call('/api/join', { name: J.name, password: J.password, avatar: drafts.get('join.avatar') ?? J.avatar, role: J.role, code: J.code, start: J.start }); if (J.own) await call('/api/picture', { for: 'me', data: J.own }).catch((x: Any) => toast(x.message, true)); J.own = ''; J.password = ''; J.code = ''; drafts.clear(); at = { id: 'help', q: { tab: 'tutorial' } }; load(true); } catch (x: Any) { J.step = /name|password/i.test(x.message) ? 'who' : J.step; gate(x.message); } } }, 'Begin'), h('button', { onclick: () => goto('role') }, 'Back'))],
  };
  redrawJoin = () => gate(); app.replaceChildren(h('div', { id: 'gate' }, h('main', { class: 'box' }, ...steps[J.step](), err ? h('p', { class: 'err', role: 'alert' }, err) : null))); settle(app);
}
let redrawJoin: () => void = () => {};

// ---- the host panel
let hostKey = sessionStorage.getItem('host-key') ?? '', hostTab = 'universe', commanded = '';
async function hostPage(err = '') {
  const css = await call('/api/start').catch(() => null); if (css) applySkin(css.skin); const H = hostKey ? await call('/api/host', undefined, { 'x-host-key': hostKey }).catch(e => { err = e.message; hostKey = ''; return null; }) : null;
  const shellBox = (...k: Any[]) => app.replaceChildren(h('div', { id: 'gate' }, h('main', { class: 'box' }, h('h1', {}, 'Host panel'), css ? h('p', { class: 'dim' }, css.game.title) : null, ...k, err ? h('p', { class: 'err' }, err) : null)));
  if (!H) { let v = ''; return shellBox(h('form', { onsubmit: (e: Event) => { e.preventDefault(); hostKey = v.trim(); sessionStorage.setItem('host-key', hostKey); hostPage(); } }, h('p', {}, 'The host key is in the window where the game was started.'), h('div', { class: 'field' }, h('label', { for: 'hk' }, 'Host key'), h('input', { id: 'hk', type: 'password', autocomplete: 'off', oninput: (e: Any) => { v = e.target.value; } })), h('button', { class: 'primary' }, 'Open'))); }
  const doit = async (name: string, args: Any = {}, ask = '') => { if (ask && !await confirmBox(ask, 'Yes')) return; try { const r = await call('/api/host', { name, args }, { 'x-host-key': hostKey }); toast(r.msg); hostPage(); } catch (e: Any) { toast(e.message, true); } }, T = (t: string, l: string) => h('button', { role: 'tab', 'aria-selected': hostTab === t ? 'true' : 'false', onclick: () => { hostTab = t; hostPage(); } }, l), tbl = (head: string[], rows: Any[]) => h('div', { class: 'wide' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map((c: Any) => h('td', {}, c))))))); shift = Date.now() - H.universe.now;
  const face = (p: Any) => (p.pic ? [h('img', { class: 'face', src: p.pic, alt: '' }), p.name, ' ', h('button', { onclick: () => doit('drop_picture', { id: p.id }, `Take down the picture ${p.name} put up?`) }, 'Take picture down')] : p.name);
  const D = H.controls, W = D.words;
  const pick = (rows:Any[], selected?:string) => h('select',{},rows.map(r => h('option',{value:r.id,selected:r.id===selected},r.name)));
  const button = (word:string, fn:()=>any) => h('button',{onclick:fn},word);
  const row = (...children:Any[]) => h('div',{class:'acts'},...children);
  const V: Record<string, () => Any[]> = {
    orders: () => {
      const time = h('input',{type:'number',min:1,max:W.max_minutes,value:1,style:'width:7em'});
      const unit = pick([{id:'1',name:W.minutes},{id:'1440',name:W.days}]);
      const point = pick(D.points), kind = pick(D.kinds);
      const chooseShip = pick(D.ships.map((s:Any)=>({...s,name:[s.name,s.at,s.manual?W.manual:W.traffic].join(' · ')})),commanded);
      const actions = h('div');
      function selectShip(){
        commanded=chooseShip.value;
        const s = D.ships.find((r:Any)=>r.id===commanded);
        actions.replaceChildren();
        if(!s || s.busy) return;
        const exits = pick(s.exits), targets = pick(s.targets);
        const send = (order:string) => doit('npc_order',{ship:s.id,order,point:exits.value,target:targets.value});
        actions.append(row(button(W.hold,()=>send('hold')),button(W.auto,()=>send('auto')),exits,button(W.move,()=>send('move')),
          s.targets.length ? [targets,button(W.attack,()=>send('attack'))] : null));
      }
      chooseShip.onchange=selectShip; selectShip();
      return [row(time,unit,button(W.skip,()=>doit('skip',{minutes:Number(time.value)*Number(unit.value)},W.sure))),
        D.characters.map((p:Any)=>h('details',{},h('summary',{},p.name),Object.keys(W.fields).filter(k=>p[k]!==undefined).map(k=>{
          const v=k==='hull'?pick(D.hulls,p[k]):h('input',{type:'number',value:p[k],style:'width:10em',step:k==='trust'?0.1:1});
          return row(h('label',{},W.fields[k],' ',v),button(W.apply,()=>v.value!=='' && doit('character',{player:p.id,[k]:k==='hull'?v.value:Number(v.value)})));
        }),button(W.godLabel,()=>doit('god',{player:p.id},W.godAsk)))),
        h('h3',{},W.add),row(kind,point,button(W.add,()=>doit('add_npc',{point:point.value,kind:kind.value}))),
        h('h3',{},W.manual),chooseShip,actions,h('h3',{},W.history),D.history.map((e:Any)=>h('p',{},local(e.t),' · ',e.why))];
    },
    universe: () => [h('p', {}, `${H.universe.name}: ${H.universe.points} points, ${H.players.length} players, ${H.universe.paused ? 'paused' : 'running'}.`), h('div', { class: 'acts' }, H.universe.paused ? h('button', { class: 'primary', onclick: () => doit('resume') }, 'Start the clock') : h('button', { onclick: () => doit('pause') }, 'Pause'), h('button', { onclick: () => doit('backup') }, 'Back up now')), h('h3', {}, 'Backups'), tbl(['File', 'Size', ''], H.backups.map((b: Any) => [b.file, `${Math.round(b.size / 1024)} KB`, h('button', { onclick: () => doit('restore', { file: b.file }, `Put the universe back to ${b.file}? Everything since then is undone. The current save is kept beside it.`) }, 'Restore')])), h('h3', {}, 'Start a new universe'), (() => { const n: Any = { name: '', size: 'medium', players: 12 }; return h('form', { onsubmit: (e: Event) => { e.preventDefault(); doit('new_universe', n, 'End this universe and make a new one? The old one is backed up first.'); } }, h('div', { class: 'field' }, h('label', {}, 'Name'), h('input', { oninput: (e: Any) => { n.name = e.target.value; } })), h('div', { class: 'field' }, h('label', {}, 'Size'), h('select', { onchange: (e: Any) => { n.size = e.target.value; } }, H.sizes.map((s: string) => h('option', { value: s, selected: s === n.size }, s)))), h('div', { class: 'field' }, h('label', {}, 'Players expected'), h('input', { type: 'number', value: 12, min: 1, max: 150, oninput: (e: Any) => { n.players = Number(e.target.value); } })), h('button', {}, 'Make it')); })()],
    players: () => [tbl(['Name', 'Role', 'Last seen', 'Credits', ''], H.players.map((p: Any) => [face(p), p.role, local(p.seen), p.credits.toLocaleString(), h('button', { class: 'danger', onclick: () => doit('remove', { player: p.id }, `Remove ${p.name} from this universe?`) }, 'Remove')])), h('h3', {}, 'Companies'), tbl(['Company'], H.companies.map((c: Any) => [face(c)])), h('h3', {}, 'Adverts, small ads and telegrams'), tbl(['Kind', 'Who', 'Says', ''], (H.ads ?? []).map((x: Any) => [x.kind, x.who, x.text, x.id ? h('button', { onclick: () => doit('drop_ad', { id: x.id }, 'Take this down?') }, 'Take it down') : '']))],
    population: () => [h('p', {}, 'Who else is out there, run by the computer. A change takes effect at once.'), tbl(['On the map now', ''], [...H.traffic, ['Worlds with their own people', H.worlds]]), h('h3', {}, 'Settings'), ...H.population.map((n: Any) => { let v = n.value; return h('form', { onsubmit: (e: Event) => { e.preventDefault(); doit('number', { path: n.path, value: v }); } }, h('div', { class: 'field' }, h('label', { for: n.path }, n.name), h('input', { id: n.path, type: 'number', min: n.min, max: n.max, step: n.step, value: n.value, oninput: (e: Any) => { v = Number(e.target.value); } }), h('button', {}, 'Set'), h('span', { class: 'hint' }, n.text))); })],
    numbers: () => [h('p', {}, 'Every rule number. A change takes effect at once and is kept in the save file.'), tbl(['Number', 'Value', ''], H.numbers.map((n: Any) => { let v = n.value; return [n.path, h('input', { type: 'number', step: 'any', value: n.value, 'aria-label': n.path, oninput: (e: Any) => { v = Number(e.target.value); } }), h('button', { onclick: () => doit('number', { path: n.path, value: v }) }, 'Set')]; }))],
    art: () => [h('p', {}, `${H.art.filter((a: Any) => a.filled).length} of ${H.art.length} slots filled. Drop a file with the right name in its folder and refresh.`), h('button', { onclick: () => doit('shot_list') }, 'Write the shot list again'), h('div', { class: 'items', style: 'margin-top:.8rem' }, [...H.art].sort((a, b) => b.notes.length - a.notes.length || Number(b.filled) - Number(a.filled)).map((a: Any) => h('div', { class: 'item' }, a.filled ? [h('b', {}, a.name), a.kind === 'sound' ? h('audio', { controls: true, src: a.url }) : h('div', { style: `aspect-ratio:${a.width}/${a.height}` }, a.kind === 'clip' ? h('video', { src: a.url, controls: true, preload: 'metadata' }) : h('img', { class: 'fill', src: a.url, loading: 'lazy', alt: a.name })), a.notes.length ? a.notes.map((n: string) => h('p', { class: 'err' }, n)) : h('p', { class: 'dim' }, '✓ Fits')] : h('div', { class: 'whole' }, card(a)))))],
    notes: () => [...H.notes.map((n: Any) => [h('h3', {}, n.title), n.text ? h('p', {}, n.text) : null, n.rows.length ? tbl(n.head, n.rows) : h('p', { class: 'dim' }, 'Nothing.')]), h('h3', {}, 'Faults set aside'), H.errors.length ? tbl(['When', 'Job', 'What happened'], H.errors.map((e: Any) => [local(e.t), e.kind, e.error])) : h('p', { class: 'dim' }, 'None.')],
  };
  shellBox(h('div', { class: 'tabs', role: 'tablist' }, T('universe', 'Universe'), T('players', 'Players'), T('orders', W.tab), T('population', 'Population'), T('numbers', 'Numbers'), T('art', 'Art slots'), T('notes', 'Host notes')), h('div', { style: 'margin-top:1rem' }, ...V[hostTab]().flat()));
}

if (location.pathname === '/host') hostPage(); else load(true);
