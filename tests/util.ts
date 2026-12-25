import { Data } from '../src/data.ts';
import { World } from '../src/world.ts';
import { createUniverse } from '../src/universe.ts';

export const T0 = Date.UTC(2027, 0, 1);
export class Clock { t = T0; now = () => this.t; add(ms: number) { this.t += ms; } }
export function makeWorld(o: { size?: any; seed?: number; players?: number; path?: string; numbers?: Record<string, number> } = {}) {
  const c = new Clock(), D = new Data(undefined, o.numbers ?? {}), w = new World(D, o.path ?? ':memory:', c.now);
  w.strict = true;
  if (!w.exists) createUniverse(w, { name: 'Test', size: o.size ?? 'small', seed: o.seed ?? 11, expected_players: o.players });
  return { w, c, D };
}
export function pass(w: World, c: Clock, ms: number, step = ms) { for (let left = ms; left > 0; left -= step) { c.add(Math.min(step, left)); w.tick(); } }

import { serve } from '../src/http.ts';
import { Art } from '../src/art.ts';
import '../src/game.ts';
import { run } from '../src/people.ts';
import { join as joinGame } from '../src/join.ts';
import { frame, build } from '../src/screens.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pj } from 'node:path';

export const emptyArt = () => mkdtempSync(pj(tmpdir(), 'ks-art-'));
/** A browser, as far as the server can tell: it keeps its own cookie. */
export class Client {
  base: string; cookie = ''; constructor(base: string) { this.base = base; }
  async call(path: string, body?: any, headers: any = {}) {
    const r = await fetch(this.base + path, { method: body ? 'POST' : 'GET', headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const c = r.headers.get('set-cookie'); if (c) this.cookie = c.split(';')[0]; return { status: r.status, body: await r.json() as any };
  }
  async order(name: string, args: any = {}) { const r = await this.call('/api/order', { name, args }); if (r.status !== 200) throw new Error(r.body.error); return r.body; }
  async state(screen = 'home', q: any = {}) { return (await this.call(`/api/state?screen=${screen}&q=${encodeURIComponent(JSON.stringify(q))}`)).body; }
}
export async function live(w: World) {
  const app = serve(w, new Art(w.D, emptyArt())); await new Promise<void>(ok => app.server.listen(0, '127.0.0.1', ok));
  return { app, base: `http://127.0.0.1:${(app.server.address() as any).port}` };
}
let made = 0;
export function person(w: World, role = 'captain', o: any = {}) { return joinGame(w, { name: o.name ?? `Tester ${++made}`, password: 'long enough', avatar: 'a01', role, start: o.start ?? { gov: 'independent', type: 'rocky', kind: 'orbital' }, code: o.code })!; }
export const doIt = (w: World, p: any, name: string, args: any = {}) => run(w, p.id, name, args);
/** Builds every screen a player can open; any fault in a screen fails the test. */
export function allScreens(w: World, id: string) { const me = w.get('player', id)!, art = new Art(w.D, emptyArt()), c = { w, me, q: {}, art }; frame(c); return Object.fromEntries(w.D.rows('screens').map(s => [s.id, build(c, s.id)])); }
/** Records may be reloaded after a refused order, so tests look them up fresh. */
export const fresh = (w: World, type: string, r: any) => w.get(type, r.id)!;
export const refuses = (f: () => any, re: RegExp) => { try { f(); } catch (e: any) { if (re.test(e.message)) return; throw new Error(`Refused for the wrong reason: ${e.message}`); } throw new Error(`Was allowed, but should have been refused (${re})`); };
/** A company with a commander, a governor and a captain in one system. stage(n) puts it on the doorstep of sphere stage n; tier(n) sets its system tier. */
export function builders(w: World) {
  const com = person(w, 'commander', { start: { kind: 'orbital' } }); w.tx(() => { w.get('player', com.id)!.credits += 5000; }); doIt(w, com, 'found_company', { name: 'Reference' }); doIt(w, com, 'caretake'); const world = w.get('station', fresh(w, 'player', com).station)!.orbits;
  const code = (role: string, place?: string) => doIt(w, com, 'gen_code', { role, place }).q.code, gov = person(w, 'governor', { code: code('governor', world) }), cap = person(w, 'captain', { code: code('captain') }), pir = person(w, 'pirate', { code: code('pirate') }), all = [com, gov, cap, pir];
  const co = () => w.all('company').find(c => c.name === 'Reference')!, P = () => w.get('planet', world)!, St = () => w.get('station', fresh(w, 'player', com).station)!;
  const tier = (n: number) => w.tx(() => { P().tier = 6; co().tier = n; for (const p of all) w.get('player', p.id)!.xp = 20000; }), stage = (n: number) => { tier(8); w.tx(() => { co().stages = n - 1; if (!St().modules.some((m: any) => m.row === 'sphere_assembly')) St().modules.push({ id: 'sa', row: 'sphere_assembly' }); }); };
  return { com, gov, cap, pir, all, co, P, St, tier, stage, world };
}
