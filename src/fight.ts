// The round engine for ships (and for a station or world that shoots). Orders come in, sixty seconds pass, the host decides.
// Everyone who gives no order fights by their standing order, so being offline is never being helpless.
import { World, refuse, clamp, onJob, on, HOUR, DAY, MIN, type Rec } from './world.ts';
import { order, earn, cr, xp, align, trust, level, alert, alertCompany, company, mates, news, sameSide, shipOf, owe, cue, pointName, recallGear } from './people.ts';
import { openLinks, distances } from './map.ts';
import { mine, mustBeFree, shipStats, room, addCargo, used, incident, sector, learn } from './ship.ts';
import { effects, settle } from './planet.ts';
import { modEffects, cornerEffects, settleStation } from './station.ts';

const R = (w: World) => w.D.rules.combat, T = (w: World) => w.D.t.battle;
export const act_ = (w: World, me: Rec, id: string) => { const a = T(w).acts[id]; align(w, me, a.alignment); if (a.trust) trust(w, me, a.trust); };
export type Unit = { id: string; side: number; kind: 'ship' | 'place'; ref: string; owner: string | null; name: string; level: number; sh: number; hp?: number; charge: number; gone: string | null; order: any; flown?: boolean; helper?: boolean };
export const placeLevel = (p: Rec) => p.tier ?? p.level ?? 1;
/** What a place fights with. A station under attack fights with whatever covers the corner they came in at. */
export const placeGuns = (w: World, p: Rec, corner: number | undefined = p.modules && w.find('siege', g => g.target === p.id)?.corner): Record<string, number> => {
  const e=!p.modules ? effects(w,p) : corner===undefined ? modEffects(w,p) : cornerEffects(w,p,corner);
  const turrets=w.where('installation',i=>i.base===p.id&&i.row==='turret'&&i.ready);
  for(const t of turrets) e.guns=(e.guns??0)+w.D.t.modules.defences.find((r:any)=>r.id==='lane_turret').effects.guns*t.factor;
  return e;
};

/** One shape for anything that can shoot. */
export function stats(w: World, u: Unit): any {
  if (u.kind === 'ship') { const s = w.get('ship', u.ref)!, st = shipStats(w, s), P = s.parts ?? {}; return { ...st, sh_max: st.shield * (P.shields ?? 100) / 100, power: 0.35 + 0.65 * (P.weapons ?? 100) / 100, engines: P.engines ?? 100, weapons: weaponsOf(w, s) }; }
  const p = w.get('planet', u.ref) ?? w.get('station', u.ref)!, e = placeGuns(w, p), h = w.D.rows('ships')[clamp(u.level, 1, 10) - 1]; return { attack: h.attack * (0.4 + (e.guns ?? 0)), shield: h.shield * (1 + (e.defence ?? 0)), sh_max: h.shield * (1 + (e.defence ?? 0)), hull: h.hull * 2, evade: 0, jump: 0, fighters: 0, power: 1, engines: 100, level: u.level, weapons: [{ id: 'guns', label: 'Defence guns', damage: 1, shield: 1, hull: 1 }] };
}
export function weaponsOf(w: World, s: Rec): any[] { return [{ id: 'guns', label: 'Main guns', damage: 1, shield: 1, hull: 1 }, ...w.where('gear_item', g => g.ship === s.id).map(g => w.D.row('gear', g.row)).filter(g => g.weapon).map(g => ({ id: g.id, ...g.weapon }))]; }
const hpOf = (w: World, u: Unit) => (u.kind === 'ship' ? w.get('ship', u.ref)?.hp ?? 0 : u.hp!);
const hurt = (w: World, u: Unit, n: number) => { if (u.kind === 'ship') { const s = w.get('ship', u.ref)!; s.hp = Math.max(0, s.hp - n); } else u.hp = Math.max(0, u.hp! - n); };
export const hullShare = (w: World, u: Unit) => clamp(hpOf(w, u) / stats(w, u).hull, 0, 1);
export const inFight = (w: World, s: Rec): Rec | undefined => { const b = w.get('battle', s.battle); return b && !b.over ? b : undefined; };
export const battleOf = (w: World, me: Rec): Rec | undefined => w.get('battle', me.battle);
const live = (b: Rec, side: number): Unit[] => b.units.filter((u: Unit) => u.side === side && !u.gone);
const say = (b: Rec, text: string, kind = '') => { b.log.unshift({ r: b.round, text, kind }); b.log.length = Math.min(b.log.length, 60); };
const people = (w: World, b: Rec): Rec[] => [...new Set(b.units.filter((u: Unit) => u.owner).map((u: Unit) => u.owner))].map(id => w.get('player', id)!).filter(Boolean);

export function unitFor(w: World, r: Rec, side: number, id: string, helper = false): Unit {
  if (r.hull) return { id, side, kind: 'ship', ref: r.id, owner: r.owner, name: r.name, level: w.D.row('ships', r.hull).level, sh: 0, charge: 0, gone: null, order: null, helper };
  return { id, side, kind: 'place', ref: r.id, owner: r.owner ?? null, name: r.name, level: placeLevel(r), sh: 0, hp: 0, charge: 0, gone: null, order: null, helper };
}
export function enlist(w: World, b: Rec, r: Rec, side: number, helper = false): Unit {
  const u = unitFor(w, r, side, 'u' + b.units.length, helper); b.units.push(u); const st = stats(w, u); u.sh = Math.round(st.sh_max); if (u.kind === 'place') u.hp = Math.round(st.hull * (r.hp ?? r.shield ?? 100) / 100);
  if (r.hull) { if (r.busy) { w.drop('job', r.busy); r.busy = null; } r.battle = b.id; r.docked = null; r.trip = null; if (r.owner) r.cool_until = Math.max(r.cool_until ?? 0, w.now() + w.D.rules.travel.cooldown_hot_seconds * 1000); }
  const o = w.get('player', u.owner); if (o) { o.battle = b.id; } return u;
}
export function startFight(w: World, o: { point: string; a: Rec[]; b: Rec[]; why?: string; cause?: any }): Rec {
  const b = w.add('battle', { kind: 'space', point: o.point, units: [], round: 1, started_at: w.now(), log: [], over: null, why: o.why ?? '', cause: o.cause ?? null, planet: !!w.find('planet', p => p.point === o.point) }); for (const r of o.a) enlist(w, b, r, 0); for (const r of o.b) enlist(w, b, r, 1);
  incident(w, o.point); schedule(w, b); say(b, `${o.a.map(r => r.name).join(', ')} against ${o.b.map(r => r.name).join(', ')}.`);
  for (const u of b.units as Unit[]) if (u.owner) alert(w, u.owner, u.side === 1 ? `${o.a[0].name} is attacking ${u.name}${o.why ? ': ' + o.why : ''}.` : `${u.name} is in a fight.`, { kind: 'danger', screen: 'battle', ends_at: b.ends_at, key: 'battle' });
  w.emit('battle_start', { battle: b }); return b;
}
function schedule(w: World, b: Rec) { b.ends_at = w.now() + R(w).round_seconds * 1000; b.job = w.job('round', b.ends_at, { battle: b.id }).id; }
onJob('round', (w, j) => { const b = w.get('battle', j.battle); if (b && !b.over && b.job === j.id) (b.kind === 'ground' ? groundRound.f! : round)(w, b); });
onJob('battle_end', (w, j) => { const b = w.get('battle', j.battle); if (!b) return; for (const p of w.where('player', p => p.battle === b.id)) p.battle = null; w.drop('battle', b.id); });
export const groundRound: { f: ((w: World, b: Rec) => void) | null } = { f: null };

// ---- orders
order('fight', (w, me, a) => {
  const b = battleOf(w, me) ?? refuse('You are not in a fight.'); if (b.over) refuse('That fight is over.'); const G = b.kind === 'ground', B = T(w); const u = b.units.find((u: Unit) => u.owner === me.id && !u.gone) ?? refuse('You are out of this fight.');
  if (G) { const o = B.ground_orders.find((x: any) => x.id === a.order) ?? refuse('Pick an order.'); if (o.rest && (u.rest ?? 0) >= b.round) refuse('The guns in orbit are not ready again yet.'); u.order = { order: o.id }; }
  else {
    const st = stats(w, u), sp = B.specials.find((x: any) => x.id === (a.special ?? 'none')) ?? refuse('Pick a special order.'); if (sp.needs && !st[sp.needs]) refuse('Your ship cannot do that.'); if (sp.id === 'jump' && u.kind !== 'ship') refuse('This place cannot jump.');
    u.order = { target: B.targets.some((x: any) => x.id === a.target) ? a.target : 'shields', posture: B.postures.some((x: any) => x.id === a.posture) ? a.posture : 'hold', weapon: st.weapons.some((x: any) => x.id === a.weapon) ? a.weapon : 'guns', special: sp.id, foe: String(a.foe ?? '') }; u.last = u.order;
  }
  const waiting = b.units.filter((x: Unit) => !x.gone && x.owner && !x.order); if (!waiting.length) { w.drop('job', b.job); (G ? groundRound.f! : round)(w, b); return 'Orders carried out.'; }
  return 'Orders given. Waiting for the others.';
});
order('fight_done', (w, me) => { const b = battleOf(w, me); if (b && !b.over) refuse('It is not over yet.'); me.battle = null; return { open: 'home' }; });

/** What somebody who gave no order does. */
function standingOrder(w: World, b: Rec, u: Unit): any {
  const foes = live(b, 1 - u.side), me = w.get('player', u.owner), base = { weapon: 'guns', foe: '' }; if (me) { const S = me.settings, last: any = (u as any).last; return { ...base, target: S.target, posture: S.posture, special: S.special === 'none' || (S.special === 'jump' && u.kind !== 'ship') ? 'none' : S.special === 'surrender' && hullShare(w, u) > 0.4 ? 'none' : S.special, weapon: last?.weapon ?? stats(w, u).weapons.at(-1).id }; }
  const s = w.get('ship', u.ref), top = Math.max(0, ...foes.map(f => f.level)), share = hullShare(w, u); let special = 'none', posture = u.level >= top ? 'press' : 'hold';
  if(s?.watch){
    const line=w.D.t.watch.levels.find((l:any)=>l.id===s.alert);
    if(share<=line.fallback||s.unpaid){special='jump';posture='evade';}
    return {...base,target:'shields',posture,special};
  }
  if (s?.npc) { if (s.side === 'corp' || s.side === 'free') { posture = 'evade'; special = b.round === 1 ? 'help' : share < 0.35 ? 'surrender' : 'jump'; } else if (s.side === 'wanted' && share < 0.3) special = 'jump'; else if (s.side === 'republic' && !u.helper && b.round === 1) special = 'help'; if (u.helper || s.side === 'wanted') posture = 'press'; }
  return { ...base, target: s?.side === 'wanted' ? 'hold' : 'shields', posture, special };
}
export function hitChance(w: World, a: Unit, d: Unit, ao: any, dO: any, evade = 0): number { const C = R(w), P = T(w).postures, pa = P.find((x: any) => x.id === ao.posture), pd = P.find((x: any) => x.id === dO.posture); return clamp(C.hit_base + (a.level - d.level) * C.hit_per_level + clamp(pa.hit + pd.hit_by, -C.posture, C.posture) - evade, C.hit_min, C.hit_max); }

// ---- the round itself
function round(w: World, b: Rec) {
  const C = R(w); for (const u of b.units as Unit[]) if (!u.gone && u.kind === 'ship' && !w.get('ship', u.ref)) u.gone = 'destroyed';
  const all = [...live(b, 0), ...live(b, 1)], O = new Map(all.map(u => [u.id, u.order ?? standingOrder(w, b, u)])); let clip = 'exchange';
  for (const u of all) if (!u.gone) special(w, b, u, O.get(u.id));
  const blows: { from: Unit; to: Unit; dmg: number; weapon: any; o: any }[] = [];
  for (const u of all) { if (u.gone) continue; const o = O.get(u.id), foes = live(b, 1 - u.side); if (!foes.length || o.special === 'surrender' || u.charge && o.special === 'jump' && u.owner === null) continue; const f = foes.find(x => x.id === o.foe) ?? foes.sort((x, y) => hullShare(w, x) - hullShare(w, y))[0], st = stats(w, u), wp = st.weapons.find((x: any) => x.id === o.weapon) ?? st.weapons[0];
    const shots = 1 + (u.flown ? 1 : 0); for (let i = 0; i < shots; i++) { const fighter = i === 1; if (!w.chance(hitChance(w, u, f, o, O.get(f.id) ?? standingOrder(w, b, f), stats(w, f).evade))) { if (!fighter) say(b, `${u.name} fires on ${f.name} and misses.`, 'miss'); continue; } blows.push({ from: u, to: f, dmg: st.attack * st.power * wp.damage * C.damage_scale * (0.85 + w.rand() * 0.3) * (fighter ? C.fighter_damage : 1), weapon: wp, o }); } }
  if (!blows.length) clip = 'miss'; else clip = 'hit';
  for (const { from, to, dmg, weapon, o } of blows) {
    if (to.gone) continue; const had = to.sh, toShield = dmg * weapon.shield * (o.target === 'shields' ? 1.2 : 1), took = Math.min(to.sh, toShield); to.sh = Math.round(to.sh - took); const left = dmg * (1 - took / toShield) * weapon.hull * (o.target === 'shields' ? 1 : 0.8); if (left > 0) hurt(w, to, left);
    const s = w.get('ship', to.ref); if (s?.parts && o.target !== 'shields') { const st = stats(w, to), k = (took ? 0.25 : 0) * took / Math.max(1,st.sh_max) + left / st.hull; s.parts[o.target] = Math.max(0, Math.round(s.parts[o.target] - k * 100)); }
    say(b, `${from.name} hits ${to.name} with ${weapon.label.toLowerCase()} for ${Math.round(took + left)}${had && !to.sh ? '. The shields are down' : ''}.`, 'hit'); if (had && !to.sh) clip = 'shields_down';
    if (hpOf(w, to) <= (to.kind === 'place' ? stats(w, to).hull * 0.1 : 0)) { if (to.kind === 'place') { to.gone = 'silenced'; say(b, `${to.name} has stopped shooting.`, 'big'); } else { to.gone = 'destroyed'; clip = 'destroyed'; say(b, `${to.name} is destroyed.`, 'big'); kill(w, b, to, from); } }
  }
  const need = C.jump_rounds + (b.planet ? C.planet_extra_rounds : 0);
  for (const u of all) if (!u.gone && O.get(u.id).special === 'jump' && u.charge >= need) clip = leap(w, b, u) ?? clip;
  for (const u of all) u.order = null; b.round++;
  const A = live(b, 0).length, B = live(b, 1).length; if (!A || !B || b.round > C.max_rounds) finish(w, b, !A && !B ? null : !B ? 0 : !A ? 1 : null); else schedule(w, b);
  for (const p of people(w, b)) cue(p, { event: 'fight', result: clip });
}
function special(w: World, b: Rec, u: Unit, o: any) {
  if (o.special !== 'jump') u.charge = 0; const foes = live(b, 1 - u.side);
  if (o.special === 'jump') { u.charge++; if (u.charge === 1) say(b, `${u.name} is charging a jump.`); }
  if (o.special === 'fighters' && !u.flown && stats(w, u).fighters) { u.flown = true; say(b, `${u.name} launches fighters.`); }
  if (o.special === 'help') callHelp(w, b, u);
  if (o.special === 'company' && u.owner) { const me = w.get('player', u.owner)!, c = company(w, me); let n = 0; if (c) for (const m of mates(w, c.id)) { const s = shipOf(w, m); if (m.id === me.id || !s || s.battle) continue; if (s.point === b.point && !s.trip && m.settings.answer_calls !== false) { enlist(w, b, s, u.side); n++; } alert(w, m.id, `${me.name} is under fire at ${pointName(w, b.point)} and calls the company.`, { kind: 'danger', screen: 'map', key: 'call-' + b.id }); cue(m,{event:'alert',signal:'bad',location:'distress'}); } say(b, n ? `${n} company ship${n > 1 ? 's' : ''} joined ${u.name}.` : `${u.name} calls the company. Nobody is close enough yet.`); }
  if (o.special === 'surrender') { u.gone = 'surrendered'; say(b, `${u.name} surrenders.`, 'big'); const win = foes[0], s = w.get('ship', u.ref); if (win && s) loot(w, b, s, win, R(w).surrender_cargo_share, true); w.emit('surrendered', { battle: b, unit: u, to: w.get('player', win?.owner) }); for (const p of people(w, b)) cue(p, { event: 'fight', result: 'surrender' }); }
  if (o.special === 'demand') { const f = foes.find(x => x.id === o.foe) ?? foes[0], s = f && w.get('ship', f.ref), good = s?.npc && (s.side === 'corp' || s.side === 'free'); if (good && w.chance(clamp(0.2 + (u.level - f.level) * 0.12 + (1 - hullShare(w, f)) * 0.7, 0.05, 0.95))) { f.gone = 'surrendered'; say(b, `${f.name} gives up its cargo.`, 'big'); loot(w, b, s!, u, 1, true); const me = w.get('player', u.owner); if (me) { act_(w, me, 'rob'); w.emit('robbed', { player: me, npc: s }); } } else say(b, `${u.name} demands the cargo. ${f?.name ?? 'Nobody'} does not answer.`); }
}
/** Moves cargo from a beaten ship to the winner. Taken from anyone who was not wanted, it is flagged. */
function loot(w: World, b: Rec, s: Rec, win: Unit, share: number, gave: boolean) {
  const to = w.get('ship', win.ref); if (!to?.cargo) return; const hot = s.side !== 'wanted' && !(w.get('player', s.owner)?.wanted_until > w.now()), got: string[] = []; let worth = 0;
  for (const g of Object.keys(s.cargo ?? {})) { const q = Math.min(Math.floor(s.cargo[g] * share), to.owner ? room(w, to) : 1e9); if (q < 1) continue; s.cargo[g] -= q; if (s.cargo[g] < 1) delete s.cargo[g]; if (s.stolen?.[g]) { s.stolen[g] = Math.min(s.stolen[g], s.cargo[g] ?? 0); } if (to.owner) addCargo(to, g, q, 0, hot); worth += q * w.D.good(g).price; got.push(`${q} ${g}`); }
  if (got.length) say(b, `${win.name} takes ${got.join(' and ')}.`); if (to.owner && worth) { const me = w.get('player', to.owner)!; xp(w, me, 'raid', s.id); w.emit('looted', { player: me, from: s, worth, gave, hot }); } if (s.owner) alert(w, s.owner, `${win.name} took ${got.join(' and ') || 'nothing'} from you.`, { kind: 'danger', screen: 'ship' });
}
function leap(w: World, b: Rec, u: Unit): string | null {
  const C = R(w), st = stats(w, u), s = w.get('ship', u.ref)!; let clean = C.jump_clean + st.jump; clean = Math.min(clean, 1 - C.jump_damage); if (st.engines < 60) clean /= 2; const x = w.rand(); u.charge = 0;
  const rough = x >= 1 - C.jump_damage; if (x >= clean && !rough) { if (s.parts) s.parts.engines = Math.max(0, s.parts.engines - C.engine_loss_on_fail); say(b, `${u.name} tries to jump. The drive fails and the engines burn.`, 'big'); return 'jump_fail'; }
  if (rough) s.hp = Math.max(1, s.hp - st.hull * C.jump_hull_loss); s.point = w.pick(openLinks(w, s.point)); const me = w.get('player', s.owner); if (me) learn(w, me, s.point); u.gone = 'jumped'; say(b, `${u.name} jumps out${rough ? ', and comes through badly damaged' : ''}.`, 'big'); if (me) w.emit('escaped', { player: me, battle: b }); return 'escape';
}

// ---- help from outside (spec 9.2, 8)
export const killsIn = (w: World, point: string, holder: string) => (w.get('sector', 'sector-' + point)?.kills ?? []).filter((k: any) => k.holder === holder && w.now() - k.t < w.D.rules.station.kill_window_days * DAY);
export function heavyChance(w: World, point: string, shooters: Rec[]): number { const S = w.D.rules.station; let kills = 0, who = 0; for (const h of new Set(shooters.map(p => company(w, p)?.id ?? p.id))) { const k = killsIn(w, point, h).filter((k: any) => k.company !== null || k.by === h); kills += k.length; who += new Set(k.map((x: any) => x.by)).size; } return clamp(S.help_base + kills * S.help_per_kill + who * S.help_per_member, 0, S.help_max); }
export function fleet(w: World, side: 'republic' | 'dark', point: string, n: number, hull: string, name?: string): Rec[] { const F = w.D.t.factions; return Array.from({ length: n }, () => { const h = w.D.row('ships', hull); return w.add('ship', { npc: 'fleet', temp: true, side, align: side === 'republic' ? 600 : -600, name: name ?? `${side === 'republic' ? 'RSS' : 'The'} ${w.pick(F.ship_names as string[])}`, hull, owner: null, point, hp: h.hull, cargo: {}, bounty: 0 }); }); }
export const backed = (w: World, me: Rec) => (me.backed_until ?? 0) > w.now();
export function callHelp(w: World, b: Rec, u: Unit) {
  const C = R(w), foes = live(b, 1 - u.side), me = w.get('player', u.owner), s = w.get('ship', u.ref), top = Math.max(0, ...foes.map(f => f.level)), own = Math.max(...live(b, u.side).map(x => x.level)); if (u.helper) return;
  if (me && (me.helped_at ?? -1e15) > w.now() - C.help_cooldown_hours * HOUR) { say(b, `${u.name} calls for help. Help already came once today.`); return; } if ((b.helped ??= [])[u.side]) { say(b, `${u.name} calls again. Everyone who is coming has come.`); return; }
  const good = (me ? me.alignment : s?.align ?? 0) >= 0, heavy = good && w.chance(heavyChance(w, b.point, foes.map(f => w.get('player', f.owner)!).filter(Boolean))), home = good && !!w.find('station', x => x.point === b.point && x.kind === 'republic'), gap = top - own >= C.help_level_gap;
  if (!good && me) { if (!backed(w, me)) { if (!gap) { say(b, `${u.name} calls. Nobody answers.`); return; } const bill = w.D.rules.money.backing_fee * u.level * u.level; owe(w, me, 'dark', bill); alert(w, me.id, `Help came, and it is not free: you owe ${cr(bill)}.`, { kind: 'warn', screen: 'record' }); } } else if (!heavy && !gap && !home) { say(b, `${u.name} calls for help. Nobody comes: this is not hopeless enough.`); return; }
  const side = good ? 'republic' : 'dark', H = T(w).help_hulls[side], lv = clamp(top, 2, 9), hull = heavy ? H.heavy : [...H.escort].sort((x: string, y: string) => Math.abs(w.D.row('ships', x).level - lv) - Math.abs(w.D.row('ships', y).level - lv))[0], ships = fleet(w, side, b.point, heavy ? 1 : C.help_ships, hull); for (const x of ships) enlist(w, b, x, u.side, true);
  b.helped[u.side] = true; if (me) me.helped_at = w.now(); say(b, `${ships.length > 1 ? ships.length + ' ships' : 'A ' + w.D.row('ships', hull).name} answered the call for ${u.name}.`, 'big'); w.emit('reinforced', { battle: b, side: u.side, heavy }); for (const p of people(w, b)) cue(p, { event: 'fight', result: 'reinforce' });
}

// ---- kills, winners and losers
function kill(w: World, b: Rec, u: Unit, by: Unit) {
  const s = w.get('ship', u.ref)!, killer = w.get('player', by.owner), victim = w.get('player', u.owner), bad = s.npc ? s.side === 'wanted' || s.side === 'dark' : (victim!.wanted_until ?? 0) > w.now() || victim!.alignment <= -150; if (killer || !s.npc) loot(w, b, s, by, 0.5, false);
  if (killer) {
    const c = company(w, killer); if (bad) { act_(w, killer, 'kill_wanted'); if (s.bounty) { earn(w, killer, s.bounty, `Bounty on ${s.name}`); say(b, `${killer.name} collects a bounty of ${cr(s.bounty)}.`); } }
    else { act_(w, killer, 'kill_good'); const S = w.D.rules.station; if (c) trust(w, c, -S.kill_trust_company); const sec = sector(w, b.point); sec.kills = [{ t: w.now(), by: killer.id, company: c?.id ?? null, holder: c?.id ?? killer.id, name: s.name }, ...(sec.kills ?? [])].slice(0, 80); for (const x of new Set(b.units.filter((x: Unit) => x.side === by.side && x.owner && x.owner !== killer.id).map((x: Unit) => x.owner))) { const p = w.get('player', x as string)!; trust(w, p, -S.kill_trust_member / 3); } w.emit('bad_kill', { player: killer, company: c, point: b.point }); }
    xp(w, killer, 'battle_win', s.id, clamp(0.5 + (u.level - by.level) * 0.15 + 0.5, 0.3, 2)); killer.stats.kills = (killer.stats.kills ?? 0) + 1; w.emit('killed', { player: killer, ship: s, victim, bad, point: b.point });
  }
  if (victim) w.emit('lose_ship', { player: victim, ship: s, why: `${by.name} destroyed it.`, by: killer }); else { w.drop('ship', s.id); if (!s.temp && !s.guest) w.job('respawn', w.now() + w.int(2, 10) * HOUR, {}); }
}
/** Nobody on that side was beaten: every one of them jumped out. */
export const fled = (b: Rec, side: number): boolean => { const x = b.units.filter((u: Unit) => u.side === side); return x.length > 0 && x.every((u: Unit) => u.gone === 'jumped'); };
export function finish(w: World, b: Rec, winner: number | null) {
  b.over = { winner, t: w.now() }; for (const u of b.units as Unit[]) { const s = w.get('ship', u.ref); if (s) { s.battle = null; if (s.temp) w.drop('ship', s.id); else if (s.npc) { s.hp = Math.max(s.hp, 1); } } if (u.kind === 'place') { const p = w.get('station', u.ref) ?? w.get('planet', u.ref); if (p) { const pct = Math.round(u.hp! / stats(w, u).hull * 100); if (p.modules) p.hp = Math.max(10, pct); else p.shield = Math.max(0, Math.min(p.shield, pct)); } } }
  const sides = [0, 1].map(s => b.units.filter((u: Unit) => u.side === s)); for (const u of b.units as Unit[]) if (u.owner) { const p = w.get('player', u.owner)!, win = winner === u.side; alert(w, p.id, winner === null ? 'The fight broke off.' : win ? (fled(b, 1 - u.side) ? 'They ran. The field is yours, the cargo is not.' : 'You won the fight.') : u.gone === 'jumped' ? 'You got away.' : u.gone === 'surrendered' ? 'You gave up. You are still alive.' : 'You lost the fight.', { kind: win ? 'good' : 'warn', screen: 'battle', key: 'battle' }); if (win) { p.stats.wins = (p.stats.wins ?? 0) + 1; w.emit('battle_won', { player: p, battle: b, foes: sides[1 - u.side] }); } }
  b.job = null; w.job('battle_end', w.now() + 6 * HOUR, { battle: b.id }); w.emit('battle_over', { battle: b, winner });
}
onJob('respawn', w => { w.emit('respawn'); });

// ---- losing a ship: the pod always gets you out (spec 9.5)
on('lose_ship', (w, { player: me, ship: s, why, by }) => {
  const d = distances(w, s.point), near = (kind: string) => w.where('station', x => x.npc && x.kind === kind).sort((a, b) => (d.get(a.point) ?? 99) - (d.get(b.point) ?? 99))[0]?.id, R1 = near('republic'), I1 = near('independent') ?? R1;
  const gear = w.where('gear_item', g => g.ship === s.id), taken: string[] = []; for (const g of gear) { if (by && w.chance(0.35)) { g.owner = by.id; g.ship = null; g.from = 'stolen'; taken.push(w.D.row('gear', g.row).name); } else w.drop('gear_item', g.id); } if (taken.length) { alert(w, by.id, `Taken from the wreck: ${taken.join(', ')}.`, { kind: 'good', screen: 'ship' }); w.emit('stole_gear', { player: by, commissioned: gear.some(g => g.owner === by.id && w.D.row('gear', g.row).commission) }); }
  me.pod = { at: me.alignment > 0 ? R1 : me.alignment < 0 ? I1 : null, choose: me.alignment === 0 ? [R1, I1] : null, lost: { name: s.name, hull: s.hull, cargo: { ...s.cargo }, gear: gear.map(g => w.D.row('gear', g.row).name) }, why, t: w.now() };
  if (s.busy) w.drop('job', s.busy); me.ship = null; w.drop('ship', s.id); me.stats.lost = (me.stats.lost ?? 0) + 1; if (me.pod.at) learn(w, me, w.get('station', me.pod.at)!.point); alert(w, me.id, `You lost ${s.name}. The pod got you out.`, { kind: 'danger', screen: 'pod', key: 'pod' }); cue(me, { event: 'pod' }); news(w, `${me.name} lost ${s.name} at ${pointName(w, s.point)}.`, s.point, 'war');
});
order('pod_choose', (w, me, a) => { if (!me.pod?.choose?.includes(a.at)) refuse('The pod is not going there.'); me.pod.at = a.at; me.pod.choose = null; learn(w, me, w.get('station', a.at)!.point); return `The pod is heading for ${w.get('station', a.at)!.name}.`; });

// ---- starting a fight
/** Written, signed promises that stop you attacking somebody (spec 9.3: a hard lock). */
export const locked = (w: World, me: Rec, victim: string | null | undefined, place?: string): Rec | undefined => w.find('contract', k => k.type === 'protection' && k.state === 'active' && (w.get('player', k.payee) ? sameSide(w, w.get('player', k.payee)!, me) : false) && ((!!victim && k.payer === victim) || (!!place && k.place === place))) ?? w.find('contract', k => { if (k.type !== 'truce' || k.state !== 'active' || k.ends_at <= w.now()) return false; const v = victim ?? w.get('planet', place)?.owner ?? w.get('station', place)?.owner; return (k.a === me.id && k.b === v) || (k.b === me.id && k.a === v); });
export function dropGuard(w: World, me: Rec) { if (me.protected_until > w.now()) { me.protected_until = w.now(); alert(w, me.id, 'You attacked somebody, so your starter protection is over.', { kind: 'warn' }); } }
export const shootable = (w: World, x: Rec) => { const at = w.get('station', x.docked); return !x.moving && !x.trip && !inFight(w, x) && !(at?.npc); };
order('attack', (w, me, a) => {
  const s = mine(w, me); if (s.moving) refuse('You are between jumps.'); const x = w.need('ship', a.ship, 'ship'); if (x.id === s.id) refuse('That is your own ship.'); if (x.point !== s.point) refuse('They are not here any more.'); const theirs = inFight(w, x), v = w.get('player', x.owner??x.sponsor); if (v && sameSide(w, v, me)) refuse('They are on your side.'); if (locked(w, me, x.owner)) refuse('You are paid to leave them alone. Break the deal first, if you must.');
  if (theirs) { const u = theirs.units.find((u: Unit) => u.ref === x.id);
    if(!u || u.gone || theirs.point!==s.point) refuse(T(w).departed);
    mustBeFree(w, s); enlist(w, theirs, s, 1 - u.side); say(theirs, `${s.name} joins the fight.`); if (v) dropGuard(w, me); return { msg: 'You are in.', open: 'battle' }; }
  if (!shootable(w, x)) refuse(x.docked ? 'They are docked. The port would not stand for it.' : 'They are on the move.'); mustBeFree(w, s); if (v) dropGuard(w, me);
  startFight(w, { point: s.point, a: [s], b: [x], cause: { by: me.id, demand: !!a.demand } }); w.emit('attacked', { player: me, npc: x.npc ? x : null, victim: v }); return { msg: 'Weapons hot.', clip: { event: 'fight', result: 'exchange' }, open: 'battle' };
});
order('join_fight', (w, me, a) => { const s = mine(w, me), b = w.need('battle', a.id, 'fight'); mustBeFree(w, s); if (b.over || b.kind !== 'space') refuse('That fight is over.'); if (b.point !== s.point) refuse('Get there first.'); const side = Number(a.side) === 1 ? 1 : 0; for (const u of live(b, 1 - side)) { const o = w.get('player', u.owner); if (o && sameSide(w, o, me)) refuse('Your own people are on the other side.'); if (locked(w, me, u.owner)) refuse('You are paid to leave them alone.'); } enlist(w, b, s, side); say(b, `${s.name} joins the fight.`); if (live(b, 1 - side).some(u => u.owner)) dropGuard(w, me); return { msg: 'You are in.', open: 'battle' }; });

// ---- places that shoot at passing ships
order('fire_rules', (w, me, a) => { const s = w.get('station', me.station) ?? refuse('You have no station.'); s.fire = { bounty: !!a.bounty, below: clamp(Math.round(Number(a.below)) || 0, -1001, 0), companies: String(a.companies ?? '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 30) }; return 'The gunners have their orders.'; });
order('fire_on', (w, me, a) => { const s = w.get('station', me.station) ?? w.get('planet', me.planet) ?? refuse('You have no guns.'), x = w.need('ship', a.ship, 'ship'); if (x.point !== s.point) refuse('They have gone.'); const v = w.get('player', x.owner); if (v && sameSide(w, v, me)) refuse('They are on your side.'); if (!(placeGuns(w, s).guns > 0)) refuse('You have nothing to shoot with. Build turrets first.'); if (inFight(w, s) || !shootable(w, x)) refuse('Not possible just now.'); if (locked(w, me, x.owner)) refuse('You have promised to leave them alone.'); if (v) dropGuard(w, me); placeFires(w, s, x); return { msg: 'Firing.', open: 'battle' }; });
order('planet_fire', (w, me, a) => { const p = w.get('planet', me.planet) ?? refuse('You have no planet.'); p.fire = a.on ? { bounty: !!a.bounty, below: clamp(Math.round(Number(a.below)) || 0, -1001, 0), companies: [] } : null; return p.fire && !(placeGuns(w, p).guns > 0) ? 'Orders set, but there is nothing to shoot with yet. Defence satellites do that.' : 'The gunners have their orders.'; });
export function placeFires(w: World, p: Rec, x: Rec) { p.modules ? settleStation(w, p) : settle(w, p); const b = startFight(w, { point: p.point, a: [p], b: [x], cause: { by: p.owner, place: p.id } }); p.battle = b.id; return b; }
const marked = (w: World, F: any, x: Rec, v: Rec | undefined) => (F.bounty && (x.bounty > 0 || (v && !!w.find('contract', k => k.type === 'bounty' && k.target === v.id && ['open', 'taken'].includes(k.state))))) || (v ? v.alignment : x.align ?? 0) < F.below || F.companies.some((n: string) => [v?.name, company(w, v)?.name, x.name].some(y => y?.toLowerCase() === n.toLowerCase()));
function guard(w: World, x: Rec, point: string) {
  const v = w.get('player', x.owner); for (const p of [...w.where('station', s => s.point === point && !s.npc && s.fire), ...w.where('planet', q => q.point === point && !!q.fire && !!q.owner)]) { const o = w.get('player', p.owner), b = w.find('buoy', b => b.point === point && !b.secret && (b.player === p.owner || (!!p.company && b.company === p.company))); if (b && !b.on) continue; if (o && v && sameSide(w, o, v)) continue; if (o && locked(w, o, x.owner)) continue; if (!(placeGuns(w, p).guns > 0) || inFight(w, p) || !marked(w, p.fire, x, v)) continue; if (x.trip) x.trip = null; if (x.docked || inFight(w, x)) continue; placeFires(w, p, x); return; }
}
on('arrive', (w, { ship, point }) => guard(w, ship, point)); on('npc_arrive', (w, { ship, point }) => guard(w, ship, point));

// ---- Republic wrath: at ten kills in a sector, fleet after fleet (spec 8)
export const wrathHolder = (w: World, id: string) => w.get('company', id) ?? w.get('player', id);
on('bad_kill', (w, { player, company: c, point }) => { const h = c ?? player, S = w.D.rules.station; if (h.wrath || killsIn(w, point, h.id).length < S.wrath_kills) return; h.wrath = { point, since: w.now() }; w.job('wrath', w.now() + 2 * HOUR, { holder: h.id }); const t = `The Republic has had enough. Fleets are on their way to ${pointName(w, point)}, and they will keep coming.`; c ? alertCompany(w, c.id, t, { kind: 'danger', screen: 'sysdef' }) : alert(w, player.id, t, { kind: 'danger' }); for (const m of c ? mates(w, c.id) : [player]) cue(m, { event: 'wrath' }); news(w, `The Republic has declared ${h.name} an enemy after a string of killings at ${pointName(w, point)}.`, point, 'war'); });
export const endWrath = (w: World, h: Rec) => { h.wrath = null; const t = 'The Republic has called its fleets home.'; w.get('company', h.id) ? alertCompany(w, h.id, t, { kind: 'good' }) : alert(w, h.id, t, { kind: 'good' }); };
on('disowned', (w, { company: c }) => { if (c.wrath && killsIn(w, c.wrath.point, c.id).filter((k: any) => k.company).length < w.D.rules.station.wrath_kills) endWrath(w, c); });

// ---- commission: the gear is lent, and nobody mentions it (spec 10: keep this out of player text)
order('commission', (w, me) => { const C = w.D.rules.commission; if (me.commission) refuse('You already hold one.'); if (me.alignment < C.alignment) refuse(`They want an alignment of ${C.alignment}. Yours is ${me.alignment}.`); if (me.trust < C.trust) refuse(`They want trust of ${C.trust}. Yours is ${Math.round(me.trust)}.`); me.commission = { since: w.now(), fall: 0 }; w.emit('commissioned', { player: me }); news(w, `${me.name} has been given a Republic commission.`, undefined, 'politics'); return 'Commission granted. Republic yards will sell you their better gear.'; });
order('refuse_commission', (w, me) => { if (me.commission) { me.commission = null; recallGear(w, me); } w.emit('commission_refused', { player: me }); return 'You are nobody’s officer. They took it politely.'; });
const hostNote = (w: World, t: string) => { (w.U.host_log ??= []).unshift({ t: w.now(), text: t }); w.U.host_log.length = Math.min(w.U.host_log.length, 60); };
on('day', w => { const C = w.D.rules.commission; for (const me of w.where('player', p => p.commission?.fall > 0)) { const s = shipOf(w, me), n = clamp(me.commission.fall * C.attack_chance_per_point, 0, 0.9); if (!w.chance(n)) continue; hostNote(w, `${me.name}: commission slipping (fall ${me.commission.fall}, chance ${Math.round(n * 100)}% a day). Patrol sent.`); if (w.chance(C.recover_chance)) { const k = recallGear(w, me); me.commission = null; hostNote(w, `${me.name}: ${k} commissioned items recovered, commission ended.`); alert(w, me.id, 'A Republic boarding crew came through while you slept. Your commission is over, and so is their gear.', { kind: 'danger', screen: 'ship' }); } if (s) ambush(w, me, s, 'republic', 'You used to be one of theirs'); } });

/** Somebody jumps a captain who is not docked. */
export function ambush(w: World, me: Rec, s: Rec, side: 'republic' | 'dark' | 'raider', why: string, lv = w.D.row('ships', s.hull).level, o: { ships?: number; wing?: number } = {}): Rec | null {
  if (inFight(w, s) || s.docked) return null; s.trip = null; const hull = [...w.D.rows('ships')].sort((x, y) => Math.abs(x.level - lv) - Math.abs(y.level - lv))[0].id, f = fleet(w, side === 'raider' ? 'dark' : side, s.point, o.ships ?? 1, hull, side === 'raider' ? `Raider ${w.pick(w.D.t.factions.ship_names as string[])}` : undefined); if (side === 'raider') for (const x of f) { x.side = 'wanted'; x.bounty = 400 * lv; } const wing = o.wing ? fleet(w, 'republic', s.point, o.wing, 'freighter', 'Convoy freighter') : []; for (const x of wing) x.side = 'convoy'; return startFight(w, { point: s.point, a: f, b: [s, ...wing], why });
}
on('arrive', (w, { ship: s, player: me, point }) => {
  if (inFight(w, s)) return; const N = w.D.rules.npc, wanted = (me.wanted_until ?? 0) > w.now(), port = w.find('station', x => x.point === point && x.kind === 'republic'), late = (me.debts?.republic ?? 0) > w.D.rules.money.fine_patrol_at;
  if (wanted && w.chance(port ? N.pursuit_port : N.pursuit)) return void ambush(w, me, s, 'republic', 'You are wanted'); if (late && w.chance(N.debt_patrol)) return void ambush(w, me, s, 'republic', 'You owe the Republic'); const hot = me.heat && Object.values(me.heat).find((h: any) => h.point === point && h.until > w.now()); if (hot && w.chance(R(w).heat_fleet_base)) return void ambush(w, me, s, me.alignment >= 0 ? 'dark' : 'republic', 'They remember you here');
});
export { used, MIN, level };
