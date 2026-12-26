import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, live, person } from './util.ts';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const EXE = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => existsSync(p));
test('Afterglow, Blackbox, keyboard sites, phone reflow and saved controls', { skip: !EXE && 'no Chrome or Edge here', timeout: 45_000 }, async context => {
  const { w } = makeWorld(), { app, base } = await live(w); context.after(()=>app.stop()); const dir = mkdtempSync(join(tmpdir(), 'look-')), p = person(w, 'governor', { name: 'Looker' }), b = spawn(EXE!, ['--headless=new','--disable-gpu','--disable-webgl', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' }); let ws: WebSocket | undefined;
  try {
    let L: string[] = []; for (let i = 0; i < 80 && L.length < 2; i++) { await sleep(150); try { L = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n'); } catch { /* not up yet */ } } ws = new WebSocket(`ws://127.0.0.1:${L[0].trim()}${L[1].trim()}`); await new Promise(r => { ws!.onopen = r; });
    let id = 0; const wait = new Map<number, (r: any) => void>(); ws.onmessage = e => { const m = JSON.parse(String(e.data)); wait.get(m.id)?.(m); }; const cmd = (method: string, params: any = {}, sessionId?: string) => new Promise<any>(ok => { wait.set(++id, ok); ws!.send(JSON.stringify({ id, method, params, sessionId })); });
    const t = (await cmd('Target.createTarget', { url: base })).result.targetId, sid = (await cmd('Target.attachToTarget', { targetId: t, flatten: true })).result.sessionId, ev = async (x: string) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }, sid)).result?.result?.value, until = async (x: string) => { for (let i = 0; i < 100; i++) { if (await ev(x)) return; await sleep(100); } assert.fail('never came true: ' + x); };
    await until(`!!document.querySelector('#gate')`); await ev(`fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Looker',password:'long enough'})}).then(()=>{location.reload()})`); await until(`!!document.querySelector('#credits')`); await ev(`document.querySelector('#clip')?.click()`);
    const viewport=async(width:number,height:number)=>{await cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<900},sid);await sleep(350);};
    const picture=async(name:string)=>{
      await sleep(800);
      if(process.env.ASTRA_PICTURES==='1'){
        mkdirSync('.astra_tmp',{recursive:true});
        writeFileSync('.astra_tmp/'+name+'.png',Buffer.from((await cmd('Page.captureScreenshot',{format:'png'},sid)).result.data,'base64'));
      }
    };
    await viewport(1440,900);
    await until("!!document.querySelector('.bearing')");
    assert.equal(await ev("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()"),w.D.t.hud.afterglow.accent);
    assert.equal(await ev("getComputedStyle(document.querySelector('#left')).borderTopStyle"),'ridge');
    assert.ok(await ev("document.querySelector('.boardDoor').getBoundingClientRect().bottom<=document.querySelector('#bottom').getBoundingClientRect().top"));
    await picture('home');
    await ev("document.querySelector('.boardDoor').click()");
    await until("!!document.querySelector('.scopeBoard svg')");
    await ev("document.querySelector('#clip')?.click()");
    await picture('board');
    assert.ok(await ev("document.querySelector('.siteDesk').getBoundingClientRect().left>=document.querySelector('.scopeBoard').getBoundingClientRect().right-1"));
    await ev("document.querySelector('.contact:not(.picked)').focus()");
    await cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},sid);
    await until("document.activeElement.matches('.contact.picked')");
    await ev("[...document.querySelectorAll('.siteDesk button')].find(b=>b.textContent.startsWith('Mine')).click()");
    await until("!!document.querySelector('.contact.no .fitMark') && !!document.querySelector('.contact:is(.normal,.bonus) .fitMark')");
    await ev("document.querySelector('.contact:is(.normal,.bonus)').dispatchEvent(new MouseEvent('click',{bubbles:true}))");
    await until("!!document.querySelector('.siteDesk button.primary')");
    await viewport(390,844);
    await picture('phone');
    assert.ok(await ev("document.querySelector('.siteDesk').getBoundingClientRect().top>=document.querySelector('.scopeBoard').getBoundingClientRect().bottom-1"));
    assert.ok(await ev("document.documentElement.scrollWidth<=390"));
    await ev("document.querySelector('#screen header button').click()");
    await until("!!document.querySelector('.bearing')");
    await picture('phoneHome');
    assert.ok(await ev("document.documentElement.scrollWidth<=390"));
    await viewport(1440,900);
    w.tx(()=>{w.get('player',p.id)!.hud={layout:{left:11,right:15,swap:true},colours:{...w.D.t.hud.afterglow,accent:'#87baee'}};});w.changed?.();
    await until("!!document.querySelector('#hud.swapSides')");
    assert.ok(await ev("document.querySelector('#right').offsetLeft<document.querySelector('#left').offsetLeft"));
    assert.equal(await ev("getComputedStyle(document.querySelector('.bearing')).color"),'rgb(135, 186, 238)');
  } finally { try { ws?.send(JSON.stringify({ id: 9999, method: 'Browser.close' })); } catch { /* already gone */ } await Promise.race([new Promise(r => b.once('exit', r)), sleep(3000)]); if (b.exitCode === null) b.kill(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser is slow to let go */ } }
});
