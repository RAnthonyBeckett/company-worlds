import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, live, person, allScreens, fresh } from './util.ts';
import { jumps } from '../src/screens.ts';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const EXE = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => existsSync(p));

test('one jump is a jump, not jumps', () => {
  assert.equal(jumps(1), '1 jump'); assert.equal(jumps(2), '2 jumps'); const { w } = makeWorld(), p = person(w, 'captain'), s = w.get('ship', p.ship)!, to = [...w.all('lane')].map(l => (l.a === s.point ? l.b : l.b === s.point ? l.a : null)).find(Boolean) as string; assert.ok(to);
  for (const [n, path] of [[1, [s.point, to]], [2, [s.point, to, s.point]]] as const) { w.tx(() => { Object.assign(w.get('ship', p.ship)!, { docked: null, trip: { path, i: 0 } }); }); const a = allScreens(w, fresh(w, 'player', p).id), say = n === 1 ? '1 jump' : '2 jumps'; assert.ok(JSON.stringify(a.map).includes(`${say} to go.`)); assert.ok(JSON.stringify(a.home).includes(`${say} left to`)); assert.ok(!/\b1 jumps/.test(JSON.stringify(a))); }
});

test('a menu click during a clip ends the clip and opens the screen that was clicked', { skip: !EXE && 'no Chrome or Edge here', timeout: 45_000 }, async () => {
  const { w } = makeWorld(), { app, base } = await live(w), dir = mkdtempSync(join(tmpdir(), 'hud-')), b = spawn(EXE!, ['--headless=new','--disable-gpu','--disable-webgl', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' }); let ws: WebSocket | undefined;
  try {
    let L: string[] = []; for (let i = 0; i < 80 && L.length < 2; i++) { await sleep(150); try { L = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n'); } catch { /* not up yet */ } } ws = new WebSocket(`ws://127.0.0.1:${L[0].trim()}${L[1].trim()}`); await new Promise(r => { ws!.onopen = r; });
    let id = 0; const wait = new Map<number, (r: any) => void>(); ws.onmessage = e => { const m = JSON.parse(String(e.data)); wait.get(m.id)?.(m); }; const cmd = (method: string, params: any = {}, sessionId?: string) => new Promise<any>(ok => { wait.set(++id, ok); ws!.send(JSON.stringify({ id, method, params, sessionId })); });
    const t = (await cmd('Target.createTarget', { url: base })).result.targetId, sid = (await cmd('Target.attachToTarget', { targetId: t, flatten: true })).result.sessionId, ev = async (x: string) => { const r = await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }, sid); assert.ok(!r.result.exceptionDetails, JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; }, until = async (x: string) => { for (let i = 0; i < 60; i++) { if (await ev(x)) return; await sleep(100); } assert.fail(`never true: ${x}`); };
    await until(`!!document.querySelector('#gate')`); await ev(`fetch('/api/join',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Clicker',password:'long enough',avatar:'a01',role:'captain',start:{}})}).then(r=>{if(!r.ok)throw new Error('join');location.reload()})`); const menu = (n: string) => `[...document.querySelectorAll('nav button')].find(b=>b.innerText.split('\\n')[0]===${JSON.stringify(n)})`, press = (n: string) => `[...document.querySelectorAll('#screen button')].find(b=>b.innerText===${JSON.stringify(n)})`;
    await until(`!!document.querySelector('nav button')`); const me = w.find('player', p => p.name === 'Clicker')!, s = w.get('ship', me.ship)!, l = w.all('lane').find(l => l.a === s.point || l.b === s.point)!, to = w.get('point', l.a === s.point ? l.b : l.a)!;
    await ev(`${menu('Jump Map')}.click()`); await until(`!!document.querySelector('.map ~ form input')`); await ev(`(()=>{document.querySelector('#clip')?.click();const e=document.querySelector('.map ~ form input');e.value=${to.n};e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit()})()`); await until(`!!${press('Go')}`); await ev(`${press('Go')}.click()`); await until(`!!document.querySelector('#clip')&&document.querySelector('#clip').innerText.includes('Jump')`);
    await ev(`${menu('My Ship')}.click()`); const first = await ev(`document.querySelector('#clip')?.innerText??''`); assert.ok(!first.includes('Jump'), 'the clip stops at once'); await until(`document.querySelector('#screen').innerText.includes('Gear slots')`); await sleep(4500); assert.ok(await ev(`document.querySelector('#screen').innerText.includes('Gear slots')&&!document.querySelector('#clip')`), 'it stays on the screen that was clicked'); assert.ok(w.get('ship', me.ship)!.trip, 'the jump still goes ahead');
  } finally { try { ws?.send(JSON.stringify({ id: 9999, method: 'Browser.close' })); } catch { /* already gone */ } await Promise.race([new Promise(r => b.once('exit', r)), sleep(3000)]); if (b.exitCode === null) b.kill(); await app.stop(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser still holds a file */ } }
});
