import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens, builders, live, Client, emptyArt } from './util.ts';
import { DAY, HOUR, MIN } from '../src/world.ts';
import { shipOf } from '../src/people.ts';
import { frame, build, openingClip } from '../src/screens.ts';
import { worksOf } from '../src/sphere.ts';
import { startInfo } from '../src/start_info.ts';
import { hostNotes } from '../src/host.ts';
import { handOut } from '../src/sphere_jobs.ts';
import { finish as endFight } from '../src/fight.ts';
import { begin as siege, end as endSiege } from '../src/siege.ts';
import { Art } from '../src/art.ts';
import { deliver } from '../src/project.ts';

const jobs = (w: any, p: any) => w.where('mission', (m: any) => m.player === p.id && m.job), job = (w: any, p: any, row: string) => jobs(w, p).find((m: any) => m.row === row);
/** A builder company at sphere stage n, with the works begun (stage 0 is getting ready), and one outsider of each role. */
function site(n: number) {
  const { w, c } = makeWorld({ seed: 5 }); (w.D.rules.combat as any).npc_raid_chance = 0; const B = builders(w), out = Object.fromEntries(['captain', 'pirate', 'governor', 'commander'].map(r => [r, person(w, r)])) as any;
  if (n) { B.stage(n); doIt(w, B.com, 'works_start'); } else { B.tier(7); } w.tx(() => handOut(w)); const works = () => worksOf(w, B.co())!; return { w, c, B, out, works };
}
const take = (w: any, p: any, row: string) => { const m = job(w, p, row); assert.ok(m, `${row} is offered`); doIt(w, p, 'mission_take', { id: m.id }); return () => w.get('mission', m.id); };

test('every role has one job at every stage, growing as the work grows, and pirates may take either side', () => {
  const pay: Record<string, number[]> = {};
  for (let n = 0; n <= 5; n++) {
    const { w, B, out } = site(n); for (const [who, role] of [[B.cap, 'captain'], [B.gov, 'governor'], [B.com, 'commander'], [B.pir, 'pirate']] as const) { const l = jobs(w, who); assert.equal(l.length, 1, `${role}, stage ${n}`); (pay[role] ??= []).push(l[0].reward.credits); assert.ok(!/[{}]/.test(l[0].name + l[0].text), l[0].text); allScreens(w, who.id); }
    for (const role of ['captain', 'governor', 'commander', 'pirate']) { const l = jobs(w, out[role]).map((m: any) => m.row); if (n === 0) assert.deepEqual(l, [], 'nobody outside hears of it before it is news'); else if (role === 'pirate') assert.deepEqual(l.sort(), [`w_against${n}`, `w_guard${n}`]); else assert.equal(l.length, 1, `${role} outside, stage ${n}`); }
  }
  for (const [role, l] of Object.entries(pay)) for (let i = 2; i <= (role === 'governor' ? 4 : 5); i++) assert.ok(l[i] > l[i - 1], `${role} stage ${i}`);
});
test('sphere work stands beside the career and the side missions, and ends with its stage', () => {
  const { w, c, B, works } = site(1), side = () => w.where('mission', m => m.player === B.cap.id && !m.job).length; assert.ok(side() >= 3); assert.equal(fresh(w, 'player', B.cap).main.n, 1); const old = job(w, B.cap, 'w_captain1').id; doIt(w, B.cap, 'mission_drop', { id: old }); w.tx(() => handOut(w)); assert.equal(job(w, B.cap, 'w_captain1'), undefined, 'not straight back'); pass(w, c, 25 * HOUR, HOUR); assert.ok(job(w, B.cap, 'w_captain1'), 'offered again next day');
  w.tx(() => { const p = works(); w.drop('project', p.id); w.get('company', B.co().id)!.stages = 1; }); doIt(w, B.com, 'works_start'); w.tx(() => handOut(w)); assert.equal(job(w, B.cap, 'w_captain1'), undefined); assert.ok(job(w, B.cap, 'w_captain2'));
});
test('captains: signing a supplier, then hauling, with raiders waiting for the later loads', () => {
  { const { w, B, out } = site(0), m = take(w, B.cap, 'w_captain0'); w.tx(() => { w.get('player', B.cap.id)!.credits = 9000; }); doIt(w, B.cap, 'contract_post', { type: 'haul', good: 'alloy', qty: 5, reward: 100, place: B.St().id }); const k = w.find('contract', k => k.poster === B.cap.id)!; doIt(w, out.captain, 'contract_take', { id: k.id }); assert.equal(m(), undefined, 'done'); }
  for (const [n, need, met] of [[1, 4000, 0], [2, 5000, 1], [3, 6000, 2], [4, 8000, 2], [5, 10000, 4]] as const) {
    const { w, B, works } = site(n), m = take(w, B.cap, `w_captain${n}`); assert.equal(m().data.need, need); let fights = 0, wing = 0, most = 0;
    for (let i = 0; i < 12 && m(); i++) { w.tx(() => { const s = shipOf(w, w.get('player', B.cap.id)!)!; Object.assign(s, { hull: 'heavy_freighter', hp: 900, point: B.St().point, docked: null, battle: null, trip: null, cargo: { [Object.keys(works().needs)[0]]: Math.ceil(w.D.row('ships', 'heavy_freighter').hold * 0.3) }, cost: {} }); (w.D.rules.contract as any).ambush_chance = 1; w.emit('arrive', { ship: s, player: w.get('player', B.cap.id)!, point: s.point, last: true }); const b = w.find('battle', b => !b.over); if (b) { if (b.why.startsWith('They want what you')) fights++; wing = Math.max(wing, b.units.filter((u: any) => u.side === 1 && !u.owner).length); most = Math.max(most, b.units.filter((u: any) => u.side === 0).length); endFight(w, b, null); w.drop('battle', b.id); w.get('player', B.cap.id)!.battle = null; } }); }
    assert.equal(fights, met, `stage ${n}: ${fights} raiders`); if (n === 3) assert.equal(wing, 2, 'a convoy of three'); if (n === 4) assert.equal(most, 2, 'two at a time on the doorstep');
    let sent = 0; while (m() && sent < need * 2) { w.tx(() => { const s = shipOf(w, w.get('player', B.cap.id)!)!; const g = Object.keys(works().needs).find(g => (works().got[g] ?? 0) < works().needs[g])!; Object.assign(s, { docked: works().place_station, point: works().point, siege: null, cargo: { [g]: 500 }, cost: { [g]: 1 } }); }); doIt(w, B.cap, 'works_give'); sent += 500; if (sent === 500) assert.ok(m(), 'one load is not enough'); } assert.equal(m(), undefined); assert.ok(sent >= need, `${sent}`);
  }
});
test('governors: tier 8, surplus, a fifth more, a panel world, the night shift, and whether a world is spent', () => {
  { const { w, c, B } = site(0), m = take(w, B.gov, 'w_governor0'); pass(w, c, 2 * HOUR, HOUR); assert.ok(m()); B.tier(8); pass(w, c, HOUR); assert.equal(m(), undefined); }
  const run = (n: number, days: number, set: (p: any) => void, first: (w: any, B: any) => void = () => {}) => { const { w, c, B } = site(n), keep = () => w.tx(() => { const p = B.P(); p.stock.food = 9e4; p.stock.medicine = 9e3; Object.assign(p, { unrest: 5, morale: 80, disease: 0, queue: [] }); w.get('player', B.gov.id)!.last_seen = w.now(); }); keep(); const m = take(w, B.gov, `w_governor${n}`); for (let i = 0; i < 24; i++) { pass(w, c, HOUR); keep(); } assert.ok(m(), `stage ${n}: not by doing nothing`); first(w, B); w.tx(() => set(B.P())); for (let i = 0; i < days * 24 && m(); i++) { pass(w, c, HOUR); keep(); } assert.equal(m(), undefined, `stage ${n}`); };
  run(1, 8, () => {}, (w, B) => doIt(w, B.gov, 'works_feed', { on: true })); run(2, 4, p => { p.hours = 14; p.buildings.mine = (p.buildings.mine ?? 1) + 6; }); run(3, 7, p => { p.shares = { metals: 10, silicates: 80, volatiles: 5, rares: 0, food: 5 }; }); run(4, 12, p => { p.hours = 12; });
  for (const choice of ['keep', 'spend']) { const { w, B } = site(5), m = job(w, B.gov, 'w_governor5'); assert.ok(m.card); doIt(w, B.gov, 'choose', { id: m.card, choice }); assert.equal(w.get('mission', m.id), undefined); assert.ok(fresh(w, 'player', B.cap).alerts.some((a: any) => /world/.test(a.text)), 'the company hears of it'); }
});
test('commanders: the assembly module, raids that grow, three lanes for a week, and the last day', () => {
  { const { w, c, B } = site(0), m = take(w, B.com, 'w_commander0'); pass(w, c, HOUR); assert.ok(m()); B.stage(1); pass(w, c, HOUR); assert.ok(!m()); }
  for (const [n, over] of [[1, -2], [3, 0], [4, 1]] as const) { const { w, c, B } = site(n), m = take(w, B.com, `w_commander${n}`); w.tx(() => { B.St().level = 5; }); let sg: any; for (let i = 0; i < 80 && !sg; i++) { pass(w, c, HOUR); sg = w.all('siege')[0]; } assert.ok(sg, `stage ${n}: they come`); assert.equal(sg.attackers[0].level, Math.max(1, Math.min(10, B.St().level + over))); w.tx(() => endSiege(w, w.all('siege')[0], 'Beaten.', true)); assert.equal(m(), undefined); }
  { const { w, c, B } = site(2), m = take(w, B.com, 'w_commander2'); w.tx(() => { B.St().defences = w.where('point', () => true).map((p, i) => ({ id: 'd' + i, row: w.D.t.modules.defences[0].id, lane: p.id })); }); pass(w, c, 6 * DAY, 6 * HOUR); assert.ok(m()); pass(w, c, 2 * DAY, 6 * HOUR); assert.equal(m(), undefined); }
  { const { w, c, B, works } = site(5), m = take(w, B.com, 'w_commander5'); pass(w, c, 2 * DAY, 6 * HOUR); assert.equal(w.all('siege').length, 0, 'not yet'); w.tx(() => { const p = works(); for (const g of Object.keys(p.needs)) p.got[g] = p.needs[g]; p.done = p.days - 0.8; p.last_at = w.now(); p.job = w.job('project', w.now() + 20 * HOUR, { project: p.id }).id; p.ends_at = w.now() + 20 * HOUR; }); pass(w, c, 3 * HOUR, HOUR); assert.equal(w.all('siege').length, 1, 'they come on the last day'); w.tx(() => { endSiege(w, w.all('siege')[0], 'Beaten.', true); w.emit('sphere_done', { players: [w.get('player', B.com.id)], company: B.co() }); }); assert.equal(m(), undefined); }
});
test('pirates: the scouts, guarding, and working against the builders', () => {
  for (const choice of ['scare', 'sell']) { const { w, B } = site(0), m = job(w, B.pir, 'w_pirate0'), cash = fresh(w, 'player', B.pir).credits; doIt(w, B.pir, 'choose', { id: m.card, choice }); assert.equal(w.get('mission', m.id), undefined); if (choice === 'sell') { assert.ok(fresh(w, 'player', B.pir).credits > cash); assert.ok(w.read('news', 20).some((n: any) => /talking about what is being built/.test(n.text ?? JSON.stringify(n)))); } }
  /** Runs one job that hands the pirate a ship to rob or destroy, or a convoy to bring in. */
  const chase = (n: number, row: string, who: 'pir' | 'out') => {
    const { w, c, B, out } = site(n), p = who === 'pir' ? B.pir : out.pirate, m = take(w, p, row); (w.D.rules.contract as any).ambush_chance = 0;
    for (let i = 0; i < 60 && m(); i++) { pass(w, c, HOUR); const M = m(); if (!M) break; const x = w.get('ship', M.data.target), k = w.get('contract', M.data.contract);
      if (k?.state === 'taken') w.tx(() => { const s = shipOf(w, w.get('player', p.id)!)!, me = w.get('player', p.id)!; Object.assign(s, { docked: null, trip: null, battle: null, point: k.from }); w.emit('arrive', { ship: s, player: me, point: k.from }); s.point = k.to; w.emit('arrive', { ship: s, player: me, point: k.to }); });
      else if (x && !x.battle) { w.tx(() => { const s = shipOf(w, w.get('player', p.id)!)!; Object.assign(s, { hull: 'battleship', hp: 9999, shield: 9999, docked: null, trip: null, battle: null, siege: null, point: x.point, cool_until: 0, cargo: {}, parts: { shields: 100, weapons: 100, engines: 100, hold: 100 } }); w.get('player', p.id)!.battle = null; Object.assign(w.get('ship', x.id)!, { hp: 5, shield: 0 }); }); doIt(w, p, 'attack', { ship: x.id }); for (let j = 0; j < 40 && w.get('battle', fresh(w, 'player', p).battle) && !w.get('battle', fresh(w, 'player', p).battle)!.over; j++) { try { doIt(w, p, 'fight', { posture: 'hold', target: 'shields' }); } catch { pass(w, c, MIN); } } } }
    assert.equal(m(), undefined, row); return { w, p };
  };
  for (const n of [1, 2, 4, 5]) { chase(n, `w_guard${n}`, 'pir'); chase(n, `w_guard${n}`, 'out'); } for (const n of [1, 2, 5]) { const { w, p } = chase(n, `w_against${n}`, 'out'); assert.ok(fresh(w, 'player', p).stats.missions >= 1); }
  { const { w, out } = site(3), m = take(w, out.pirate, 'w_guard3'); w.tx(() => { w.emit('tribute', { player: w.get('player', out.pirate.id), place: w.find('planet', x => x.status === 'npc') }); }); assert.equal(m(), undefined); }
  { const { w, B, out } = site(3), m = take(w, out.pirate, 'w_against3'), pay = (co: any) => w.tx(() => { w.emit('protection_paid', { player: w.get('player', out.pirate.id), contract: {}, place: B.P(), place_company: co }); }); pay('somebody-else'); assert.ok(m()); pay(B.co().id); assert.equal(m(), undefined); }
  { const { w, B, out } = site(4), a = take(w, out.pirate, 'w_against4'), g = take(w, out.pirate, 'w_guard4'); assert.ok(a() && g(), 'paid by both'); w.tx(() => { w.emit('raided', { players: [w.get('player', out.pirate.id)], place: B.P(), goal: 'sack', point: B.P().point }); }); assert.equal(a(), undefined); }
});
test('outsiders of the other roles get their half, and it finishes', () => {
  const { w, out, works } = site(2), g = take(w, out.governor, 'w_outside_governor'), s = take(w, out.commander, 'w_outside_commander'), k = take(w, out.captain, 'supply_sphere'); w.tx(() => { w.emit('made', { player: w.get('player', out.governor.id), good: 'alloy', qty: 700 }); for (let i = 0; i < 30; i++) w.emit('ship_docked', { player: w.get('player', out.commander.id), station: null }); }); assert.equal(g(), undefined); assert.equal(s(), undefined);
  for (let i = 0; i < 9 && k(); i++) { w.tx(() => { const x = shipOf(w, w.get('player', out.captain.id)!)!; Object.assign(x, { docked: works().place_station, point: works().point, cargo: { [Object.keys(works().needs)[0]]: 500 }, cost: {} }); }); doIt(w, out.captain, 'works_give', { company: works().company }); } assert.equal(k(), undefined);
});
test('a failed job costs materials, never a finished stage', () => {
  { const { w, c, B, works } = site(3), m = take(w, B.gov, 'w_governor3'); w.tx(() => { works().got = { composite: 10000 }; }); w.tx(() => { const x = m(); x.ends_at = w.now() + HOUR; for (const j of w.where('job', j => j.kind === 'mission' && j.mission === x.id)) w.retime(j, x.ends_at); }); pass(w, c, 2 * HOUR, HOUR); assert.equal(m(), undefined); assert.equal(works().got.composite, 9850); assert.equal(B.co().stages, 2); assert.ok(works()); }
  { const { w, B, works } = site(3), m = take(w, B.com, 'w_commander3'); w.tx(() => { works().got = { alloy: 10000 }; w.emit('raided', { players: [], place: B.St(), goal: 'sack', point: B.St().point }); }); assert.equal(m(), undefined); assert.ok(Math.abs(works().got.alloy - 10000 * 0.95 * 0.985) <= 1, 'the raid burned some, and the failed job a little more'); assert.equal(B.co().stages, 2); }
});

test('the server keeps the Dyson screen to itself until it is earned', async () => {
  const { w, c } = makeWorld({ seed: 5 }), B = builders(w), out = person(w, 'captain', { name: 'Outside Olly' }), art = new Art(w.D, emptyArt()), see = (p: any) => { const x = { w, me: fresh(w, 'player', p), q: {}, art }; return { button: JSON.stringify(frame(x)).includes('"dyson"'), title: build(x, 'dyson').title, clip: openingClip(x, 'dyson') }; };
  B.tier(6); for (const p of [...B.all, out]) { const s = see(p); assert.equal(s.button, false); assert.equal(s.title, 'Not here'); assert.deepEqual(s.clip, []); for (const [id, x] of Object.entries(allScreens(w, p.id))) { const t = JSON.stringify(x), i = t.search(/dyson|sphere/i); if (id !== 'dyson') assert.ok(i < 0, `${id} gives it away: ${t.slice(Math.max(0, i - 100), i + 60)}`); } }
  assert.ok(JSON.stringify(build({ w, me: fresh(w, 'player', B.com), q: {}, art }, 'company')).includes('works_start'), 'the climb to tier 7 starts from the company screen'); refuses(() => doIt(w, B.com, 'module', { kind: 'modules', id: 'sphere_assembly' }), /no such thing/);
  B.tier(7); for (const p of B.all) { const s = see(p); assert.equal(s.button, true); assert.equal(s.title, 'Dyson Project'); } assert.equal(see(out).button, false);
  B.stage(1); doIt(w, B.com, 'works_start'); assert.equal(see(out).button, false, 'news alone is not enough'); refuses(() => doIt(w, out, 'works_give'), /./);
  const { app, base } = await live(w); try { const b = new Client(base); await b.call('/api/login', { name: 'Outside Olly', password: 'long enough' }); const s = await b.state('dyson'); assert.equal(s.screen.title, 'Not here'); assert.ok(!JSON.stringify(s.frame ?? s).includes('Dyson Project')); } finally { app.server.closeAllConnections?.(); app.server.close(); }
  w.tx(() => handOut(w)); const m = job(w, out, 'supply_sphere'); doIt(w, out, 'mission_take', { id: m.id }); assert.equal(see(out).button, true); const text = JSON.stringify(build({ w, me: fresh(w, 'player', out), q: {}, art }, 'dyson')); assert.ok(text.includes('Building stage 1')); assert.ok(!text.includes('Left on this step'), 'only the public stage'); pass(w, c, HOUR);
});
test('taking a contract on somebody else’s sphere opens the screen too', () => {
  const { w, B, out, works } = site(1); w.tx(() => { w.get('player', B.cap.id)!.credits = 9000; }); doIt(w, B.cap, 'contract_post', { type: 'haul', good: 'alloy', qty: 5, reward: 100, place: works().id }); assert.ok(!fresh(w, 'player', out.captain).sphere_seen); doIt(w, out.captain, 'contract_take', { id: w.find('contract', k => k.poster === B.cap.id)!.id }); assert.equal(fresh(w, 'player', out.captain).sphere_seen, true);
});

const YEAR = /\byears?\b|\b36[05]\b|endgame|projected/i;
test('nothing a player can read or receive mentions the year', async () => {
  for (const f of readdirSync('data').filter(f => f.endsWith('.json'))) { const s = readFileSync('data/' + f, 'utf8'); for (const m of s.matchAll(/"(?:text|name|known|label|cost|risk|title|tagline|effect)"\s*:\s*"([^"]*)"/g)) assert.ok(!YEAR.test(m[1]), `${f}: ${m[1]}`); }
  for (const f of readdirSync('web')) if (/\.(ts|html|css)$/.test(f)) assert.ok(!YEAR.test(readFileSync('web/' + f, 'utf8').replace(/https?:\S+/g, '')), `web/${f}`);
  for (const n of [0, 3]) { const { w, B, out } = site(n); assert.ok(!YEAR.test(JSON.stringify(startInfo(w, new Art(w.D, emptyArt()), '')))); for (const p of [...B.all, ...Object.values(out) as any[]]) for (const [id, s] of Object.entries(allScreens(w, p.id))) { const t = JSON.stringify(s).replace(/"(?:id|ends_at|at|t|until|made_at|value|max|x|y)":\s*[\d.]+/g, ''); const hit = t.match(/\byears?\b|endgame|projected|one-year/i); assert.ok(!hit, `${id}: ${hit && t.slice(Math.max(0, hit.index! - 80), hit.index! + 60)}`); } }
  const { w } = makeWorld({ seed: 5 }), { app, base } = await live(w); try { for (const u of ['/', '/app.js', '/api/start']) { const r = await fetch(base + u), t = await r.text(); assert.ok(!/\byears?\b|endgame/i.test(t), u); } } finally { app.server.closeAllConnections?.(); app.server.close(); }
});
test('the Dyson screen shows the time left on this step and no finish date', () => {
  const { w, B, works } = site(3); w.tx(() => { const p = works(); for (const g of Object.keys(p.needs)) p.got[g] = p.needs[g]; }); const s = JSON.stringify(allScreens(w, B.cap.id).dyson); assert.ok(s.includes('Left on this step')); assert.ok(s.includes('Your part in it')); assert.ok(!/finish(es)? on|Projected|whole project/i.test(s));
});
test('the host is told plainly', () => {
  const { w, B, works } = site(3); w.tx(() => { deliver(w, works(), Object.fromEntries(Object.keys(works().needs).map(g => [g, 20000])), null); }); const s = JSON.stringify(hostNotes.map(f => f(w))); assert.match(s, /about one real year/); assert.match(s, /Whole project ends/); assert.ok(s.includes(B.co().name)); assert.match(s, /20\d\d-\d\d-\d\d/); assert.match(readFileSync('README.md', 'utf8'), /about one real year/); assert.match(readFileSync('settings.json', 'utf8'), /one real year/);
});
