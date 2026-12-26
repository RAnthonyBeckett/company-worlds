// Missions: one engine that watches events and counts. Rows live in data/missions.json; triggers come from the live universe (spec 12).
import { World, refuse, clamp, on, onJob, DAY, HOUR, type Rec } from './world.ts';
import { order, earn, cr, xp, align, trust, alert, level, company, sameSide, shipOf, planetOf, stationOf, whereIs, idle, pointName } from './people.ts';
import { distances, openLinks } from './map.ts';
import { danger, shipStats, used } from './ship.ts';
import { hourly } from './planet.ts';
import { deal, fill, seatPlace } from './events.ts';
import { act_ } from './contract_help.ts';
import { STARTS, tidy } from './starts.ts';

const M = (w: World) => w.D.rules.mission;
const row = (w: World, id: string): Rec => w.D.t.missions.byId.get(id);
const at = (o: any, path: string) => path.split('.').reduce((x, k) => x?.[k], o);
const fits = (p: Rec, g: any) => Object.entries(g.min ?? {}).every(([k, v]) => (p[k] ?? 0) >= (v as number)) && Object.entries(g.max ?? {}).every(([k, v]) => (p[k] ?? 0) <= (v as number));
const worlds = (w: World, me: Rec) => w.where('planet', p => p.owner === me.id && p.status === 'owned');
const output = (w: World, me: Rec) => worlds(w, me).reduce((a, p) => { const r = hourly(w, p), sum = (o: any) => Object.values(o).reduce((x: number, y: any) => x + y, 0) as number; return a + sum(r.ore) + sum(r.made) * w.D.rules.planet.ore_per_material; }, 0);
/** Numbers a goal can read at any time. A new goal should only need one of these and a row of data. */
export const STATES: Record<string, (w: World, me: Rec, g: any, data: any) => number> = {
  tier: (w, me) => Math.max(0, ...worlds(w, me).map(p => p.tier)), system_tier: (w, me) => company(w, me)?.tier ?? 0, worlds: (w, me, g) => worlds(w, me).filter(p => fits(p, g)).length,
  lanes: (w, me) => { const s = stationOf(w, me); if (!s) return 0; const l = openLinks(w, s.point); return Math.round(l.filter(x => s.defences.some((d: any) => d.lane === x)).length / Math.max(1, l.length) * 100); },
  /** Lanes with works on them and nobody attacking. A station with fewer lanes than asked for passes when all of them are kept. */
  open_lanes: (w, me, g) => { const s = stationOf(w, me); if (!s || w.find('siege', x => x.target === s.id)) return 0; const l = openLinks(w, s.point), n = l.filter(x => s.defences.some((d: any) => d.lane === x)).length; return n === l.length ? Math.max(g.count, n) : n; },
  supply_orders: (w, me) => w.where('contract', k => k.type === 'supply' && k.taker === me.id && (k.state === 'taken' || (k.state === 'done' && w.now() - (k.done_at ?? 0) < w.D.rules.contract.supply_gap_days * DAY))).length,
  payers: (w, me) => new Set(w.where('contract', k => k.type === 'protection' && k.state === 'active' && k.payee === me.id).map(k => k.place)).size,
  payers_possible: (w, me) => w.where('planet', p => p.status === 'npc' || (p.owner && !sameSide(w, w.get('player', p.owner) ?? me, me))).length + w.where('station', s => !s.npc && s.owner && !sameSide(w, w.get('player', s.owner) ?? me, me)).length,
  /** How far a governor rules one system: the best of those they hold a world in, never asking for more worlds than their level allows. */
  ruled: (w, me, g) => { const all = worlds(w, me), good = all.filter(p => fits(p, g)), most = w.D.t.levels.rows[level(w, me) - 1].worlds ?? 1; return Math.round(100 * Math.min(good.length / g.least, Math.max(0, ...[...new Set(all.map(p => p.point))].map(pt => { const there = w.where('planet', p => p.point === pt && !['ruin', 'npc'].includes(p.status)).length, away = all.filter(p => p.point !== pt).length; return Math.min(1, good.filter(p => p.point === pt).length / Math.max(1, Math.min(there, most - away))); })))); },
  output, output_gain: (w, me, _g, data) => (worlds(w, me).some(p => p.unrest > 50) ? 0 : Math.round((output(w, me) / Math.max(1, data.base) - 1) * 100)),
  share: (w, me, g) => Math.max(0, ...worlds(w, me).map(p => Math.round(100 * (p.shares[g.of] ?? 0) / (Object.values(p.shares).reduce((a: number, b: any) => a + b, 0) as number || 1)))),
  feeding: (w, me, _g, data) => worlds(w, me).filter(p => p.feed && p.point === data.works_point).length, module: (w, me, g) => { const c = company(w, me); return w.where('station', s => (c ? s.company === c.id : s.owner === me.id) && s.modules?.some((m: any) => m.row === g.of)).length; },
};
const matches = (e: any, where: any, data: any) => Object.entries(where ?? {}).every(([k, v]) => at(e, k) === (typeof v === 'string' && v[0] === '$' ? data[v.slice(1)] : v));
/** Adds one event to a goal's progress. pr holds {n, seen, log, since}. */
export function count(w: World, goal: any, pr: any, e: any, data: any): boolean {
  if (goal.reset && goal.reset.on === e.ev && matches(e, goal.reset.where, data)) pr.since = null;
  if (!goal.on || !(Array.isArray(goal.on) ? goal.on.includes(e.ev) : goal.on === e.ev) || !matches(e, goal.where, data)) return false; for (const [k, v] of Object.entries(goal.min ?? {})) if (!(at(e, k) >= (v as number))) return false;
  if (goal.distinct) { const v = at(e, goal.distinct); (pr.seen ??= []).includes(v) || pr.seen.push(v); pr.n = pr.seen.length; } else if (goal.within_days) { (pr.log ??= []).push(w.now()); recent(w, goal, pr); } else pr.n = (pr.n ?? 0) + (goal.sum ? at(e, goal.sum) ?? 0 : 1); return true;
}
const recent = (w: World, goal: any, pr: any) => { pr.log = (pr.log ?? []).filter((t: number) => w.now() - t < goal.within_days * DAY); pr.n = pr.log.length; };
export const target = (w: World, me: Rec, goal: any, data: any = {}): number => { const n = goal.scale?.[w.U.size] ?? (typeof goal.count === 'string' ? data[goal.count.slice(1)] : goal.count ?? 1); return goal.cap ? Math.min(n, Math.max(1, STATES[goal.cap](w, me, goal, data))) : n; };
/** Reads a goal that looks at how things stand. True when it is met, and has been for as long as it asks. */
function stands(w: World, me: Rec, goal: any, pr: any, data: any): boolean {
  if (goal.within_days) recent(w, goal, pr); if (!goal.state) return false; pr.n = STATES[goal.state](w, me, goal, data); if (pr.n < target(w, me, goal, data)) { pr.since = null; return false; } pr.since ??= w.now(); return w.now() - pr.since >= (goal.hold_days ?? 0) * DAY;
}
/** What a screen shows for a goal: how much, of how much, and for how long it has held. */
export function progress(w: World, me: Rec, goal: any, pr: any, data: any = {}): { have: number; need: number; text: string } {
  const need = target(w, me, goal, data), have = Math.min(need, Math.floor(pr?.n ?? 0)), days = pr?.since ? Math.floor((w.now() - pr.since) / DAY) : 0; return { have, need, text: `${have.toLocaleString('en-US')} of ${need.toLocaleString('en-US')}${goal.hold_days ? `, held ${days} of ${goal.hold_days} days` : ''}` };
}

// ---- the main line: one chapter per level, for the role you joined as
export const mainRow = (w: World, me: Rec): Rec | undefined => w.D.rows('missions').find(r => r.main === me.role && r.level === (me.main?.n ?? 1));
/** A chapter's words, with the number this universe asks for. */
export const told = (w: World, me: Rec, r: Rec) => { const d = { n: target(w, me, r.goal) }; return { name: fill(r.name, d), text: fill(r.text, d) }; };
function mainDone(w: World, me: Rec, r: Rec) {
  const { name } = told(w, me, r);
  const pay = Math.round(M(w).main_reward * r.level ** 1.6); earn(w, me, pay, `Main mission: ${name}`); xp(w, me, 'main_mission', r.id); me.main_done_at = w.now(); me.main = { n: r.level + 1, n0: 0 }; alert(w, me.id, `Main mission finished: ${name}. ${cr(pay)}.`, { kind: 'good', screen: 'missions' }); w.emit('main_done', { player: me, row: r.id }); wake(w, me);
}
/** Some goals need the universe to do something first. The row says what, how soon and how often. */
function wake(w: World, me: Rec) { const r = mainRow(w, me); if (!r || level(w, me) < r.level) return; me.main ??= { n: 1 }; if (me.main.woke) return; me.main.woke = true; if (r.start) set(w, me, r.start, { main: r.id }); }
export function set(w: World, me: Rec, s: any, of: { main?: string; mission?: string }) { const [a, b] = s.first_hours ?? [0, 0]; w.job('mission_start', w.now() + (b ? w.int(a * 60, b * 60) * 60_000 : 0), { player: me.id, ...of }); }
onJob('mission_start', (w, j) => {
  const me = w.get('player', j.player), m = w.get('mission', j.mission), r = j.main ? me && mainRow(w, me) : m && row(w, m.row); if (!me || !r?.start || (j.main ? r.id !== j.main : m?.state !== 'active')) return; const s = r.start, p = s.last_hours && w.get('project', m?.data.project), late = !s.last_hours || (p?.job && p.ends_at - w.now() <= s.last_hours * HOUR);
  const done = late && STARTS[s.kind](w, me, s, m); if (done && !s.every_days) return; w.job('mission_start', w.now() + (done ? s.every_days * DAY : HOUR), { player: j.player, main: j.main, mission: j.mission });
});
onJob('mission_raid', (w, j) => { const me = w.get('player', j.player); if (me?.main) { me.main.woke = false; wake(w, me); } }); // saves made before starts were data
on('level_up', (w, { player }) => { const me = w.get('player', player); if (me) wake(w, me); });

// ---- every event passes through here
on('*', (w, e) => {
  const who: Rec[] = e.players ?? (e.player?.name ? [e.player] : []); for (const p of who) {
    if (!p.id) continue; const me = w.get('player', p.id); if (!me) continue; const r = mainRow(w, me);
    if (r && level(w, me) >= r.level && count(w, r.goal, (me.main ??= { n: 1 }).pr ??= {}, e, {}) && me.main.pr.n >= target(w, me, r.goal)) mainDone(w, me, r);
    for (const m of w.where('mission', m => m.player === me.id && m.state === 'active')) { const g = row(w, m.row).goal; if (g && count(w, g, m.pr, e, m.data) && m.pr.n >= target(w, me, g, m.data)) finish(w, me, m); }
    if (e.ev === 'card_done') { const m = w.find('mission', m => m.player === me.id && m.card === e.id); if (m) finish(w, me, m); }
    const T = w.D.t.missions.tutorial[me.seat]?.[me.tutorial]; if (T?.goal && me.tutorial >= 0 && count(w, T.goal, {}, e, {})) step(w, me);
  }
});
on('hour', w => { for (const me of w.where('player', p => idle(w, p) < M(w).active_days * DAY && !p.removed)) { checkState(w, me); wake(w, me); topUp(w, me); } });
export function checkState(w: World, me: Rec) {
  const r = mainRow(w, me); if (r && level(w, me) >= r.level && stands(w, me, r.goal, (me.main ??= { n: 1 }).pr ??= {}, {})) mainDone(w, me, r);
  for (const m of w.where('mission', m => m.player === me.id && m.state === 'active')) { const g = row(w, m.row).goal; if (g && stands(w, me, g, m.pr, m.data)) finish(w, me, m); }
}

// ---- side missions
export const openSide = (w: World, me: Rec) => w.where('mission', m => m.player === me.id && !m.job && ['offered', 'active'].includes(m.state));
/** Work on a sphere stands beside the ordinary side missions and takes no room from them. */
export const sphereJobs = (w: World, me: Rec) => w.where('mission', m => m.player === me.id && !!m.job);
export const dropMission = (w: World, m: Rec) => { tidy(w, m); w.drop('mission', m.id); };
/** Offers a mission to one player. data fills the text and the goal. */
export function offer(w: World, me: Rec, id: string, data: any = {}): Rec | null {
  const r = row(w, id); if (r.seat !== 'any' && r.seat !== me.seat) return null; const open = openSide(w, me); if (r.sphere ? sphereJobs(w, me).some(m => m.row === id) : open.some(m => m.row === id && (r.quick || r.filler || (m.data.place === data.place && m.data.point === data.point && m.data.target === data.target)))) return null; if (!r.sphere && !r.quick && open.length >= M(w).side_max_open) { const old = open.find(m => m.state === 'offered' && row(w, m.row).filler); if (!old || r.filler) return null; w.drop('mission', old.id); } // a quick one always fits: there must be one on offer
  const p = w.get('planet', data.place) ?? w.get('station', data.place), show = { ...data, place: p?.name ?? data.place, point: data.point ? pointName(w, data.point) : undefined, good: data.good ? w.D.good(data.good).name.toLowerCase() : undefined }; const reward = { ...r.reward }; if (reward.credits) reward.credits = Math.round(reward.credits * level(w, me) ** M(w).reward_growth); const m = w.add('mission', { row: id, player: me.id, state: 'offered', name: fill(r.name, show), text: fill(r.text, show), data, pr: { n: 0 }, reward, made_at: w.now(), ends_at: w.now() + r.hours * HOUR, card: null, ...(r.sphere ? { job: true } : {}) }); w.job('mission', m.ends_at, { mission: m.id });
  if (r.card) { const c = deal(w, me, r.card, { ...show, place: show.place ?? undefined, other_id: data.other_id, corp: data.corp }); if (!c) { w.drop('mission', m.id); return null; } m.card = c.id; m.state = 'active'; } else if (r.side || r.sphere) alert(w, me.id, `${m.name}. ${m.text}`.slice(0, 170), { screen: 'missions' }); return m;
}
function finish(w: World, me: Rec, m: Rec) {
  m.state = 'done'; const R = m.reward; if (R.credits) earn(w, me, R.credits, m.name); if (R.align) align(w, me, R.align); if (R.trust) trust(w, me, R.trust); const r = row(w, m.row); xp(w, me, 'mission', m.row, r.quick ? 0.35 : r.card ? 0.4 : 1); if (!r.card) alert(w, me.id, `${m.name}: done.${R.credits ? ` ${cr(R.credits)} paid.` : ''}`, { kind: 'good', screen: 'missions' }); dropMission(w, m); me.stats.missions = (me.stats.missions ?? 0) + 1; w.emit('mission_done', { player: me, row: m.row, mission: m }); topUp(w, me);
}
onJob('mission', (w, j) => { const m = w.get('mission', j.mission); if (!m) return; const me = w.get('player', m.player); if (m.state === 'active' && !m.card && me) failed(w, me, m, 'out of time'); else dropMission(w, m); if (me) topUp(w, me); });
/** A mission that went wrong costs a little trust, and whatever the row says under fail. */
export function failed(w: World, me: Rec, m: Rec, why: string) { trust(w, me, -1); alert(w, me.id, `${m.name}: ${why}.`, { kind: 'warn', screen: 'missions' }); w.emit('mission_failed', { player: me, mission: m, row: row(w, m.row) }); dropMission(w, m); }
order('mission_take', (w, me, a) => { const m = w.need('mission', a.id, 'mission'); if (m.player !== me.id || m.state !== 'offered') refuse('That is not on offer.'); m.state = 'active'; const r = row(w, m.row); if (r.measure) m.data.base = STATES[r.measure](w, me, r.goal, m.data); if (r.start) set(w, me, r.start, { mission: m.id }); w.emit('mission_taken', { player: me, mission: m, row: r }); return `Taken. ${m.text}`; });
order('mission_drop', (w, me, a) => { const m = w.need('mission', a.id, 'mission'); if (m.player !== me.id || m.card) refuse('That one needs an answer.'); if (m.state === 'active') trust(w, me, -1); w.emit('mission_dropped', { player: me, mission: m }); dropMission(w, m); topUp(w, me, m.row); return m.state === 'active' ? 'Dropped. It cost you a point of trust.' : 'Declined.'; });

/** At least three on offer or under way at all times, one of them quick (spec 12.2). */
export function topUp(w: World, me: Rec, not = '') {
  if (me.removed) return; const rows = w.D.rows('missions'), mineRows = rows.filter(r => r.seat === me.seat), quick = () => openSide(w, me).some(m => row(w, m.row).quick);
  const shuffled = (l: Rec[]) => l.map(r => [w.rand() + (r.id === not ? 5 : 0), r] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  if (!quick()) for (const r of shuffled(mineRows.filter(r => r.quick))) if (offer(w, me, r.id, dataFor(w, me, r.id) ?? {})) break; for (const r of shuffled(mineRows.filter(r => r.filler))) { if (openSide(w, me).length >= M(w).side_minimum) break; const d = dataFor(w, me, r.id); if (d) offer(w, me, r.id, d); }
  for (const r of shuffled(mineRows.filter(r => r.quick))) { if (openSide(w, me).length >= M(w).side_minimum) break; offer(w, me, r.id, dataFor(w, me, r.id) ?? {}); }
}
function dataFor(w: World, me: Rec, id: string): any {
  const lv = level(w, me), s = shipOf(w, me); if (id === 'hunt') { const t = w.where('ship', x => x.side === 'wanted' && !x.temp && w.D.row('ships', x.hull).level <= lv + 1); if (!t.length) return null; const x = w.pick(t); return { target: x.id, target_name: x.name, point: x.point }; }
  if (id === 'courier') { const from = whereIs(w, me), d = distances(w, from), l = [...d].filter(([, n]) => n === 2).map(x => x[0]); return { point: w.pick(l.length ? l : [...d.keys()].slice(1)) }; } if (id === 'ore_run') return { need: Math.round((s ? shipStats(w, s).hold : 50) * 0.5) }; if (id === 'sell_run') return { need: 60 * (planetOf(w, me)?.tier ?? 1) ** 2 }; if (id === 'traffic') return { need: 6 + 2 * lv }; return {};
}
on('joined', (w, { player: me }) => { me.main = { n: 1 }; topUp(w, me); }); on('login', (w, { player: me }) => topUp(w, me));

// ---- the twelve triggers
const awake = (w: World) => w.where('player', p => !p.removed && idle(w, p) < M(w).active_days * DAY); const seat = (w: World, s: string) => awake(w).filter(p => p.seat === s);
const near = (w: World, point: string, l: Rec[], n = 6) => { const d = distances(w, point); return l.map(p => [d.get(whereIs(w, p)) ?? 99, p] as const).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]); };
export const shortOf = (w: World, p: Rec): string | null => (p.status === 'owned' || p.status === 'npc' ? ((p.stock.food ?? 0) < p.pop * M(w).food_days ? 'food' : (p.stock.medicine ?? 0) < p.pop * 0.06 * M(w).food_days ? 'medicine' : null) : null);
on('hour', w => { const ships = seat(w, 'ship'); if (!ships.length) return; for (const p of w.where('planet', p => p.owner || p.status === 'npc')) { const g = shortOf(w, p); if (!g) { p.short_told = null; continue; } if (p.short_told === g && w.rand() > 0.02) continue; p.short_told = g; const o = w.get('player', p.owner); if (o) { (p.policy ??= {})[g] ??= { buy: true, upto: 3000 }; } for (const me of near(w, p.point, ships.filter(x => x.id !== p.owner), 4)) offer(w, me, 'relief', { place: p.id, good: g, need: Math.min(M(w).relief_units * (g === 'food' ? 2 : 1), Math.max(20, Math.round((shipOf(w, me) ? shipStats(w, shipOf(w, me)!).hold : 50) * 0.8))) }); } });
on('sold', (w, { player: me, place: p, good, qty }) => { if ((good === 'food' || good === 'medicine') && p.pop && (p.stock[good] ?? 0) - qty < p.pop * M(w).food_days * (good === 'food' ? 1 : 0.06)) { w.emit('relieved', { player: me, place: p, good, qty }); const day = Math.floor(w.now() / DAY); if (p.owner !== me.id && (me.mercy ??= {})[p.id] !== day) { me.mercy[p.id] = day; align(w, me, 10); trust(w, me, 1); } } });
on('contract_goods', (w, e) => { if (['food', 'medicine'].includes(e.good) && e.place.pop) w.emit('relieved', e); });
on('raided', (w, { place, players }) => { for (const me of near(w, place.point, seat(w, 'ship').filter(p => !players?.some((x: Rec) => x.id === p.id)), 4)) offer(w, me, 'avenge', { place: place.id }); });
on('hour', w => { for (const p of w.where('planet', p => p.status === 'owned' && p.owner)) { if (p.unrest > 60 && !p.unrest_told) { p.unrest_told = true; offer(w, w.get('player', p.owner)!, 'unrest', { place: p.id }); } if (p.unrest < 45) p.unrest_told = false; } });
for (const [ev, id] of [['disease', 'disease'], ['natives', 'natives'], ['collapse', 'collapse']] as const) on(ev, (w, { player: me, planet: p }) => { offer(w, me, id, { place: p.id }); });
export function derelictSeen(w: World, d: Rec) { if (d.told) return; d.told = true; for (const me of near(w, d.point, seat(w, 'ship'), 5)) offer(w, me, 'derelict', { target: d.id, point: d.point }); }
on('derelict_found', (w, { derelict: d }) => { d.told = false; derelictSeen(w, d); }); on('hour', w => { const l = w.where('derelict', d => !d.told); if (l.length && w.chance(0.2)) derelictSeen(w, w.pick(l)); });
on('salvaged', (w, { player, id }) => { for (const m of w.where('mission', m => m.data.target === id && m.player !== player.id && !m.job)) { alert(w, m.player, `${m.name}: somebody else got there first.`, { screen: 'missions' }); dropMission(w, m); } });
on('hour', w => { const free = w.where('point', p => p.kind === 'deep' && !p.hidden && !w.find('station', s => s.point === p.id) && !w.find('buoy', b => b.point === p.id && !b.secret)); if (free.length) for (const me of seat(w, 'ship')) if (level(w, me) >= 2 || me.tutorial < 0) if (w.chance(0.03)) { const d = distances(w, whereIs(w, me)); offer(w, me, 'buoy', { point: free.sort((a, b) => (d.get(a.id) ?? 99) - (d.get(b.id) ?? 99))[w.int(0, Math.min(2, free.length - 1))].id }); } });
on('day', w => { const all = awake(w); if (all.length && w.chance(clamp(w.D.rules.npc.megacorp_offer_chance_per_day * all.length, 0, 0.9))) w.emit('megacorp', { player: w.weighted(all.map(p => ({ p, weight: company(w, p)?.won ? w.D.rules.sphere.winner_offer_weight : 1 })) as any[]).p }); }); on('megacorp', (w, { player: me }) => { offer(w, me, 'megacorp', { corp: w.pick(w.D.t.factions.megacorps as any[]).name }); });
on('joined', (w, { player: n }) => { for (const me of near(w, whereIs(w, n), awake(w).filter(p => p.id !== n.id), M(w).newcomer_tellers)) offer(w, me, 'newcomer', { other: n.name, other_id: n.id }); });
on('hour', w => { for (const p of w.where('planet', p => p.owner && p.quota && !p.quota.told && p.quota.given < p.quota.need && p.quota.due_at - w.now() < M(w).quota_warning_days * DAY)) { p.quota.told = true; offer(w, w.get('player', p.owner)!, 'quota', { place: p.id }); } });

// ---- small events the goals listen for
on('day', w => { for (const p of w.where('planet', p => p.status === 'owned' && p.owner)) if (!p.hungry) w.emit('fed_day', { player: w.get('player', p.owner), planet: p }); });
on('repaired', (w, { place, owner }) => { const o = owner ?? w.get('player', place.owner); if (o) w.emit('repair_done', { player: o, place }); }); on('refused', (w, { station }) => { const o = w.get('player', station.owner); if (o) w.emit('refused_one', { player: o, station }); });
on('battle_won', (w, { player: me, battle: b, foes }) => { const side = 1 - foes[0].side, mine = b.units.find((u: any) => u.owner === me.id); if (b.units.some((u: any) => u.side === side && u.owner !== me.id)) w.emit('fleet_won', { player: me }); if (mine && b.kind === 'space' && Math.max(...foes.map((f: any) => f.level)) >= Math.min(10, mine.level + 1)) w.emit('beat_above', { player: me }); if (w.find('siege', s => s.point === b.point && s.attackers.some((a: any) => foes.some((f: any) => f.ref === a.ship)))) w.emit('blockade_broken', { player: me }); });
on('dock', (w, { player: me, place: p }) => { if (w.find('siege', s => s.target === p.id && !s.attackers.some((a: any) => a.player === me.id))) w.emit('blockade_run', { player: me, place: p }); }); on('killed', (w, { player: me, ship: s }) => { if (s.side === 'republic') w.emit('patrol_killed', { player: me }); }); on('stole_gear', (w, { player: me, commissioned }) => { if (commissioned) w.emit('stole_commission', { player: me }); });
/** A cargo counts as run through danger once it has been carried past recent trouble and sold. */
on('arrive', (w, { ship: s, point }) => { if (used(s) >= shipStats(w, s).hold * M(w).danger_cargo_share && danger(w, point) > 0) s.ran = true; });
const landed = (w: World, me: Rec) => { const s = shipOf(w, me); if (me.seat === 'ship' && s?.ran) { s.ran = false; w.emit('danger_run', { player: me }); } }; on('sold', (w, { player }) => landed(w, player)); on('contract_goods', (w, { player }) => landed(w, player));

// ---- the tutorial
function step(w: World, me: Rec) { me.tutorial++; if (me.tutorial >= w.D.t.missions.tutorial[me.seat].length) { me.tutorial = -1; earn(w, me, 500, 'Tutorial finished'); xp(w, me, 'mission', 'tutorial'); alert(w, me.id, 'That is the whole trick. 500 credits, and the universe is yours to get wrong.', { kind: 'good', screen: 'missions' }); } else { const t = w.D.t.missions.tutorial[me.seat][me.tutorial]; alert(w, me.id, `Next, ${t.name.toLowerCase()}: ${t.text}`, { screen: t.screen, key: 'tutorial' }); } }
order('tutorial_next', (w, me) => { const T = w.D.t.missions.tutorial[me.seat][me.tutorial]; if (!T?.button) refuse('Do the thing first, or skip the tutorial.'); step(w, me); return 'On to the next.'; });
order('tutorial_skip', (w, me) => { me.tutorial = -1; return 'Skipped. You can replay it from Help.'; }); order('tutorial_again', (w, me) => { me.tutorial = 0; return { msg: 'From the top.', open: 'home', clip:{event:'tutorial'} }; });
export { seatPlace, act_ };
