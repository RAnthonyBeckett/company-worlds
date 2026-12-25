import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeWorld, person, doIt, fresh, pass, emptyArt } from './util.ts';
import { build } from '../src/screens.ts';
import { Art } from '../src/art.ts';
import { ROOT } from '../src/data.ts';
import { SHAPES, SPOT } from '../src/build_spots.ts';

const HOUR = 36e5, see = (w: any, p: any, id: string, q: any = {}) => build({ w, me: fresh(w, 'player', p), q, art: new Art(w.D, emptyArt()) }, id), panel = (s: any) => s.panels.find((x: any) => x?.k === 'build'), at = (s: any, id: string) => panel(s).places.find((x: any) => x.id === id);
const stock = (w: any, r: any) => w.tx(() => { for (const g of w.D.goods()) r().stock[g] = 90000; });

test('every module, building and piece of gear has a picture, and every picture is in the art folder', () => {
  const { D } = makeWorld(), M = D.t.modules, has = (kind: string, rows: any[]) => rows.forEach(r => assert.ok(SHAPES[kind][r.id], `${kind}: ${r.id}`)); has('station', [...D.rows('modules'), ...M.satellites, ...M.defences]); has('planet', D.rows('buildings')); has('ship', D.rows('gear'));
  for (const f of ['core', 'frame1', 'frame2', 'frame3', 'ring0_shield_small', ...Object.values(SHAPES).flatMap(k => Object.values(k)).flatMap(s => (s.by_place ? [0, 1, 2, 3].map(i => `gun${i}_${s.file}`) : [s.file]))]) assert.ok(existsSync(join(ROOT, 'art/build', f + '.webp')), f);
  for (let i = 0; i < 30; i++) assert.ok(SPOT['bay' + i], 'bay' + i);
});

test('a commander builds where they clicked, watches the time, and gets back what the panel says', () => {
  const { w, c } = makeWorld(), p = person(w, 'commander', { start: { kind: 'orbital' } }), S = () => w.get('station', fresh(w, 'player', p).station)!; stock(w, S);
  let s = see(w, p, 'modules'); assert.equal(s.panels[0].k, 'build'); const o = at(s, 'sat2').options.find((x: any) => x.id === 'sat_turret'); assert.equal(o.why_not, undefined); assert.match(o.time, /1 min/); assert.match(at(s, 'gun0').options.find((x: any) => x.id === 'turret').why_not, /Opens at level 4/);
  doIt(w, p, o.order, o.args); let it = at(see(w, p, 'modules'), 'sat2').item; assert.equal(it.ready_at - it.started_at, 0.03 * HOUR); pass(w, c, 2 * HOUR + 1000); s = see(w, p, 'modules'); it = at(s, 'sat2').item; assert.equal(it.ready_at, undefined); assert.equal(panel(s).cover[2].by, 'satellite');
  const back = /get back (.*)\./.exec(it.buttons.at(-1).confirm)![1], was = S().stock.alloy; doIt(w, p, it.buttons.at(-1).do, it.buttons.at(-1).args); assert.ok(back.includes(`${S().stock.alloy - was} alloy`), back); assert.ok(!at(see(w, p, 'modules'), 'sat2').item);
});

test('the refund for stopping work is the one the panel names', () => {
  const { w } = makeWorld(), p = person(w, 'commander', { start: { kind: 'orbital' } }), S = () => w.get('station', fresh(w, 'player', p).station)!; stock(w, S); doIt(w, p, 'module', { kind: 'modules', id: 'storage', at: 'bay3' }); const b = at(see(w, p, 'modules'), 'bay3').item.buttons[0], was = S().stock.alloy; doIt(w, p, b.do, b.args); assert.ok(b.confirm.includes(`${S().stock.alloy - was} alloy`), b.confirm);
});

test('a practice raid opens the picture with the fight on it, and the shield can be pointed there', () => {
  const { w } = makeWorld(), p = person(w, 'commander', { start: { kind: 'orbital' } }), S = () => w.get('station', fresh(w, 'player', p).station)!; w.tx(() => { S().modules.push({ id: 'sh', row: 'shield', at: 'ring0' }); }); assert.equal((doIt(w, p, 'drill') as any).open, 'modules');
  const s = see(w, p, 'modules'), r = panel(s).replays[0]; assert.ok(r.practice && r.log.length && r.fight.words); const aim = at(s, 'ring0').item.buttons.find((b: any) => b.label === 'Bottom right'); doIt(w, p, aim.do, aim.args); assert.equal(panel(see(w, p, 'modules')).shield.corner, 3);
});

test('a governor and a captain build from the picture, and the lists are still there', () => {
  const { w } = makeWorld(), g = person(w, 'governor'), P = () => w.get('planet', fresh(w, 'player', g).planet)!; stock(w, P); let s = see(w, g, 'industry'); const free = panel(s).places.filter((x: any) => !x.item && x.group === 'civic'); assert.equal(free.length, 1); const o = free[0].options.find((x: any) => x.id === 'housing'); doIt(w, g, o.order, o.args); s = see(w, g, 'industry'); assert.equal(at(s, free[0].id).item.name, 'Housing Block'); assert.match(free[0].options.find((x: any) => x.id === 'clinic').why_not, /Needs tier 2/);
  const c = person(w, 'captain'); w.tx(() => { fresh(w, 'player', c).credits = 9000; }); const gun = at(see(w, c, 'yard'), 'weapon0').options.find((x: any) => x.id === 'pulse'); assert.equal(gun.why_not, undefined); doIt(w, c, gun.order, gun.args); const on = at(see(w, c, 'ship'), 'weapon0').item; assert.equal(on.name, 'Pulse Cannon'); doIt(w, c, on.buttons[0].do, on.buttons[0].args); assert.equal(at(see(w, c, 'ship'), 'weapon0').options[0].order, 'fit', 'a stored piece is offered first');
  for (const [who, id] of [[g, 'industry'], [c, 'ship'], [c, 'yard']] as const) { const l = see(w, who, id, { list: 1 }); assert.ok(!panel(l)); assert.ok(l.panels.some((x: any) => x?.k === 'table')); }
});

test('the build picture is credited as our own work', () => { assert.match(readFileSync(join(ROOT, 'CREDITS.md'), 'utf8'), /art\/build/); });
