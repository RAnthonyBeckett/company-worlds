// Tiers 7 and 8 and the five stages run on cost: what a strong and a typical company need, what sabotage does, and an old save.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makeWorld, pass, person, doIt, fresh, builders, allScreens, Clock } from './util.ts';
import { DAY, HOUR, World } from '../src/world.ts';
import { Data } from '../src/data.ts';
import { company, shipOf } from '../src/people.ts';
import { hourly } from '../src/planet.ts';
import { byCost, deliver, missing, outlook, stepRow, worth, yardRoom, burn, help } from '../src/project.ts';
import { worksOf } from '../src/sphere.ts';
import { handOut } from '../src/sphere_jobs.ts';
import { hostNotes } from '../src/host.ts';
import { upgrade } from '../src/upgrade.ts';

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
/** What the scripted governor of step 14 has standing on an Earth-like world at tier 6 by day 40. */
const GROWN = { mine: 12, factory: 12, farm: 12, housing: 18, powerplant: 2, clinic: 6, park: 6, precinct: 6, militia: 6, pharmacy: 1, deep_mine: 3, shield: 6, geothermal: 2, satellite: 1, home_fleet: 1 };
type Plan = { name: string; worlds: { type: string; from: number; more?: any }[]; ship: number; xp: number; visit: number; roles: string[]; morale: number; hits?: Record<number, number> };
/** Real worlds feeding the works each hour, real yard, real levels. The first world reaches tier 6 on its own day; captains bring ship units a day of what is short. */
function play(o: Plan, most = 1500) {
  const { w, c } = makeWorld({ seed: 5 }); (w.D.rules.combat as any).npc_raid_chance = 0; const B = builders(w), t0 = w.now(), marks: string[] = [], made: number[] = []; w.tx(() => { for (const p of w.all('player')) p.protected_until = 9e15; });
  w.tx(() => { w.get('player', B.pir.id)!.role = o.roles.includes('pirate') ? 'pirate' : 'captain'; }); const worlds: string[] = []; let burned = 0, last = '';
  for (let d = 0; d < most && !B.co().won; d++) {
    w.tx(() => {
      for (const [i, x] of o.worlds.entries()) if (x.from === d) { const p = B.P(), q = i === 0 ? p : w.add('planet', { ...structuredClone(p), id: undefined, name: `World ${i + 1}` } as any); Object.assign(q, { type: x.type, tier: 6, pop: 500, buildings: { ...GROWN, ...x.more }, queue: [], owner: B.gov.id, company: B.co().id, feed: true, health: 80, morale: o.morale, unrest: 10, crime: 10, settled_at: w.now(), refine: { metals: 100, silicates: 100, volatiles: 100, rares: 100 }, stock: {} }); worlds.push(q.id); }
      for (const p of B.all) { const m = w.get('player', p.id)!; m.last_seen = w.now(); m.xp += o.xp; m.xp_day = { day: Math.floor(w.now() / DAY), total: 1e9, seen: {} }; m.debts = {}; } B.co().trust = 50;
      for (const id of worlds) { const p = w.get('planet', id)!; p.stock.food = 20000; p.stock.medicine = 5000; p.unrest = 10; p.morale = o.morale; p.health = o.morale; p.disease = 0; }
      if (w.get('player', B.com.id)!.xp >= w.D.t.levels.rows[8].xp && !B.St().modules.some((m: any) => m.row === 'sphere_assembly')) B.St().modules.push({ id: 'sa', row: 'sphere_assembly' });
      const p = worksOf(w, B.co()); if (p) { if (o.ship && missing(p) > 1) { const all = missing(p); deliver(w, p, Object.fromEntries(Object.keys(p.needs).map(g => [g, Math.floor(o.ship * Math.max(0, p.needs[g] - (p.got[g] ?? 0)) / all)])), w.get('player', B.cap.id)!); } const q = worksOf(w, B.co()); if (q && o.hits?.[d]) burned += sum(burn(w, q, o.hits[d], 'Sabotage')); }
    });
    if (worlds.length && !worksOf(w, B.co()) && !B.co().won) try { doIt(w, B.com, 'works_start'); } catch { /* a level or the module is still missing */ }
    if (worlds.length && d % o.visit === 0) for (const id of worlds) { w.tx(() => { w.get('player', B.gov.id)!.planet = id; }); doIt(w, B.gov, 'mix_auto'); }
    if (d % 20 === 0) made.push(worlds.reduce((a, id) => a + sum(hourly(w, w.get('planet', id)!).made) * 24, 0));
    pass(w, c, DAY, 12 * HOUR); const s = `${B.co().tier}/${B.co().stages ?? 0}`; if (s !== last) { last = s; marks.push(`${s}@${d + 1}`); }
  }
  const days = B.co().won ? (B.co().won - t0) / DAY : Infinity; console.log(`${o.name}: day ${days.toFixed(0)}, worlds made ${Math.round(made.at(-1)! / 1000)}k a day at the end, tier/stage ${marks.join(' ')}${burned ? `, ${Math.round(burned / 1000)}k burned` : ''}`); return { days, burned, B, w };
}
const STRONG: Plan = { name: 'strong', worlds: [{ type: 'earthlike', from: 18 }, { type: 'super', from: 40 }], ship: 30_000, xp: 150, visit: 1, roles: ['pirate'], morale: 82 };
const TYPICAL: Plan = { name: 'typical', worlds: [{ type: 'rocky', from: 25 }, { type: 'ocean', from: 70 }], ship: 8_000, xp: 110, visit: 4, roles: [], morale: 70 };
const HUGE: Plan = { name: 'five full worlds and endless shipping', worlds: ['super', 'earthlike', 'lava', 'ocean', 'super'].map(type => ({ type, from: 14, more: { outpost: 4, moon_mine: 3 } })), ship: 1e6, xp: 400, visit: 1, roles: ['pirate'], morale: 90 };


let clean: ReturnType<typeof play> | undefined; const strongRun = () => (clean ??= play(STRONG));
test('a strong company takes about a year, a typical one longer, and nobody much less than six months', { timeout: 110_000 }, () => {
  const strong = strongRun(), typical = play(TYPICAL), huge = play(HUGE); assert.ok(strong.days > 315 && strong.days < 395, `strong ${strong.days}`); assert.ok(typical.days > strong.days + 60 && typical.days < 640, `typical ${typical.days}`); assert.ok(huge.days > 175, `fastest ${huge.days}`);
});
test('sabotage in the middle sets a strong company back, and finished stages stand', { timeout: 110_000 }, () => {
  const a = strongRun(), b = play({ ...STRONG, name: 'strong, hit three times', hits: { 130: 0.4, 205: 0.4, 280: 0.4 } }); assert.ok(b.burned > 3e6, `${b.burned}`); assert.ok(b.days > a.days + 10 && b.days < a.days + 90, `${a.days} then ${b.days}`);
});
test('one world alone gets there in the end, with nobody shipping', { timeout: 110_000 }, () => { const x = play({ ...TYPICAL, name: 'one world, no shipping', worlds: [{ type: 'earthlike', from: 20 }], ship: 0, morale: 80 }); assert.ok(x.days < 1400); });

/** A builder company with stage n under way. */
function site(n: number, path?: string) { const { w, c } = makeWorld({ seed: 5, path }); (w.D.rules.combat as any).npc_raid_chance = 0; const B = builders(w); B.stage(n); doIt(w, B.com, 'works_start'); return { w, c, B, p: () => worksOf(w, B.co())! }; }
const fill = (w: World, p: any, share: number) => { for (const g of Object.keys(p.needs)) p.got[g] = Math.floor(p.needs[g] * share); };
test('every bill names several goods, adds up, and has no days on it', () => {
  const { w } = makeWorld(); for (const s of w.D.t.tiers.steps.filter((s: any) => s.kind !== 'planet')) { assert.ok(Math.abs(sum(s.mix) - 1) < 1e-9, s.id); assert.ok(Object.values(s.mix as Record<string, number>).filter(n => n >= 0.1).length >= 4); for (const g of Object.keys(s.mix)) assert.equal(w.D.good(g).kind, 'material'); assert.ok(!s.days); }
});
test('a stage ends a day after the last load, not before, and time alone does nothing', () => {
  const { w, c, B, p } = site(2); pass(w, c, 60 * DAY, 6 * HOUR); assert.ok(p()); assert.equal(p().job, null); w.tx(() => { fill(w, p(), 1); }); pass(w, c, HOUR); assert.ok(p().job, 'being put together'); w.tx(() => { burn(w, p(), 0.1, 'Test'); }); assert.equal(p().job, null, 'a loss stops it'); pass(w, c, 3 * DAY, 6 * HOUR); assert.equal(B.co().stages, 1); w.tx(() => { fill(w, p(), 1); w.get('player', B.gov.id)!.last_seen = w.now(); }); pass(w, c, 25 * HOUR, HOUR); assert.equal(worksOf(w, B.co()), undefined); assert.equal(B.co().stages, 2);
});
test('good standing makes material go further, trouble wastes it, and the yard has a limit each day', () => {
  const { w, c, B, p } = site(1); const y = worth(w, p()); assert.ok(y > 1.1 && y <= 1.2, `${y}`); w.tx(() => { const s = { alloy: 100 }; deliver(w, p(), s, null); assert.equal(s.alloy, 0); }); assert.ok(Math.abs(p().got.alloy - 100 * y) < 1e-6);
  w.tx(() => { const k = B.co(); k.trust = 5; k.raided = [1, 2, 3, 4].map(() => w.now()); k.lost = [1, 2, 3].map(() => w.now()); k.wrath = { since: w.now(), point: B.P().point }; }); assert.equal(worth(w, p()), 0.8);
  const cap = w.D.rules.sphere.intake_per_day; w.tx(() => { deliver(w, p(), { alloy: 9e9, composite: 9e9 }, null); }); assert.ok(sum(p().got) <= cap + 1); assert.ok(yardRoom(w, p()) < 2); assert.throws(() => { w.tx(() => { w.get('player', B.gov.id)!.seat = 'planet'; B.P().stock.alloy = 5000; }); doIt(w, B.gov, 'works_give'); }, /place for now/); pass(w, c, 12 * HOUR, HOUR); assert.ok(Math.abs(yardRoom(w, p()) - cap / 2) < cap / 20);
});
test('the estimate is honest: it follows the slowest good, and says so when one is not coming at all', () => {
  const { w, B, p } = site(1); w.tx(() => { deliver(w, p(), { alloy: 100_000 }, null); }); assert.equal(outlook(w, p()).days, null); assert.deepEqual(outlook(w, p()).none.sort(), ['circuitry', 'composite', 'fuel']); assert.match(JSON.stringify(allScreens(w, B.gov.id).dyson), /No end in sight: no composite or fuel or circuitry/);
  w.tx(() => { deliver(w, p(), { composite: 20_000, fuel: 20_000, circuitry: 1000 }, null); }); const O = outlook(w, p()); assert.ok(Math.abs(O.days! - (p().needs.circuitry - p().got.circuitry) / O.rate.circuitry) < 1e-6); const s = JSON.stringify(allScreens(w, B.gov.id).dyson); assert.match(s, /About [\d,]+ days at this rate/); assert.match(s, /in the last day/); assert.match(JSON.stringify(hostNotes.map(f => f(w))), /Whole project ends/);
});
test('a finished job brings a shipment or lowers the bill, and all of them together have a limit', () => {
  const { w, p } = site(1), all = sum(p().needs); w.tx(() => { help(w, p(), 'shipment', 0.004); }); assert.ok(Math.abs(sum(p().got) - all * 0.004) < 2); w.tx(() => { help(w, p(), 'saving', 0.004); }); assert.ok(Math.abs(sum(p().needs) - all * 0.996) < 5); w.tx(() => { for (let i = 0; i < 99; i++) help(w, p(), 'saving', 0.01); }); assert.ok(sum(p().needs) > all * 0.89); assert.ok(Math.abs(p().helped - w.D.rules.sphere.help_most) < 1e-9);
});
test('a pirate who robs the yard gets away with part of it, and both sides see it go up', () => {
  const { w, B, p } = site(5), out = person(w, 'pirate'); w.tx(() => { fill(w, p(), 0.5); const s = shipOf(w, w.get('player', out.id)!)!; s.hull = 'heavy_freighter'; s.cargo = {}; handOut(w); }); const m = w.find('mission', m => m.player === out.id && m.row === 'w_against5')!; doIt(w, out, 'mission_take', { id: m.id }); const was = sum(p().got);
  w.tx(() => { w.emit('mission_done', { player: w.get('player', out.id), mission: m }); }); assert.ok(Math.abs(sum(p().got) / was - 0.94) < 0.001); assert.ok(sum(shipOf(w, fresh(w, 'player', out))!.cargo) > 1000, 'the hold is full of it'); assert.deepEqual(fresh(w, 'player', out).cue.clip, { event: 'boom', result: 'shipment' }); assert.deepEqual(fresh(w, 'player', B.gov).cue.clip, { event: 'boom', result: 'shipment' }); assert.match(JSON.stringify(allScreens(w, B.gov.id).dyson), /What was lost at the yard/);
});
test('a raid won beside the works burns the yard, and losing the station burns far more', () => {
  const { w, B, p } = site(3), raid = (place: any, goal: string) => { w.tx(() => { fill(w, p(), 0.5); w.emit('raided', { players: [], place, goal, victim: w.get('player', B.gov.id), point: place.point, npc: 'Raiders' }); }); return sum(p().got) / (sum(p().needs) / 2); }; assert.ok(Math.abs(raid(B.P(), 'sack') - 0.95) < 0.001); assert.equal(fresh(w, 'player', B.cap).cue.clip.result, 'stockpile'); assert.ok(Math.abs(raid(B.St(), 'capture') - 0.75) < 0.001); assert.equal(fresh(w, 'player', B.cap).cue.clip.result, 'stage'); assert.equal(raid(B.P(), 'protection'), 1); assert.equal(B.co().stages, 2);
});
test('the three explosions are there, in three sizes, each found by its own tag, with a credit', () => {
  const { w } = makeWorld(), credits = readFileSync('CREDITS.md', 'utf8'), rows = w.D.rows('clips').filter(r => r.event === 'boom'); assert.deepEqual(rows.map(r => r.result), ['shipment', 'stockpile', 'stage']); for (const r of rows) { assert.ok(existsSync(join('art', r.file)), r.file); for (const f of r.credit.split('; ')) assert.ok(credits.includes(f), f); }
});
test('an old save part-way through a timed stage carries on from the same place, and nothing delivered is lost', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ks-old-')), 'u.db'), A = site(3, path); A.w.tx(() => {
    const p = A.p(), needs = A.w.D.bill(810_000), t = A.w.now(); for (const k of ['by_cost', 'flow', 'lost', 'helped', 'room', 'room_at', 'assembled']) delete p[k]; Object.assign(p, { days: 35, done: 14, last_at: t, pace: 1, needs, got: Object.fromEntries(Object.entries(needs).map(([g, n]) => [g, n * 0.6])) }); p.job = A.w.job('project', t + 21 * DAY, { project: p.id, planet: null, title: p.title }).id; p.ends_at = t + 21 * DAY; }); const id = A.B.co().id, com = A.B.com.id, old = A.p().got.alloy; A.w.close();
  const c = new Clock(); c.t = A.c.t; const w = new World(new Data(), path, c.now); w.strict = true; const jobs = w.where('job', j => j.kind === 'project').length; assert.equal(jobs, 1); upgrade(w); assert.equal(upgrade(w), false, 'once'); const p = () => worksOf(w, w.get('company', id)!)!, all = stepRow(w, 'd3').materials; assert.ok(byCost(p())); assert.equal(sum(p().needs), all); assert.ok(Math.abs(sum(p().got) / all - 0.5) < 0.001, 'halfway between 40% of the time and 60% of the material'); assert.ok(p().got.alloy >= old); assert.equal(w.where('job', j => j.kind === 'project').length, 0);
  allScreens(w, com); pass(w, c, 40 * DAY, 6 * HOUR); assert.ok(p(), 'the old clock no longer ends it'); w.tx(() => { fill(w, p(), 1); w.get('player', com)!.last_seen = w.now(); }); pass(w, c, 26 * HOUR, HOUR); assert.equal(w.get('company', id)!.stages, 3); void company;
});
