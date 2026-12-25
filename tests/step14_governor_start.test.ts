import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens, emptyArt, Clock } from './util.ts';
import { Steward, clock } from './steward.ts';
import { DAY, HOUR, MIN, SAVE_REV, World, span } from '../src/world.ts';
import { freeWorlds, housing, hourly, work, balance } from '../src/planet.ts';
import { projectOf } from '../src/project.ts';
import { gain } from '../src/people.ts';
import { upgrade } from '../src/upgrade.ts';
import { startInfo } from '../src/start_info.ts';
import { homePanels, openingClip } from '../src/screens.ts';
import { Art } from '../src/art.ts';
import { Data } from '../src/data.ts';

const TYPES = new Data().rows('planet_types').filter(t => t.starter).map(t => t.id as string);
const show = (s: Steward) => Object.entries(s.marks).map(([k, v]) => `${k} ${clock(v)}`).join(', ');
const firstDay = (s: Steward) => {
  const m = s.marks, t = show(s); assert.ok(m.farm <= 1.5, `first farm: ${t}`); assert.ok(s.early >= 10, `${s.early} things finished in the first sitting`); assert.ok(m.chapter <= 20, `first chapter: ${t}`); assert.ok(m.L2 <= 15, `level 2: ${t}`); assert.ok(m.T2 <= 40, `tier 2: ${t}`); assert.ok(m.L3 <= 1440, `level 3: ${t}`); assert.ok(m.T3 <= 1440, `tier 3: ${t}`);
};
for (const type of TYPES) test(`a lone governor on ${type}: the first day, and the climb to the top tier`, { timeout: 120_000 }, () => {
  const { w, c } = makeWorld({ size: 'medium', seed: 11 }), s = new Steward(w, c, type, 'independent'); assert.ok(s.p.pop <= housing(w, s.p), 'everybody has a roof'); s.play(14); console.log(type, show(s)); firstDay(s); const m = s.marks;
  assert.ok(m.T4 <= 3 * 1440, 'tier 4 in a day or two more'); assert.ok(m.T5 <= 7 * 1440 && m.T5 > m.T4 + 2 * 1440, 'tier 5 a few days'); assert.ok(m.T6 <= 14 * 1440 && m.T6 > m.T5 + 5 * 1440, 'tier 6 about a week'); for (const t of [3, 4, 5, 6]) assert.ok(m['L' + t] <= m['T' + t] + 1, `level ${t} did not hold it up`); allScreens(w, s.id.id);
});
test('a Republic colony gets the same first day on every kind of world', { timeout: 120_000 }, () => { for (const type of TYPES) { const { w, c } = makeWorld({ size: 'medium', seed: 12 }), s = new Steward(w, c, type, 'republic'); s.play(1); firstDay(s); assert.ok(s.p.quota.need > 0); } });

test('build times start in seconds and stretch smoothly', () => {
  const { w } = makeWorld(), g = person(w, 'governor'), p = w.get('planet', fresh(w, 'player', g).planet)!, ms = (id: string) => work(w, p, w.D.row('buildings', id)).ms; assert.equal(ms('farm'), 30_000); assert.equal(ms('housing'), MIN); assert.equal(ms('powerplant'), 2 * MIN);
  for (const id of ['farm', 'housing', 'powerplant', 'mine', 'factory']) { let last = 0; for (let t = 1; t <= 6; t++) { p.tier = t; const now = ms(id); assert.ok(now > last && (!last || now < last * 5), `${id} at tier ${t}`); last = now; p.buildings[id] = (p.buildings[id] ?? 0) + 1; } }
  assert.equal(span(30_000), '30 seconds'); assert.equal(span(90_000), '1 min 30 s'); assert.equal(span(6 * HOUR), '6 hours'); assert.equal(span(3 * DAY), '3 days');
});
test('the crews are set so that people eat and every material comes in, whatever the ground is like', () => {
  for (const type of TYPES) { const { w } = makeWorld({ size: 'medium', seed: 11 }), g = person(w, 'governor', { start: { gov: 'independent', type } }), p = w.get('planet', fresh(w, 'player', g).planet)!, r = hourly(w, p); assert.ok(r.ore.food > r.eats, type); for (const m of ['alloy', 'composite', 'fuel', 'circuitry']) assert.ok(r.made[m] > 0, `${type} ${m}`); p.stock.fuel = 0; assert.ok(balance(w, p, { fuel: 100 }).volatiles > 60, 'digs for what is asked'); }
});
test('first times pay once, and a survey party can go out in the first minute and every time after', () => {
  const { w, c } = makeWorld(), g = person(w, 'governor'), me = () => fresh(w, 'player', g); doIt(w, g, 'party'); refuses(() => doIt(w, g, 'party'), /out already/); pass(w, c, 3 * MIN, MIN); assert.equal(me().firsts.party, 1); const x = me().xp, day = me().xp_day.total; assert.ok(x > day, 'the first time is outside the daily limit');
  doIt(w, g, 'party'); pass(w, c, 5 * MIN, MIN); assert.ok(me().xp - x < 10); assert.equal(me().firsts.party, 1); assert.ok(JSON.stringify(allScreens(w, g.id).home).includes('First times')); const k = person(w, 'captain'); w.emit('built', { player: k, row: 'farm' }); assert.equal(fresh(w, 'player', k).firsts, undefined, 'only governors');
});
test('the works leave the building queue what it needs', () => {
  const { w } = makeWorld(), g = person(w, 'governor'), P = () => w.get('planet', fresh(w, 'player', g).planet)!; for (const id of ['farm', 'housing', 'powerplant']) doIt(w, g, 'build', { id }); doIt(w, g, 'tier_start'); w.tx(() => { P().stock.alloy = 100; }); doIt(w, g, 'tier_deliver'); assert.equal(P().stock.alloy, 72, 'housing and the power plant still have their alloy'); assert.equal(projectOf(w, P().id)!.got.alloy, 28);
});
test('an Earth-like world is first in the list, is on the map, and every world says what it is rich and poor in', () => {
  const { w } = makeWorld({ size: 'medium', seed: 11 }), art = new Art(w.D, emptyArt()), I = startInfo(w, art, ''); assert.equal(I.planet_types[0].id, 'earthlike'); assert.ok(freeWorlds(w, 'earthlike').length >= 2); assert.ok(I.free_worlds.earthlike >= 2); for (const t of I.planet_types) { assert.equal(t.ground.length, 5); assert.ok(t.catch && t.room > 0); assert.ok(t.ground.every((b: any) => ['rich', 'fair', 'poor'].includes(b.text))); }
  assert.ok(I.planet_types[0].ground.find((b: any) => b.label === 'Food').text === 'rich'); assert.ok(I.planet_types[0].ground.filter((b: any) => b.label !== 'Food').every((b: any) => b.text === 'fair'));
  const g = person(w, 'governor', { start: { gov: 'independent', type: 'earthlike' } }), me = fresh(w, 'player', g); assert.ok(JSON.stringify(allScreens(w, g.id).planet).includes('What the ground gives')); assert.equal(openingClip({ w, me, q: {}, art }, 'survey')[0].id, 'system_1'); assert.equal(openingClip({ w, me, q: {}, art }, 'planet')[0].id, 'orbit_earthlike');
});
test('a save from before opens, gets the new pace, and loses nothing', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'old-save-')), 'old.db'), A = makeWorld({ size: 'medium', seed: 11, path }), g = person(A.w, 'governor', { start: { gov: 'independent', type: 'desert' } }), t0 = A.w.now();
  A.w.tx(() => { const w = A.w, p = w.get('planet', fresh(w, 'player', g).planet)!; delete w.U.rev; delete p.supplied; for (const x of w.where('planet', x => x.type === 'earthlike')) x.type = 'rocky'; p.stock = { food: 3000, medicine: 200, metals: 600, alloy: 5 }; p.buildings = { mine: 1, factory: 1, housing: 1 }; w.get('player', g.id)!.main = { n: 1, pr: { n: 3 } };
    p.queue = [{ row: 'farm', by: g.id, job: w.job('build', t0 + 5 * HOUR, { planet: p.id, player: g.id, row: 'farm', title: 'Farm' }).id }]; const pr = w.add('project', { step: 't2', kind: 'planet', place: p.id, planet: p.id, owner: g.id, company: null, title: 'Old step', days: 5, done: 2.5, started_at: t0, last_at: t0, pace: 1, needs: w.D.bill(3600), got: { alloy: 1000, fuel: 100 }, by: {}, outside: 0, ends_at: t0 + 2.5 * DAY }); pr.job = w.job('project', pr.ends_at, { project: pr.id, planet: p.id, title: 'Old step' }).id; }); A.w.close();
  const c = new Clock(); c.t = A.c.t; const w = new World(new Data(), path, c.now); w.strict = true; assert.equal(upgrade(w), true); assert.equal(upgrade(w), false, 'once'); assert.equal(w.U.rev, SAVE_REV); const P = () => w.get('planet', fresh(w, 'player', g).planet)!, pr = projectOf(w, P().id)!; assert.ok(pr.days < 0.02); assert.equal(pr.got.alloy, 280); assert.ok(P().stock.alloy > 1000 + 5 - 280 + 700, 'what the works no longer need came back, with the supply ship on top'); assert.equal(fresh(w, 'player', g).main.pr.n, undefined); assert.ok(freeWorlds(w, 'earthlike').length > 0, 'the new kind of world is out there too');
  pass(w, c, MIN); assert.equal(P().buildings.farm, 1); doIt(w, g, 'tier_deliver'); allScreens(w, g.id); w.tx(() => { w.get('player', g.id)!.xp = 200; }); pass(w, c, 30 * MIN, MIN); assert.equal(P().tier, 2); w.close();
});
test('the landing ship is unloaded even when the clock moves while people get off', () => {
  const { w, c } = makeWorld(), now = c.now; c.now = () => ++c.t; (w as any).clock = c.now; const g = person(w, 'governor'), p = w.get('planet', fresh(w, 'player', g).planet)!; assert.ok(p.stock.alloy > 500); c.now = now;
});
test('a step that only lacks material says so once, and Home has the button for it', () => {
  const { w, c } = makeWorld(), g = person(w, 'governor'); doIt(w, g, 'tier_start'); const home = () => JSON.stringify(homePanels.flatMap(f => f({ w, me: w.get('player', g.id)!, q: {}, art: new Art(w.D, emptyArt()) } as any))); assert.match(home(), /tier_deliver/); pass(w, c, 25 * MIN, MIN);
  assert.equal(w.get('player', g.id)!.alerts.filter((a: any) => /wait for material/.test(a.text)).length, 1); doIt(w, g, 'tier_deliver'); w.tx(() => gain(w, w.get('player', g.id)!, 200)); assert.equal(w.get('planet', fresh(w, 'player', g).planet)!.tier, 2);
});
