import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, live, person, allScreens, fresh, emptyArt } from './util.ts';
import { Art } from '../src/art.ts';
import { frame, outside } from '../src/screens.ts';
import { alert, clearAlert, earn, gain } from '../src/people.ts';

const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), tips = Object.values<any>(JSON.parse(read('data/tips.json')).tips), sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const EXE = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => existsSync(p));

test('every kind of world has its own look in the sky', () => { const { D } = makeWorld(), src = read('web/scene.ts'); for (const t of D.rows('planet_types')) assert.match(src, new RegExp(`^  ${t.id}: \\{ sea:`, 'm'), t.id); });

test('the sky shows the place the player is in', () => {
  const { w } = makeWorld(), art = new Art(w.D, emptyArt()), see = (p: any) => outside({ w, me: fresh(w, 'player', p), q: {}, art });
  const g = person(w, 'governor', { start: { gov: 'independent', type: 'ocean' } }); assert.deepEqual(see(g), { planet: 'ocean', view: 'whole', moving: false });
  const a = person(w, 'commander', { start: { kind: 'orbital' } }), st = w.get('station', fresh(w, 'player', a).station)!; assert.deepEqual(see(a), { planet: w.get('planet', st.orbits)!.type, view: 'below', moving: false });
  assert.equal(see(person(w, 'commander', { start: { kind: 'deep' } })).planet, null);
  const c = person(w, 'captain'), world = w.where('planet', () => true)[0]; w.tx(() => { Object.assign(w.get('ship', c.ship)!, { point: world.point, docked: null }); }); assert.deepEqual(see(c), { planet: world.type, view: 'far', moving: false });
  w.tx(() => { w.get('ship', c.ship)!.trip = { path: [world.point, world.point], i: 0 }; }); assert.deepEqual(see(c), { planet: null, view: 'far', moving: true });
});

test('no two tips claim the same word in the same place, and none gives the long goal away', () => {
  const seen = new Set<string>(); for (const t of tips) { assert.ok(t.title && t.text.length > 10 && t.text.length < 260, t.title); for (const l of t.labels) for (const at of [...(t.screens ?? []), ...(t.seats ?? []), ...(t.screens || t.seats ? [] : ['*'])]) { const k = `${at}|${l.toLowerCase()}`; assert.ok(!seen.has(k), k); seen.add(k); } }
  assert.doesNotMatch(JSON.stringify(tips), /sphere|dyson|a year/i);
});

test('every dial and every number in a stat list explains itself', () => {
  const { w } = makeWorld(), art = new Art(w.D, emptyArt()), has = (screen: string, seat: string, l: string) => tips.some(t => t.labels.some((x: string) => x.toLowerCase() === l.toLowerCase()) && ((!t.screens && !t.seats) || t.screens?.includes(screen) || t.seats?.includes(seat))), plain = new Set(['Role', 'Company', 'Where', 'Time to answer']), miss = new Set<string>();
  for (const role of ['captain', 'pirate', 'governor', 'commander']) {
    const p = person(w, role), me = fresh(w, 'player', p), F = frame({ w, me, q: {}, art }); for (const g of F.gauges) if (!has('', me.seat, g.label)) miss.add(`${me.seat} dial ${g.label}`);
    for (const [id, s] of Object.entries<any>(allScreens(w, p.id))) for (const x of s.panels) if (x?.k === 'stats') for (const [l] of x.items) if (!plain.has(l) && !has(id, me.seat, l)) miss.add(`${id}: ${l}`);
  } assert.deepEqual([...miss], []);
});

test('the page takes its scripts and tips from the host, and nothing else from web/', async () => {
  const { w } = makeWorld(), { app, base } = await live(w); try { for (const [u, type] of [['/app.js', 'javascript'], ['/scene.js', 'javascript'], ['/tips.json', 'json']]) { const r = await fetch(base + u); assert.equal(r.status, 200, u); assert.match(r.headers.get('content-type')!, new RegExp(type)); await r.text(); } for (const u of ['/nothing.js', '/..%2Fsrc%2Fmain.js']) { const r = await fetch(base + u); assert.equal(r.status, 404, u); await r.text(); } } finally { await app.stop(); }
});

test('the screen reacts to money, a level and an attack, and Calm keeps it still', { skip: !EXE && 'no Chrome or Edge here', timeout: 45_000 }, async () => {
  const { w } = makeWorld(), { app, base } = await live(w), dir = mkdtempSync(join(tmpdir(), 'look-')), p = person(w, 'governor', { name: 'Looker' }), b = spawn(EXE!, ['--headless=new','--disable-gpu','--disable-webgl', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' }); let ws: WebSocket | undefined;
  try {
    let L: string[] = []; for (let i = 0; i < 80 && L.length < 2; i++) { await sleep(150); try { L = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n'); } catch { /* not up yet */ } } ws = new WebSocket(`ws://127.0.0.1:${L[0].trim()}${L[1].trim()}`); await new Promise(r => { ws!.onopen = r; });
    let id = 0; const wait = new Map<number, (r: any) => void>(); ws.onmessage = e => { const m = JSON.parse(String(e.data)); wait.get(m.id)?.(m); }; const cmd = (method: string, params: any = {}, sessionId?: string) => new Promise<any>(ok => { wait.set(++id, ok); ws!.send(JSON.stringify({ id, method, params, sessionId })); });
    const t = (await cmd('Target.createTarget', { url: base })).result.targetId, sid = (await cmd('Target.attachToTarget', { targetId: t, flatten: true })).result.sessionId, ev = async (x: string) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }, sid)).result?.result?.value, until = async (x: string) => { for (let i = 0; i < 100; i++) { if (await ev(x)) return; await sleep(100); } assert.fail('never came true: ' + x); };
    await until(`!!document.querySelector('#gate')`); await ev(`fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Looker',password:'long enough'})}).then(()=>{location.reload()})`); await until(`!!document.querySelector('#credits')`); await ev(`document.querySelector('#clip')?.click()`);
    const me = () => w.get('player', p.id)!, credits = `document.querySelector('#credits')`, text = `document.querySelector('#say').textContent`;
    const to = Math.round(me().credits + 1000).toLocaleString('en-US'); w.tx(() => earn(w, me(), 1000, 'test')); w.changed?.(); await until(`${credits}.classList.contains('up')`); await until(`${credits}.textContent==='${to}'&&!${credits}.classList.contains('up')`);
    w.tx(() => gain(w, me(), 250)); w.changed?.(); await until(`${text}==='Level 2'`);
    w.tx(() => alert(w, p.id, 'Home is under attack by somebody.', { kind: 'danger', key: 'siege-x', ends_at: w.now() + 3600e3 })); w.changed?.(); await until(`document.body.classList.contains('red')&&${text}==='Under attack'`);
    w.tx(() => clearAlert(me(), 'siege-x')); w.changed?.(); await until(`!document.body.classList.contains('red')`);
    await ev(`[...document.querySelectorAll('#left button')].at(-1).click()`); await until(`[...document.querySelectorAll('.tabs button')].some(b=>b.textContent==='Settings')`); await ev(`document.querySelector('#clip')?.click()`); await ev(`[...document.querySelectorAll('.tabs button')].find(b=>b.textContent==='Settings').click()`); await until(`!!document.querySelector('#calm')`);
    await ev(`document.querySelector('#calm').click()`); await until(`document.body.classList.contains('calm')&&localStorage.getItem('calm:Looker')==='1'`);
  } finally { try { ws?.send(JSON.stringify({ id: 9999, method: 'Browser.close' })); } catch { /* already gone */ } await Promise.race([new Promise(r => b.once('exit', r)), sleep(3000)]); if (b.exitCode === null) b.kill(); await app.stop(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser is slow to let go */ } }
});
