// Attacks on worlds and stations: orbit, bombardment, landing, result (spec 9.3, 9.4), and the fights on the ground.
import { World, refuse, clamp, onJob, on, HOUR, DAY, MIN, type Rec } from './world.ts';
import { order, earn, spend, cr, xp, align, trust, level, alert, alertCompany, company, mates, news, sameSide, shipOf, owe, cue, pointName, protectedNow } from './people.ts';
import { mine, mustBeFree, shipStats, room, addCargo, incident } from './ship.ts';
import { distances } from './map.ts';
import { settle } from './planet.ts';
import { settleStation, dockedAt, weakest, has } from './station.ts';
import { CORNERS, cornerOf } from './places.ts';
import { vacate } from './company.ts';
import { wholeNumber } from './market.ts';
import { placeLevel, placeGuns, groundRound, fleet, enlist, startFight, inFight, locked, dropGuard, act_, finish, heavyChance, backed, killsIn, wrathHolder, endWrath } from './fight.ts';

const R = (w: World) => w.D.rules.combat, T = (w: World) => w.D.t.battle;
export const placeOfId = (w: World, id: any): Rec | undefined => w.get('planet', id) ?? w.get('station', id);
export const fresh = (w: World, p: Rec) => { p.modules ? settleStation(w, p) : settle(w, p); return p; };
export const shieldOf = (p: Rec): number => (p.modules ? p.hp : p.shield) ?? 100;
const setShield = (p: Rec, n: number) => { if (p.modules) p.hp = clamp(n, 0, 100); else p.shield = clamp(n, 0, 100); };
export const siegeOf = (w: World, id: string) => w.find('siege', s => s.target === id);
export type Attacker = { player: string | null; ship: string | null; planet?: string; name: string; level: number; troops: number; siege: number; hp: number; gone?: boolean; dead?: boolean };

export const garrison = (w: World, p: Rec): number => Math.round(p.modules ? 30 + 12 * placeLevel(p) + (placeGuns(w, p).crew ?? 0) : (p.troops ?? 60 * p.tier) + (p.pop ?? 0) * R(w).militia_per_thousand);
export const defencePower = (w: World, p: Rec, corner?: number): number => { const e = placeGuns(w, p, corner); return placeLevel(p) * (1 + (e.defence ?? 0)) * (1 + 0.1 * (e.guns ?? 0)); };
export const attackPower = (a: Attacker[]): number => a.filter(x => !x.gone).reduce((n, x) => n + x.level * (1 + 0.15 * x.siege) * clamp(0.4 + x.hp / 160, 0.4, 1), 0);
/** Hours to break the shields. An equal attacker needs six at the very least. */
export const breakHours = (w: World, a: Attacker[], p: Rec): number => R(w).siege_hours_equal / clamp(attackPower(a) / Math.max(0.5, defencePower(w, p)), 0.05, R(w).siege_max_ratio);

/** Whether this can be attacked at all, in plain words. */
export function whyNot(w: World, me: Rec, p: Rec): string | null {
  if (p.npc) return 'That is not a target. The whole Republic would come.'; const o = w.get('player', p.owner??p.sponsor), mineCo = company(w, me); if ((o && sameSide(w, o, me)) || (p.company && p.company === mineCo?.id)) return 'That is on your own side.';
  if (!o && !p.company && p.status !== 'npc') return p.status === 'ruin' ? 'There is nothing left there.' : 'Nobody is there.'; if (protectedNow(w, o)) return `${o!.name} is new here and protected until their two weeks are up.`; if (locked(w, me, p.owner, p.id)) return 'You are paid to leave them alone. Break the deal first, if you must.'; if ((p.sacked_until ?? 0) > w.now()) return 'It has just been sacked. There is nothing worth taking yet.'; return null;
}
const joinAs = (w: World, me: Rec, s: Rec): Attacker => { const st = shipStats(w, s); return { player: me.id, ship: s.id, name: s.name, level: st.level, troops: st.troops, siege: st.siege, hp: Math.round(s.hp / st.hull * 100) }; };
const lock = (w: World, sg: Rec, s: Rec) => { s.siege = sg.id; s.docked = null; s.cool_until = w.now() + w.D.rules.travel.cooldown_hot_seconds * 1000; };

// ---- starting, joining, leaving
// The same steps serve a real attack and a practice one: a practice one works on a copy of the station.
export type Shot = { t: number; who: string; to: string; kind: 'shot' | 'boom' | 'lost' | 'mine' | 'shield' | 'launch' | 'hull' };
const KEY = new Set(['boom', 'lost', 'mine']);
/** Writes what happened for playing back. Long attacks keep the opening and the moments that count, so saves stay small. */
export function book(w: World, play: Shot[], ...ev: [number, string, string, Shot['kind']][]) { const most = w.D.t.battle.corner.log_most; for (const [gap, who, to, kind] of ev) if (play.length < (KEY.has(kind) ? most : most - 20)) play.push({ t: (play.at(-1)?.t ?? 0) + gap, who, to, kind }); }
const stands = (p: Rec, at: string, row: string): Rec | undefined => [...p.modules, ...p.defences].find((x: any) => x.at === at && x.row === row);
export const cornerFor = (a: any): number | undefined => (['0', '1', '2', '3'].includes(String(a)) ? Number(a) : undefined);
const dropAt = (p: Rec, at: string) => { p.defences = p.defences.filter((x: any) => x.at !== at); };
/** Mines at that corner go off under the first ship in, and are used up. Returns the share of its hull they take. */
export function mines(w: World, p: Rec, corner: number, first: Attacker, play: Shot[]): number {
  if (!p.modules) return 0; const at = 'sat' + corner; if (!stands(p, at, 'mines')) return 0; dropAt(p, at); book(w, play, [900, at, 'r0', 'mine']); const e = w.D.t.modules.defences.find((r: any) => r.id === 'mines').effects.mine; return clamp(e * placeLevel(p) / first.level, 0.1, w.D.t.battle.corner.mine_most) * 100;
}
/** One stretch of bombardment: how much shield is lost, and what share of its hull each attacker loses. */
export function strike(w: World, p: Rec, corner: number | undefined, free: Attacker[], roll: () => number): { drop: number; shares: number[] } {
  const C = R(w), e = placeGuns(w, p, corner), lv = placeLevel(p), drop = 100 / (C.siege_hours_equal * 60 / C.siege_tick_minutes) * clamp(attackPower(free) / Math.max(0.5, defencePower(w, p, corner)), 0.05, C.siege_max_ratio), each = C.siege_defence_damage * (1 + (e.guns ?? 0)) * lv / free.length; return { drop, shares: free.map(a => each * (0.6 + roll() * 0.8) / a.level * 100) };
}
/** After that stretch: the satellite turret may be gone, and the exchange goes into the log. */
export function after(w: World, p: Rec, corner: number, all: Attacker[], free: Attacker[], play: Shot[]): string | null {
  const id = (a: Attacker) => 'r' + all.indexOf(a), gun = 'gun' + corner, sat = 'sat' + corner, turret = stands(p, gun, 'turret'), small = stands(p, sat, 'sat_turret'), bay = p.modules.find((m: any) => m.row === 'hangar')?.at, live = free.filter(a => !a.gone), n = play.filter(x => x.kind === 'shield' || x.kind === 'hull').length;
  if (bay && !play.some(x => x.kind === 'launch')) book(w, play, [300, 'f0', bay, 'launch'], [180, 'f1', bay, 'launch'], [180, 'f2', bay, 'launch']);
  const guards = [turret && gun, small && sat, bay && 'f' + n % 3].filter(Boolean) as string[], far = p.modules.find((m: any) => m.row === 'turret')?.at; if (!guards.length) guards.push(far ?? 'bay0');
  guards.forEach((g, i) => book(w, play, [i ? 180 : 500, g, id(free[(n + i) % free.length]), 'shot'])); for (const a of free) if (a.dead) book(w, play, [200, guards[0], id(a), 'boom']);
  if (live.length) { const x = id(live[n % live.length]); book(w, play, [220, x, small ? sat : gun, 'shot'], shieldOf(p) > 0 && has(p, 'shield') ? [120, x, 'ring0', 'shield'] : [120, x, gun, 'hull']); }
  if (small && live.length && shieldOf(p) <= w.D.t.battle.corner.satellite_lost_at) { dropAt(p, sat); book(w, play, [250, id(live[0]), sat, 'lost']); return `The satellite turret at the ${CORNERS[corner]} corner is gone.`; } return null;
}
/** Takes hull off an attacker, and the ship with it when none is left. */
function hit(w: World, sg: Rec, p: Rec, a: Attacker, share: number, what = '') {
  const s = w.get('ship', a.ship); if (!s) { a.hp -= share; if (a.hp <= 0) { a.gone = a.dead = true; note(w, sg, what ? `${a.name}: ${what}.` : `${a.name} was driven off.`); } return; }
  s.hp -= shipStats(w, s).hull * share / 100; a.hp = Math.round(s.hp / shipStats(w, s).hull * 100); if (s.hp > 0) return; a.gone = a.dead = true; note(w, sg, `${a.name} was ${what || 'shot down by ' + p.name}.`); const o = w.get('player', a.player); if (o) w.emit('lose_ship', { player: o, ship: s, why: what ? `It flew into mines at ${p.name}.` : `The guns of ${p.name} destroyed it.`, by: w.get('player', p.owner) }); else w.drop('ship', s.id);
}
/** Keeps the last few attacks on a station for playing back. */
function keep(w: World, sg: Rec, p: Rec) {
  if (!p.modules || sg.corner === undefined) return; p.raids = [{ at: w.now(), corner: sg.corner, wave: sg.attackers.length, killed: sg.attackers.filter((a: Attacker) => a.dead).length, got_in: !!sg.got_in, by: sg.attackers.map((a: Attacker) => a.name), log: sg.play ?? [] }, ...(p.raids ?? [])].slice(0, w.D.t.battle.corner.raids_kept);
}
export function begin(w: World, p: Rec, attackers: Attacker[], o: { lead: string | null; goal: string; why?: string; npc?: string; corner?: number }): Rec {
  fresh(w, p); const corner = p.modules ? o.corner ?? weakest(w, p, () => w.rand()) : undefined, where = corner === undefined ? '' : ` They are coming in at the ${CORNERS[corner]} corner.`, sg = w.add('siege', { target: p.id, point: p.point, attackers, lead: o.lead, goal: o.goal, npc: o.npc ?? null, phase: 'orbit', started_at: w.now(), log: [], ...(corner === undefined ? {} : { corner, play: [] }) }), h = breakHours(w, attackers, p); note(w, sg, `${attackers.map(a => a.name).join(', ')} in orbit over ${p.name}. Bombardment has begun.${where}`); plan(w, sg); incident(w, p.point);
  const t = `${p.name} is under attack by ${o.why ?? attackers[0].name}. At this rate the shields last about ${h.toFixed(1)} hours.${where}`, more = { kind: 'danger' as const, screen: p.modules ? 'sysdef' : 'defence', ends_at: w.now() + Math.round(h * shieldOf(p) / 100 * HOUR), key: 'siege-' + p.id }; alert(w, p.owner??p.sponsor, t, p.sponsor?{...more,screen:'system',q:{point:p.point}}:more); if (p.company) for (const m of mates(w, p.company)) if (m.id !== p.owner) alert(w, m.id, t, { ...more, screen: 'map' }); w.emit('siege_start', { siege: sg, place: p });
  if (corner !== undefined) { const m = mines(w, p, corner, attackers[0], sg.play); if (m) { note(w, sg, `${attackers[0].name} flew into mines.`); hit(w, sg, p, attackers[0], m, 'blown up by mines'); alert(w, p.owner, `The mines at the ${CORNERS[corner]} corner went off under ${attackers[0].name}. They are used up.`, { kind: 'good', screen: 'sysdef' }); if (attackers.every(a => a.gone)) end(w, sg, 'The mines finished the attack.', true); } }
  return sg;
}
const note = (w: World, sg: Rec, text: string) => { sg.log.unshift({ t: w.now(), text }); sg.log.length = Math.min(sg.log.length, 30); };
const plan = (w: World, sg: Rec) => { sg.next = w.now() + R(w).siege_tick_minutes * MIN; sg.job = w.job('siege', sg.next, { siege: sg.id }).id; };
order('siege', (w, me, a) => {
  const s = mine(w, me); mustBeFree(w, s); const p = placeOfId(w, a.id) ?? refuse('There is nothing there.'); if (p.point !== s.point) refuse('Get there first.'); const no = whyNot(w, me, p); if (no) refuse(no); const goal = T(w).results.some((r: any) => r.id === a.goal) ? a.goal : 'sack', old = siegeOf(w, p.id);
  if (old) { if (old.phase !== 'orbit' || old.npc) refuse('Too late to join that one.'); const L = w.get('player', old.lead); old.attackers.push(joinAs(w, me, s)); lock(w, old, s); note(w, old, `${s.name} joins the attack.`); if (L) alert(w, L.id, `${me.name} has joined your attack on ${p.name}.`, { kind: 'good', screen: 'raid' }); dropGuard(w, me); return { msg: `You are in orbit with ${L?.name ?? 'the others'}.`, open: 'raid' }; }
  dropGuard(w, me); const was = joinAs(w, me, s).hp, sg = begin(w, p, [joinAs(w, me, s)], { lead: me.id, goal, why: me.name, corner: cornerFor(a.corner) }), mined = sg.attackers[0].hp < was; if (w.get('ship', s.id) && w.get('siege', sg.id)) lock(w, sg, s); w.emit('attacked', { player: me, place: p, victim: w.get('player', p.owner) }); if (!w.get('siege', sg.id)) return { msg: `Mines at the ${CORNERS[sg.corner]} corner. Your ship is gone.`, clip: { event: 'pod' }, open: 'pod' }; const hot = me.heat?.[p.id]; if (hot && hot.until > w.now() && w.chance(clamp(R(w).heat_fleet_base + R(w).heat_fleet_step * hot.n, 0, 0.95))) relief(w, sg, me.alignment >= 0 ? 'dark' : 'republic', 'They remembered you');
  return { msg: `${mined ? 'You flew into mines, and the hull took it. ' : ''}In orbit over ${p.name}. The shields will take about ${breakHours(w, sg.attackers, p).toFixed(1)} hours. It carries on while you are away.`, clip: { event: 'fight', result: 'siege' }, open: 'raid' };
});
order('siege_leave', (w, me) => { const s = mine(w, me), sg = w.get('siege', s.siege) ?? refuse('You are not attacking anything.'); if (sg.phase !== 'orbit' && sg.lead === me.id) refuse('Your troops are on the ground. Order them to withdraw.'); s.siege = null; const x = sg.attackers.find((x: Attacker) => x.ship === s.id); if (x) x.gone = true; note(w, sg, `${s.name} broke off.`); if (!sg.attackers.some((x: Attacker) => !x.gone)) end(w, sg, 'The attackers have gone.'); return 'You broke off the attack.'; });
order('siege_goal', (w, me, a) => { const sg = w.find('siege', s => s.lead === me.id) ?? refuse('You are not leading an attack.'); if (!T(w).results.some((r: any) => r.id === a.goal)) refuse('Pick a result.'); if (sg.phase === 'choice') return choose(w, sg, me, a.goal); sg.goal = a.goal; return 'Your crews know what you want.'; });

/** A friendly fleet arrives and fights the ships in orbit. */
export function relief(w: World, sg: Rec, side: 'republic' | 'dark', why: string, heavy = false): Rec | null {
  const ships = sg.attackers.filter((a: Attacker) => !a.gone && a.ship).map((a: Attacker) => w.get('ship', a.ship)).filter((s: any) => s && !inFight(w, s)) as Rec[], top = Math.max(1, ...sg.attackers.map((a: Attacker) => a.level)), H = T(w).help_hulls[side], hull = heavy ? H.heavy : [...H.escort].sort((x: string, y: string) => Math.abs(w.D.row('ships', x).level - top) - Math.abs(w.D.row('ships', y).level - top))[0];
  if (!ships.length) { for (const a of sg.attackers as Attacker[]) if (!a.gone && !a.ship) { a.hp -= 45; if (a.hp <= 0) a.gone = true; } note(w, sg, `${side === 'republic' ? 'Republic' : 'Unmarked'} ships hit the attackers.`); return null; }
  note(w, sg, `${side === 'republic' ? 'Republic ships' : 'Unmarked ships'} have arrived to break the attack.`); return startFight(w, { point: sg.point, a: fleet(w, side, sg.point, R(w).help_ships, hull), b: ships, why });
}
/** The owner calls for help against an attack on their place. */
order('call_relief', (w, me) => {
  const p = placeOfId(w, me.planet) ?? placeOfId(w, me.station) ?? refuse('You have nothing to defend.'), sg = siegeOf(w, p.id) ?? refuse('Nobody is attacking you.'), C = R(w); if ((me.helped_at ?? -1e15) > w.now() - C.help_cooldown_hours * HOUR) refuse('Help already came once today.'); const top = Math.max(...sg.attackers.map((a: Attacker) => a.level)), gap = top - placeLevel(p) >= C.help_level_gap;
  for (const m of p.company ? mates(w, p.company) : []) if (m.id !== me.id) alert(w, m.id, `${me.name} calls the company to ${p.name}, at ${pointName(w, p.point)}.`, { kind: 'danger', screen: 'map', key: 'call-' + sg.id }); me.helped_at = w.now();
  const by = sg.attackers.map((a: Attacker) => w.get('player', a.player)!).filter(Boolean), good = me.alignment >= 0 || p.gov === 'republic', heavy = good && w.chance(heavyChance(w, p.point, by)), odds = good ? clamp((gap ? 1 : 0.15) + (p.gov === 'republic' ? 0.35 : 0) + me.alignment / 2000, 0, 1) : backed(w, me) || gap ? 1 : 0;
  if (!heavy && !w.chance(odds)) return good ? 'The Republic has your call. No ships are free this time. Your company has been told.' : 'Nobody owes you anything. Your company has been told.'; if (!good && !backed(w, me)) { const n = w.D.rules.money.backing_fee * placeLevel(p) ** 2; owe(w, me, 'dark', n); alert(w, me.id, `Help came, and it is not free: you owe ${cr(n)}.`, { kind: 'warn', screen: 'record' }); }
  relief(w, sg, good ? 'republic' : 'dark', `Called in by ${me.name}`, heavy); return { msg: 'Ships are here, and shooting at them.', clip: { event: 'fight', result: 'reinforce' } };
});

// ---- bombardment
onJob('siege', (w, j) => {
  const sg = w.get('siege', j.siege); if (!sg || sg.job !== j.id) return; const p = placeOfId(w, sg.target); if (!p) return void end(w, sg, ''); fresh(w, p); if (p.modules && sg.corner === undefined) sg.corner = weakest(w, p, () => w.rand()); if (p.modules) sg.play ??= [];
  for (const a of sg.attackers as Attacker[]) if (a.ship && !a.gone) { const s = w.get('ship', a.ship); if (!s || s.point !== sg.point || s.siege !== sg.id) { a.gone = true; if (s?.siege === sg.id) s.siege = null; } }
  const here = sg.attackers.filter((a: Attacker) => !a.gone); if (!here.length) return void end(w, sg, 'The attack has been driven off.', true); const free = here.filter((a: Attacker) => !a.ship || !inFight(w, w.get('ship', a.ship)!)); if (!free.length) return void plan(w, sg);
  const { drop, shares } = strike(w, p, sg.corner, free, () => w.rand()); setShield(p, shieldOf(p) - drop); free.forEach((a: Attacker, i: number) => hit(w, sg, p, a, shares[i]));
  if (p.modules) { const t = after(w, p, sg.corner, sg.attackers, free, sg.play); if (t) { note(w, sg, t); alert(w, p.owner, t, { kind: 'warn', screen: 'sysdef' }); } }
  if (shieldOf(p) > 0) { if (!sg.attackers.some((a: Attacker) => !a.gone)) return void end(w, sg, 'The attack has been beaten off.', true); return void plan(w, sg); } land(w, sg, p);
});
function land(w: World, sg: Rec, p: Rec) {
  const here = sg.attackers.filter((a: Attacker) => !a.gone); if (!here.length) return end(w, sg, 'The attack has been beaten off.', true); if (!here.some((a: Attacker) => a.player === sg.lead)) sg.lead = here.find((a: Attacker) => a.player)?.player ?? null; sg.phase = 'landing'; sg.got_in = true; const A = here.reduce((n: number, a: Attacker) => n + a.troops, 0), top = Math.max(...here.map((a: Attacker) => a.level)); note(w, sg, `The shields are down. ${A} troops are landing.`);
  const mk = (id: string, side: number, owner: string | null, name: string, n: number, lv: number) => ({ id, side, kind: 'force', ref: '', owner, name, level: lv, n, n0: n, sh: 0, charge: 0, gone: null, order: null, rest: 0 });
  const b = w.add('battle', { kind: 'ground', point: sg.point, siege: sg.id, place: p.id, units: [mk('a', 0, sg.lead, 'Landing force', A, top), mk('d', 1, p.owner ?? null, `${p.name} garrison`, garrison(w, p), placeLevel(p))], round: 1, started_at: w.now(), log: [{ r: 0, text: `${A} troops land against ${garrison(w, p)} defenders.`, kind: 'big' }], over: null }); sg.battle = b.id;
  b.ends_at = w.now() + R(w).round_seconds * 1000; b.job = w.job('round', b.ends_at, { battle: b.id }).id; for (const id of [sg.lead, p.owner]) { const x = w.get('player', id); if (x) { x.battle = b.id; alert(w, x.id, `Fighting on the ground at ${p.name}.`, { kind: 'danger', screen: 'ground', ends_at: b.ends_at, key: 'battle' }); cue(x, { event: 'ground', result: 'advance' }); } }
}

// ---- the ground: same engine shape, different orders
export const mixOf = (w: World, lv: number, n: number, home = false) => { const B = T(w), kinds = B.units.filter((u: any) => u.id !== 'militia' && lv >= u.tier), m = B.unit_mix[kinds.length - 1]; const out = kinds.map((u: any, i: number) => ({ name: u.name, n: Math.round(n * m[i] * (home ? 0.7 : 1)), power: u.power })); if (home) out.unshift({ name: 'Militia', n: Math.round(n * 0.3), power: B.units[0].power }); return out; };
const punch = (w: World, u: any) => mixOf(w, u.level, u.n, u.side === 1).reduce((a: number, x: any) => a + x.n * x.power, 0);
/** One round on the ground. A practice raid uses it with its own dice. */
export function clash(w: World, A: any, D: any, round: number, roll: () => number) {
  const B = T(w), C = R(w), G = (id: string) => B.ground_orders.find((x: any) => x.id === id), pick = (l: string[]) => l[Math.floor(roll() * l.length)], auto = (u: any, foe: any) => { const me = w.get('player', u.owner); if (me) return me.settings.posture === 'press' ? 'push' : me.settings.posture === 'evade' ? 'dig_in' : 'hold'; return punch(w, u) > punch(w, foe) * 1.2 ? pick(['push', 'push', 'flank']) : pick(['dig_in', 'hold', 'flank']); };
  const ao = G(A.order?.order ?? auto(A, D)), od = G(D.order?.order ?? auto(D, A)), bonus = (x: any, y: any) => (x.beats.includes(y.id) ? B.beats_bonus : 1), luck = () => 0.85 + roll() * 0.3, pa = punch(w, A) * ao.deal * od.take * bonus(ao, od) * luck(), pd = punch(w, D) * od.deal * ao.take * bonus(od, ao) * luck(); for (const [u, o] of [[A, ao], [D, od]]) if (o.rest) u.rest = round + o.rest;
  const la = Math.min(A.n, Math.round(pd * C.ground_rate)), ld = Math.min(D.n, Math.round(pa * C.ground_rate)); A.n -= la; D.n -= ld; let win: number | null = null; if (ao.id === 'withdraw' || A.n <= A.n0 * C.ground_break) win = 1; else if (od.id === 'withdraw' || D.n <= D.n0 * C.ground_break) win = 0; else if (round + 1 > C.landing_rounds) win = 1; return { ao, od, la, ld, win };
}
groundRound.f = (w, b) => {
  const C = R(w), [A, D] = b.units, { ao, od, la, ld, win } = clash(w, A, D, b.round, () => w.rand()); b.log.unshift({ r: b.round, text: `Attackers: ${ao.name.toLowerCase()}. Defenders: ${od.name.toLowerCase()}. ${la} attackers and ${ld} defenders lost.`, kind: 'hit' }); A.order = D.order = null; b.round++;
  for (const u of [A, D]) { const p = w.get('player', u.owner); if (p) cue(p, { event: 'ground', result: win === null ? (u.side === 0 ? (ld >= la ? 'advance' : 'fall_back') : 'hold') : win === u.side ? 'won' : 'fall_back' }); }
  if (win === null) { b.ends_at = w.now() + C.round_seconds * 1000; b.job = w.job('round', b.ends_at, { battle: b.id }).id; return; } finish(w, b, win); const sg = w.get('siege', b.siege), p = placeOfId(w, b.place); if (!sg || !p) return; if (!p.modules && p.troops !== undefined) p.troops = Math.max(0, Math.round(p.troops * D.n / D.n0)); for (const a of sg.attackers as Attacker[]) a.troops = Math.round(a.troops * A.n / A.n0);
  if (win === 1) return end(w, sg, `${p.name} held. The landing failed.`, true); won(w, sg, p);
};
function won(w: World, sg: Rec, p: Rec) {
  sg.phase = 'choice'; note(w, sg, `${p.name} has fallen.`); const L = w.get('player', sg.lead); if (!L) return void result(w, sg, p, sg.goal, null); sg.choose_by = w.now() + R(w).choice_hours * HOUR; w.job('siege_choice', sg.choose_by, { siege: sg.id }); alert(w, L.id, `${p.name} has fallen. Decide what happens to it.`, { kind: 'good', screen: 'raid', ends_at: sg.choose_by, key: 'choice' }); alert(w, p.owner, `${p.name} has fallen. They are deciding what to do with it.`, { kind: 'danger', key: 'siege-' + p.id, screen: 'home' });
}
onJob('siege_choice', (w, j) => { const sg = w.get('siege', j.siege), p = sg && placeOfId(w, sg.target); if (!sg || !p || sg.phase !== 'choice') return; result(w, sg, p, cannot(w, sg, p, sg.goal) ? 'sack' : sg.goal, w.get('player', sg.lead)!); });
/** The rules for each result. One ship can never destroy an equal place: it takes two captains and three times its level (spec 9.3). */
export function cannot(w: World, sg: Rec, p: Rec, goal: string): string | null {
  const C = R(w), here = sg.attackers.filter((a: Attacker) => !a.gone), L = w.get('player', sg.lead); if (goal === 'destroy' && !sg.npc) { if (new Set(here.filter((a: Attacker) => a.ship).map((a: Attacker) => a.player)).size < C.destroy_players) return 'Destroying a place takes at least two captains with their ships.'; if (here.reduce((n: number, a: Attacker) => n + a.level, 0) < placeLevel(p) * C.destroy_level_factor) return `Destroying it takes ships adding up to level ${placeLevel(p) * C.destroy_level_factor}.`; }
  if (goal === 'capture') { if (!L || !company(w, L)) return 'Only a company can hold a captured place.'; } if (goal === 'protection' && !p.owner && p.status !== 'npc') return 'There is nobody there to pay you.'; return null;
}
function choose(w: World, sg: Rec, me: Rec, goal: string) { const p = placeOfId(w, sg.target)!, no = cannot(w, sg, p, goal); if (no) refuse(no); result(w, sg, p, goal, me); return { msg: `${p.name}: ${T(w).results.find((r: any) => r.id === goal).act}.`, clip: goal === 'destroy' ? { event: 'fight', result: 'destroyed' } : { event: 'raid' } }; }

export const heatHours = (w: World, levels: number, lv: number) => Math.min(R(w).heat_max_hours, R(w).heat_factor * levels / Math.max(1, lv));
function result(w: World, sg: Rec, p: Rec, goal: string, L: Rec | null) {
  const C = R(w), row = T(w).results.find((r: any) => r.id === goal), here = sg.attackers.filter((a: Attacker) => !a.gone), ps = [...new Set(here.map((a: Attacker) => a.player).filter(Boolean))].map(id => w.get('player', id)!), victim = w.get('player', p.owner??p.sponsor), vc = w.get('company', p.company) ?? company(w, victim), hours = heatHours(w, here.reduce((n: number, a: Attacker) => n + a.level, 0), placeLevel(p)); let took = 0;
  for (const a of ps) { align(w, a, row.alignment); if (row.trust) trust(w, a, row.trust); const h = ((a.heat ??= {})[p.id] ??= { n: 0 }); h.n++; h.point = p.point; h.until = w.now() + Math.round(hours * HOUR); h.name = p.name; if (goal !== 'protection') xp(w, a, 'raid', p.id, clamp(placeLevel(p) / 2, 0.5, 3)); }
  for (const s of w.where('ship', s => s.siege === sg.id)) s.siege = null; const holder = vc ?? victim; if (holder && goal !== 'protection') { (holder.raided ??= []).unshift(w.now()); holder.raided = holder.raided.slice(0, 20); }
  if (goal === 'sack') { took = loot(w, p, here, C.sack_share); p.sacked_until = w.now() + C.sack_immunity_hours * HOUR; if (p.satellites?.length && w.chance(0.4)) { p.satellites.pop(); if (holder) (holder.lost ??= []).unshift(w.now()); } p.mood = -15; p.mood_until = w.now() + 7 * DAY; }
  if (goal === 'protection') { w.add('contract', { type: 'protection', state: 'active', payer: p.owner ?? null, payee: L!.id, place: p.id, reward: C.protection_fee * placeLevel(p), every_days: C.protection_days, made_at: w.now(), ends_at: null, next_at: w.now(), trust_needed: 0, title: `Protection for ${p.name}` }); w.job('protection', w.now() + 1, { contract: w.where('contract', k => k.place === p.id && k.payee === L!.id).at(-1)!.id }); }
  if (goal === 'capture') { const c = company(w, L!)!; for (const b of w.where('buoy', b => !b.secret && b.point === p.point && ((!!p.company&&b.company===p.company)||b.player===(p.owner??p.sponsor)&&!!b.player))) w.drop('buoy', b.id); vacate(w, { type: p.modules ? 'station' : 'planet', r: p }, c); p.gov = 'independent'; p.quota = null; p.captured_until = w.now() + C.capture_unrest_days * DAY; p.morale = Math.min(p.morale ?? 50, 25); p.unrest = 80; for (const g of Object.keys(p.stock)) p.stock[g] = Math.floor(p.stock[g] * 0.6); if (holder) (holder.lost ??= []).unshift(w.now()); alertCompany(w, c.id, `${p.name} is ours. It needs somebody to run it.`, { kind: 'good', screen: 'company' }); }
  if (goal === 'destroy') { took = wreck(w, p, ps); for (const a of ps) a.wanted_until = w.now() + w.D.rules.npc.wanted_days * DAY; }
  keep(w, sg, p); setShield(p, goal === 'destroy' ? 0 : 25); note(w, sg, `${p.name} was ${row.act}.`); const who = ps.length ? ps.map(a => a.name).join(' and ') : sg.npc ?? 'Raiders'; news(w, `${who} ${goal === 'protection' ? `have made a deal over ${p.name}` : `${row.act} ${p.name}`}.`, p.point, 'war');
  if (victim) { alert(w, victim.id, `${p.name} was ${row.act} by ${who}.`, { kind: 'danger', screen: goal === 'capture' || goal === 'destroy' ? 'pod' : 'home', key: 'siege-' + p.id }); } if (vc) for (const m of mates(w, vc.id)) if (m.id !== victim?.id) alert(w, m.id, `${p.name} was ${row.act} by ${who}.`, { kind: 'danger', screen: 'company' });
  for (const a of ps) alert(w, a.id, `${p.name}: ${row.act}.${took ? ` Worth about ${cr(took)}.` : ''} Expect trouble near there for ${Math.round(hours)} hours.`, { kind: 'good', screen: 'raid', key: 'choice' }); w.emit('raided', { players: ps, place: p, goal, victim, defendingCompany: vc?.id ?? null, point: p.point, npc: sg.npc }); if (sg.job) w.drop('job', sg.job); w.drop('siege', sg.id); recover(w, p);
}
function loot(w: World, p: Rec, here: Attacker[], share: number): number {
  fresh(w, p); let worth = 0; const ships = here.map(a => w.get('ship', a.ship)).filter(Boolean) as Rec[]; const goods = w.D.goods().sort((a, b) => w.D.good(b).price - w.D.good(a).price);
  for (const g of goods) { let q = Math.floor((p.stock[g] ?? 0) * share); for (const s of ships) { if (!s.owner) continue; const k = Math.min(q, room(w, s)); if (k > 0) { addCargo(s, g, k, 0, true); p.stock[g] -= k; q -= k; worth += k * w.D.good(g).price; } } if (!ships.some(s => s.owner)) p.stock[g] = Math.max(0, (p.stock[g] ?? 0) - q); }
  const cash = Math.floor((p.till ?? 0) * share + (p.status === 'npc' ? 600 * placeLevel(p) : 0)); if (cash > 0) { if (p.till) p.till = Math.max(0, p.till - cash); const each = Math.floor(cash / Math.max(1, ships.filter(s => s.owner).length)); for (const s of ships) if (s.owner) earn(w, w.get('player', s.owner)!, each, `Taken from ${p.name}`); worth += cash; } return worth;
}
/** The end of a place. Its salvage is paid once; whoever ran it can start again elsewhere. */
export function wreck(w: World, p: Rec, to: Rec[]): number {
  const mat = p.modules ? p.modules.reduce((a: number, m: any) => a + w.D.row('modules', m.row).materials, 0) : Object.entries(p.buildings ?? {}).reduce((a, [b, n]: any) => a + w.D.row('buildings', b).materials * n, 0), value = Math.round((mat * 30 + Object.entries(p.stock ?? {}).reduce((a, [g, q]: any) => a + q * w.D.good(g).price, 0)) * 0.3); for (const a of to) earn(w, a, value / to.length, `Salvage from ${p.name}`);
  const holder = w.get('company', p.company) ?? w.get('player', p.owner); if (holder) (holder.lost ??= []).unshift(w.now()); vacate(w, { type: p.modules ? 'station' : 'planet', r: p }, null);
  for (const s of dockedAt(w, p)) s.docked = null;
  if (p.modules) { for (const r of w.where('dock_request', r => r.station === p.id)) w.drop('dock_request', r.id); w.drop('station', p.id); for (const x of w.where('planet', x => x.caretaker === p.id)) x.caretaker = null; } else { p.status = 'ruin'; p.stock = {}; p.buildings = {}; p.tier = 0; } for (const k of w.where('contract', k => k.place === p.id && ['open', 'active', 'taken'].includes(k.state))) k.state = 'void'; w.emit('place_lost', { place: p }); return value;
}
export function end(w: World, sg: Rec, text: string, beaten = false) {
  const p = placeOfId(w, sg.target); for (const s of w.where('ship', s => s.siege === sg.id)) s.siege = null; if (sg.job) w.drop('job', sg.job); w.drop('siege', sg.id); if (!p) return; keep(w, sg, p); if (text) { alert(w, p.owner, `${p.name}: ${text}`, { kind: 'good', key: 'siege-' + p.id, screen: 'home' }); for (const a of sg.attackers as Attacker[]) if (a.player) alert(w, a.player, `${p.name}: ${text}`, { screen: 'raid', key: 'choice' }); } recover(w, p);
  const o = w.get('player', p.owner); if (beaten) { if (o) { xp(w, o, 'battle_win', p.id, 1.5); w.emit('raid_survived', { player: o, place: p, above: Math.max(0, ...sg.attackers.map((a: Attacker) => a.level)) >= Math.min(10, placeLevel(p) + 1) }); } } w.emit('siege_end', { place: p });
}
/** Shields come back over about a day once the shooting stops. */
function recover(w: World, p: Rec) { if (!w.find('job', j => j.kind === 'mend' && j.place === p.id)) w.job('mend', w.now() + HOUR, { place: p.id }); }
onJob('mend', (w, j) => { const p = placeOfId(w, j.place); if (!p || p.status === 'ruin') return; if (!siegeOf(w, p.id)) setShield(p, shieldOf(p) + 5); if (shieldOf(p) < 100) w.job('mend', w.now() + HOUR, { place: p.id }); });
on('battle_over', (w, { battle: b }) => { for (const u of b.units) if (u.kind === 'place') { const p = placeOfId(w, u.ref); if (p) recover(w, p); } });

// ---- one world against another
order('war', (w, me, a) => {
  const p = fresh(w, placeOfId(w, me.planet) ?? refuse('You have no planet.')), t = placeOfId(w, a.id) ?? refuse('There is nothing there.'), no = whyNot(w, me, t); if (no) refuse(no); const wings = p.buildings.home_fleet ?? 0; if (!wings) refuse('You need a Home Fleet Wing to reach another world.'); if (w.find('job', j => j.kind === 'war' && j.planet === p.id)) refuse('Your fleet is already out.'); const n = wholeNumber(a.troops, 'troops'); if (n > p.troops) refuse(`You have ${p.troops} troops.`); const d = distances(w, p.point).get(t.point) ?? 99; const fuel = 20 * wings * Math.max(1, d); if ((p.stock.fuel ?? 0) < fuel) refuse(`The fleet needs ${fuel} fuel to get there.`);
  p.stock.fuel -= fuel; p.troops -= n; dropGuard(w, me); w.job('war', w.now() + Math.max(1, d) * w.D.rules.travel.seconds_per_jump * 1000, { planet: p.id, player: me.id, target: t.id, troops: n, wings, goal: a.goal ?? 'sack', corner: cornerFor(a.corner), title: `Home fleet to ${t.name}` }); return 'The home fleet is on its way.';
});
onJob('war', (w, j) => { const p = w.get('planet', j.planet), t = placeOfId(w, j.target), me = w.get('player', j.player); if (!p || !me) return; const no = t ? whyNot(w, me, t) ?? (siegeOf(w, t.id) ? 'Somebody else is already attacking it.' : null) : 'It is gone.'; if (no || !t) { p.troops += j.troops; return alert(w, me.id, `The home fleet turned back. ${no}`, { screen: 'defence' }); } begin(w, t, [{ player: me.id, ship: null, planet: p.id, name: `${p.name} home fleet`, level: Math.max(1, Math.round(p.tier * 0.5 + j.wings)), troops: j.troops, siege: 0, hp: 100 }], { lead: me.id, goal: j.goal, why: me.name, corner: j.corner }); });
on('raided', (w, e) => { if (e.victim) w.emit('victim_raided', e); });

// ---- trouble that comes without a player behind it
on('day', w => {
  const C = R(w); for (const p of [...w.where('planet', p => p.status === 'owned' && p.owner), ...w.where('station', s => !s.npc && s.owner)]) { const o = w.get('player', p.owner)!; if (protectedNow(w, o) || siegeOf(w, p.id)) continue; const angry = (p.republic_angry_until ?? 0) > w.now(), lv = placeLevel(p); if (!w.chance((angry ? C.npc_raid_angry : C.npc_raid_chance) * (w.get('company', p.company)?.won ? w.D.rules.sphere.winner_raid_factor : 1))) continue; const n = clamp(lv + w.int(-2, 1), 1, 9), who = angry ? 'A Republic punishment squadron' : 'Raiders'; begin(w, p, [{ player: null, ship: null, name: who, level: n, troops: 14 * n + 10, siege: 0, hp: 100 }], { lead: null, goal: 'sack', npc: who, why: who.toLowerCase() }); }
});
onJob('wrath', (w, j) => {
  const h = wrathHolder(w, j.holder), S = w.D.rules.station; if (!h?.wrath) return; const pt = h.wrath.point, last = Math.max(h.wrath.since, ...w.all('sector').flatMap(s => (s.kills ?? []).filter((k: any) => k.holder === h.id && k.company !== undefined).map((k: any) => k.t))); if (w.now() - last > S.wrath_quiet_days * DAY) return endWrath(w, h);
  const own = (p: Rec) => (w.get('company', h.id) ? p.company === h.id : p.owner === h.id), t = w.where('station', s => !s.npc && own(s) && s.point === pt)[0] ?? w.where('planet', p => own(p) && p.point === pt)[0] ?? w.where('station', s => !s.npc && own(s))[0] ?? w.where('planet', own)[0]; if (!t) return endWrath(w, h);
  if (!siegeOf(w, t.id)) begin(w, t, [0, 1, 2].map(i => ({ player: null, ship: null, name: `Republic battleship ${i + 1}`, level: 10, troops: 600, siege: 1, hp: 100 })), { lead: null, goal: 'destroy', npc: 'The Republic', why: 'a Republic battle fleet' }); w.job('wrath', w.now() + S.wrath_fleet_hours * HOUR, { holder: h.id });
});

// ---- money without a fight
order('pay_backing', (w, me) => { const lv = w.D.row('ships', shipOf(w, me)?.hull ?? 'runabout').level, n = w.D.rules.money.backing_fee * lv * lv; if (backed(w, me)) refuse('You are already paid up.'); spend(w, me, n, 'Backing'); me.backed_until = w.now() + 7 * DAY; return 'Paid. For a week, somebody will answer when you call.'; });
order('demand_tribute', (w, me, a) => {
  const s = mine(w, me); mustBeFree(w, s); const p = placeOfId(w, a.id) ?? refuse('There is nothing there.'); if (p.point !== s.point) refuse('Get there first.'); const no = whyNot(w, me, p); if (no) refuse(no); if ((p.tribute_at ?? 0) > w.now()) refuse('They have only just paid somebody.'); const lv = shipStats(w, s).level; if (p.owner) { w.emit('offer_deal', { from: me, to: w.get('player', p.owner), place: p, fee: Math.round(C_fee(w, p)) }); return 'Your terms are on their screen.'; }
  p.tribute_at = w.now() + 3 * DAY; align(w, me, -8); if (!w.chance(clamp(0.45 + (lv - placeLevel(p)) * 0.15 - me.alignment / 4000, 0.05, 0.95))) return `${p.name} says no. You can walk away, or show them you meant it.`; const n = 700 * placeLevel(p) + w.int(0, 500); earn(w, me, n, `Tribute from ${p.name}`); xp(w, me, 'raid', 'tribute' + p.id, 0.8); w.emit('tribute', { player: me, place: p }); return { msg: `${p.name} pays ${cr(n)}.`, clip: { event: 'raid' } };
});
const C_fee = (w: World, p: Rec) => R(w).protection_fee * placeLevel(p);
export { C_fee, killsIn, enlist, level, act_ };
