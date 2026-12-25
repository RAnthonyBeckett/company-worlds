// Ship races and the bets on them. The timetable is worked out from the clock, so a race that nobody touches leaves nothing behind: a record and its jobs
// exist only from the first bet, entry or bribe. runLeg and resolve are pure, take the plan for each leg as input, and know nothing of the world.
import { World, refuse, clamp, onJob, HOUR, MIN, type Rec } from './world.ts';
import { order, earn, spend, cr, shipOf, level, alert, news, align } from './people.ts';
import { shipStats } from './ship.ts';
import { noDoor } from './casino.ts';
import { casinoRoom } from './screens_social.ts';
import { act, num, until, text, N, type Panel } from './screens.ts';

export type Racer = { id: string; pilot: string; ship: string; hull: string; q: Record<string, number>; plan: string; player?: string; slow?: number };
export type Leg = { kind: string; at: string };
const R = (w: World) => w.D.t.races;
const planOf = (T: any, id: string) => T.plans.find((p: any) => p.id === id) ?? T.plans[1];

// ---- the race itself, as arithmetic
/** Mixes numbers into one seed, so every ship on every leg has its own luck and a change of plan on one leg cannot disturb another. */
export function mix(...n: number[]): number { let h = 0x9E3779B9 | 0; for (const x of n) { h = Math.imul(h ^ (x | 0), 0x85EBCA6B); h ^= h >>> 13; h = Math.imul(h, 0xC2B2AE35); h ^= h >>> 16; } return h; }
const rng = (a: number) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** How long one ship takes over one leg, and whether something broke. */
export function runLeg(T: any, seed: number, e: Racer, i: number, leg: Leg, li: number, plan: string): { t: number; fault: boolean } {
  const r = rng(mix(seed, li + 1, i + 101)), k = T.legs.find((x: any) => x.id === leg.kind), p = planOf(T, plan), luck = r() + r() + r() - 1.5, fault = r() < p.fault;
  return { t: k.time * (1 - T.gain * (e.q[k.use] - 50)) * p.pace * (1 + (e.slow ?? 0)) * (1 + luck * 2 * p.spread) * (fault ? 1 + p.lost : 1), fault };
}
/** The whole race: times[leg][ship]. plans[leg][ship] may name a plan for a leg; without it the ship's own plan counts. */
export function resolve(T: any, seed: number, field: Racer[], course: Leg[], plans?: (string | undefined)[][]): number[][] {
  return course.map((l, li) => field.map((e, i) => runLeg(T, seed, e, i, l, li, plans?.[li]?.[i] ?? e.plan).t));
}
/** Ships in the order they finish. */
export function placing(times: number[][]): number[] { const n = times[0].length, sum = Array.from({ length: n }, (_, i) => times.reduce((a, l) => a + l[i], 0)); return sum.map((_, i) => i).sort((a, b) => sum[a] - sum[b] || a - b); }
export const KINDS = [['win', 'To win'], ['place', 'Top two'], ['show', 'Top three']] as const;
/** What each bet returns for one credit staked, from running the race many times with a seed of its own. Null: no bet taken. */
export function oddsFor(T: any, seed: number, field: Racer[], course: Leg[], runs = T.simulations): Record<string, number | null>[] {
  const c = field.map(() => [0, 0, 0]); for (let s = 0; s < runs; s++) { const o = placing(resolve(T, mix(seed, s), field, course)); c[o[0]][0]++; c[o[1]][1]++; c[o[2]][2]++; }
  return c.map(([a, b, d]) => { const f = (n: number) => { const x = Math.round((1 - T.edge / 100) / Math.max(n / runs, 1e-9) * 100) / 100; return x < T.bet.least_odds || x > T.bet.best_odds ? null : x; }; return { win: f(a), place: f(a + b), show: f(a + b + d) }; });
}

// ---- the timetable
const period = (w: World) => R(w).period_minutes * MIN, startOf = (w: World, n: number) => n * period(w), closes = (w: World, n: number) => startOf(w, n) - R(w).close_seconds * 1000;
/** The race that takes bets now. */
export const nextRace = (w: World) => Math.floor((w.now() + R(w).close_seconds * 1000) / period(w)) + 1;
type Card = { n: number; course: Leg[]; field: Racer[]; bets: any[]; fixed: Record<string, string>; times: number[][]; said: string[]; state: string; seed?: number };
const memo = new WeakMap<World, Map<string, any>>();
function once<T>(w: World, key: string, f: () => T): T { let m = memo.get(w); if (!m) memo.set(w, m = new Map()); if (!m.has(key)) { if (m.size > 200) m.delete(m.keys().next().value!); m.set(key, f()); } return m.get(key); }
/** Course and computer racers come from the race's number alone, so they can be announced without being written down. */
export function card(w: World, n: number): Card {
  return once(w, 'card' + n, () => {
    const T = R(w), r = rng(mix(w.U.seed ?? 1, n, 7)), int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1)), pts = w.where('point', p => !p.hidden), legs: Leg[] = []; let last = '';
    for (let i = int(T.legs_min, T.legs_max); i > 0; i--) { const ks = T.legs.filter((k: any) => k.id !== last); last = ks[int(0, ks.length - 1)].id; const free = pts.filter(p => !legs.some(l => l.at === p.name)); legs.push({ kind: last, at: (free.length ? free : pts)[int(0, (free.length || pts.length) - 1)].name }); }
    const rows = [...T.rows], field: Racer[] = []; for (let i = int(T.field_min, T.field_max - 1); i > 0 && rows.length; i--) { const [x] = rows.splice(int(0, rows.length - 1), 1); field.push({ id: x.id, pilot: x.pilot, ship: x.ship, hull: x.hull, q: x.q, plan: x.plan }); }
    return { n, course: legs, field, bets: [], fixed: {}, times: [], said: [], state: 'open' };
  });
}
export const raceRec = (w: World, n: number) => w.find('race', r => r.n === n);
const bare = (f: Racer[]) => f.map(({ slow, ...e }) => e);
const odds = (w: World, c: any) => once(w, `odds${c.n}|${JSON.stringify(c.field.map((e: Racer) => [e.id, e.plan, e.q]))}`, () => oddsFor(R(w), mix(w.U.seed ?? 1, c.n, 99), bare(c.field), c.course));
/** From the first bet, entry or bribe a race is a record with a job. */
function book(w: World, n: any): Rec {
  if (Number(n) !== nextRace(w)) refuse('That race is closed. There is another one along shortly.'); const had = raceRec(w, Number(n)); if (had) return had;
  const c = structuredClone(card(w, Number(n))), r = w.add('race', { ...c, start: startOf(w, c.n) }); w.job('race_leg', r.start, { race: r.id, leg: 0 }); return r;
}
/** A race with nobody's money on it still happens. Its luck is worked out from its number when somebody looks. */
function quiet(w: World, n: number): Card { return once(w, 'quiet' + n, () => { const c = structuredClone(card(w, n)); c.seed = mix(w.U.seed ?? 3, n, 4242); c.course.forEach((_, i) => leg(R(w), c, i)); finishSay(R(w), c); return c; }); }

// ---- running it
const fill = (s: string, o: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
const pick = (c: Card, li: number, L: string[]) => L[Math.abs(mix(c.n, li, 5)) % L.length];
const shipName = (e: Racer) => e.ship;
/** Runs leg li and adds what the commentator will say when it is over. */
function leg(T: any, c: Card, li: number) {
  const was = li ? placing(c.times) : null, res = c.field.map((e, i) => runLeg(T, c.seed!, e, i, c.course[li], li, e.plan)); c.times.push(res.map(x => Math.round(x.t * 1e5) / 1e5));
  const o = placing(c.times), broke = res.findIndex(x => x.fault), names = { a: shipName(c.field[o[0]]), b: shipName(c.field[o[1]]), leg: c.course[li].at, c: broke >= 0 ? shipName(c.field[broke]) : '' }; const S = T.say;
  if (was && was[0] !== o[0]) names.b = shipName(c.field[was[0]]);
  c.said.push(fill(broke >= 0 ? pick(c, li, S.fault) : was && was[0] !== o[0] ? pick(c, li, S.pass) : pick(c, li, S.lead), names));
}
function finishSay(T: any, c: Card) { const o = placing(c.times); c.said.push(fill(pick(c, 77, T.say.end), { a: shipName(c.field[o[0]]), b: shipName(c.field[o[1]]) })); c.state = 'done'; }
onJob('race_leg', (w, j) => {
  const r = w.get('race', j.race); if (!r || r.state === 'done') return; const T = R(w);
  if (r.field.length < 4) return cancelRace(w, r);
  if (r.state === 'open') { r.state = 'running'; r.seed = Math.floor(w.rand() * 2 ** 32) | 0; }
  if (j.leg < r.course.length) { leg(T, r as any, j.leg); w.job('race_leg', w.now() + T.leg_seconds * 1000, { race: r.id, leg: j.leg + 1 }); } else settle(w, r);
});
/** Everybody gets back what they put in. */
export function cancelRace(w: World, r: Rec) { const back = (id: string, n: number, why: string) => { const p = w.get('player', id); if (p) earn(w, p, n, why); }; for (const b of r.bets) back(b.player, b.stake, 'Race called off: stake back'); for (const e of r.field) if (e.player) back(e.player, r.fee, 'Race called off: entry fee back'); for (const id of new Set<string>([...r.bets.map((b: any) => b.player), ...r.field.map((e: any) => e.player).filter(Boolean)])) alert(w, id, `Race ${r.n % 1000} was called off. Your money is back.`, { key: 'race' }); w.drop('race', r.id); }
function settle(w: World, r: Rec) {
  const T = R(w), o = placing(r.times), rank = (id: string) => o.findIndex(i => r.field[i].id === id); finishSay(T, r as any); r.won = {}; r.finished = o;
  const mine = (id: string) => (r.won[id] ??= { stake: 0, back: 0, purse: 0 });
  for (const b of r.bets) { const at = rank(b.on), hit = at <= { win: 0, place: 1, show: 2 }[b.kind as 'win']; b.back = hit ? Math.min(T.bet.payout_cap, Math.floor(b.stake * b.odds + 1e-6)) : 0; const m = mine(b.player); m.stake += b.stake; m.back += b.back; }
  o.slice(0, T.enter.purse.length).forEach((i, at) => { const e = r.field[i]; if (e.player) mine(e.player).purse += T.enter.purse[at]; });
  for (const e of r.field) if (e.player) { mine(e.player); const p = w.get('player', e.player); if (p) { p.stats.races = (p.stats.races ?? 0) + 1; if (rank(e.id) === 0) { p.stats.race_wins = (p.stats.race_wins ?? 0) + 1; news(w, `${p.name} wins the race to ${r.course.at(-1).at} in the ${e.ship}, ahead of ${r.field[o[1]].pilot}.`, undefined, 'casino'); } } }
  for (const [id, m] of Object.entries(r.won) as any) {
    const p = w.get('player', id); if (!p) continue; if (m.back) earn(w, p, m.back, 'Races: winning bets'); if (m.purse) earn(w, p, m.purse, 'Races: prize money');
    if (m.stake) { p.stats.casino = (p.stats.casino ?? 0) + m.back - m.stake; w.emit('gambled', { player: p, stake: m.stake, won: m.back - m.stake }); }
    const e = r.field.findIndex((e: Racer) => e.player === id), got = m.back + m.purse; alert(w, id, `${r.field[o[0]].ship} won the race.${e >= 0 ? ` You came in ${nth(o.indexOf(e) + 1)}.` : ''} ${got ? `You collect ${cr(got)}.` : 'You collect nothing, with dignity.'}`, { kind: got ? 'good' : 'info', screen: 'casino', q: { tab: 'races' }, key: 'race' });
  }
  remember(w, r); delete r.seed; const old = w.where('race', x => x.state === 'done').sort((a, b) => b.n - a.n); for (const x of old.slice(T.keep)) w.drop('race', x.id);
}
const nth = (n: number) => (['first', 'second', 'third'][n - 1] ?? `${n}th`);

// ---- form: starts and wins
const add = (rows: any, c: Card, name = (e: Racer) => e.id) => { const o = placing(c.times); c.field.forEach((e, i) => { const x = (rows[name(e)] ??= { s: 0, w: 0, ...(e.player ? { player: e.player, name: e.pilot } : {}) }); x.s++; if (o[0] === i) x.w++; }); };
/** Races nobody touched count too, but only the last forty since the book was written, and only when somebody looks. */
function catchUp(w: World, form: Rec | undefined, to: number): any { const rows = structuredClone(form?.rows ?? {}); for (let n = Math.max((form?.upto ?? 0) + 1, to - 39); n <= to; n++) if (!raceRec(w, n)) add(rows, quiet(w, n)); return rows; }
function remember(w: World, r: Rec) { const f = w.get('race_form', 'race-form'), rows = catchUp(w, f, r.n - 1); add(rows, r as any, e => e.player ?? e.id); for (const id of Object.keys(rows)) if (rows[id].player && !w.get('player', rows[id].player)) delete rows[id]; if (f) { f.rows = rows; f.upto = r.n; } else w.add('race_form', { id: 'race-form', rows, upto: r.n }); }
export function formNow(w: World): any { const f = w.get('race_form', 'race-form'), now = Math.floor(w.now() / period(w)) - 1; return once(w, `form${f?.upto ?? 0}|${now}`, () => catchUp(w, f, now)); }

// ---- what players can do
const inside = (w: World, me: Rec) => { const no = noDoor(w, me); if (no) refuse(no + '.'); if ((me.race_ban ?? 0) > w.now()) refuse('The stewards do not want to see you today.'); };
const most = (w: World, me: Rec) => w.D.t.casino.stake.max_per_level * level(w, me);
const myBets = (r: Rec | undefined, id: string) => (r?.bets ?? []).filter((b: any) => b.player === id);
order('race_bet', (w, me, a) => {
  inside(w, me); const T = R(w), s = Math.round(Number(a.stake)), kind = KINDS.find(k => k[0] === a.kind) ?? refuse('Pick to win, top two or top three.'); if (Number(a.n) !== nextRace(w)) refuse('Betting on that race has closed.'); if (!(s >= T.bet.min)) refuse(`The least you can stake is ${cr(T.bet.min)}.`);
  const r = book(w, a.n), i = r.field.findIndex((e: Racer) => e.id === a.on), e = r.field[i] ?? refuse('That ship is not in this race.'), L = myBets(r, me.id), down = L.reduce((x: number, b: any) => x + b.stake, 0); if (r.field.some((x: Racer) => x.player === me.id) && e.player !== me.id) refuse('You are flying in this race. You can only bet on yourself.');
  if (L.length >= T.bet.max_bets) refuse('That is enough bets for one race.'); if (down + s > most(w, me)) refuse(`The most you can have on one race at your level is ${cr(most(w, me))}.`);
  const o = odds(w, r)[i][kind[0]] ?? refuse('The house will not take that bet. It is too sure, or too silly.'); if (a.odds !== undefined && Number(a.odds) !== o) refuse('The odds have moved. Look again.');
  spend(w, me, s, `Races: ${kind[1].toLowerCase()}, ${e.ship}`); r.bets.push({ player: me.id, on: e.id, kind: kind[0], stake: s, odds: o }); return `${cr(s)} on ${e.ship}, ${kind[1].toLowerCase()}, at ${o.toFixed(2)}.`;
});
/** The likeness of a ship that goes round the course. Every hull starts from the same total; its size, engine and gear decide where the strength lies. */
export function likeness(w: World, me: Rec, s: Rec, plan: string): Racer {
  const T = R(w), h = w.D.row('ships', s.hull), st = shipStats(w, s), size = clamp(Math.log(h.hull / 100) / Math.log(13), 0, 1), jump = 1 - (h.jump ?? 1), most = T.enter.gear_most, gear = (v: number) => clamp(v, 0, most), worn = (100 - (s.parts?.engines ?? 100)) / 100 * 4;
  const kick = 45 + jump * 14 + gear(st.jump * 12), q = { speed: 50 + gear((st.attack / h.attack - 1) * 5 + (st.jump * 8)), handling: 58 - size * 16 + gear(st.evade * 30), weight: 42 + size * 20 + gear((st.shield / h.shield - 1) * 5), kick }, base = 200 - (50 + 58 - size * 16 + 42 + size * 20 + 45 + jump * 14);
  for (const k of Object.keys(q) as (keyof typeof q)[]) q[k] = Math.round((q[k] + base / 4 - worn) * 10) / 10; return { id: 'p-' + me.id, player: me.id, pilot: me.name, ship: s.name, hull: s.hull, q, plan };
}
const planIn = (w: World, id: any) => (R(w).plans.some((p: any) => p.id === id) ? String(id) : refuse('Pick careful, steady or push hard.'));
order('race_enter', (w, me, a) => {
  inside(w, me); const T = R(w), s = shipOf(w, me) ?? refuse('You need a ship to enter a ship race.'), plan = planIn(w, a.plan), r = book(w, a.n); if (r.field.some((e: Racer) => e.player === me.id)) refuse('You are already in it.'); if (myBets(r, me.id).length) refuse('You have already bet on this race. Enter the next one.');
  if (Object.values(r.fixed).includes(me.id)) refuse('You have already paid the mechanic. Do not push it.');
  if (r.field.length >= T.field_max) { const i = r.field.findIndex((e: Racer) => !e.player && !r.fixed[e.id] && !r.bets.some((b: any) => b.on === e.id)); if (i < 0 || r.field.filter((e: Racer) => e.player).length >= T.field_max - 2) refuse('The field is full. Try the next race.'); r.field.splice(i, 1); }
  spend(w, me, T.enter.fee, 'Races: entry fee'); r.fee = T.enter.fee; r.field.push(likeness(w, me, s, plan)); return `${s.name} is in the race. The real one stays where it is.`;
});
order('race_plan', (w, me, a) => { const r = w.need('race', a.race, 'race'), e = r.field.find((e: Racer) => e.player === me.id) ?? refuse('You are not in that race.'); if (r.state === 'done' || r.times.length >= r.course.length) refuse('The last leg is already being flown.'); e.plan = planIn(w, a.plan); return r.state === 'running' ? `From the next leg: ${planOf(R(w), e.plan).name.toLowerCase()}.` : `The plan is ${planOf(R(w), e.plan).name.toLowerCase()}.`; });
order('race_fix', (w, me, a) => {
  inside(w, me); const F = R(w).fix, L = level(w, me), r = book(w, a.n), e = r.field.find((e: Racer) => e.id === a.on) ?? refuse('That ship is not in this race.'); if (e.player) refuse('The mechanic only touches professionals. Players hit back.'); if (Object.values(r.fixed).includes(me.id)) refuse('One mechanic, one ship, one race.'); if (r.fixed[e.id] || Object.keys(r.fixed).length >= F.most) refuse('The mechanic is fully booked for this race.');
  spend(w, me, F.price_per_level * L, 'A shady mechanic'); w.emit('race_fix', { player: me });
  if (w.chance(F.caught)) { const fine = Math.min(Math.max(0, me.credits), F.fine_per_level * L); if (fine) spend(w, me, fine, 'Fine from the race stewards'); align(w, me, F.align_caught); me.race_ban = w.now() + F.ban_hours * HOUR; news(w, `${me.name} was caught paying a mechanic to visit the ${e.ship}. The stewards kept the money.`, undefined, 'casino'); alert(w, me.id, `The stewards caught your mechanic. You are fined ${cr(fine)} and barred from the races for a day.`, { kind: 'warn' }); return `Caught. That is a fine of ${cr(fine)} and a day away from the races.`; }
  align(w, me, F.align); r.fixed[e.id] = me.id; e.slow = F.slow; return `Done. ${e.ship} will be a little slower today, and nobody will know why.`;
});

// ---- the screen
casinoRoom('races', 'Races', 40, ({ w, me, art }) => {
  const T = R(w), n = nextRace(w), now = w.now(), P: Panel[] = [], pic = (e: Racer) => art.picture({ ship_class: e.hull, layer: 'core' })?.url ?? null, legN = (l: Leg) => T.legs.find((k: any) => k.id === l.kind), ms = T.leg_seconds * 1000;
  // What is being flown, about to be flown, or was flown last.
  const latest = Math.floor(now / period(w)), wait = n - 1 > latest, on = wait ? n - 1 : latest, rec = raceRec(w, on), c: any = rec ?? (wait ? card(w, on) : quiet(w, on)), start = startOf(w, on), gone = wait ? 0 : rec ? (rec.state === 'done' ? c.course.length + 1 : c.times.length) : Math.min(c.course.length + 1, Math.floor((now - start) / ms) + 1), running = !wait && gone <= c.course.length, times = c.times.slice(0, Math.min(gone, c.course.length)), over = !wait && !running;
  {
    P.push({ k: 'race', title: wait ? 'At the line' : running ? `On the course now, to ${c.course.at(-1).at}` : `Last race: ${c.field[placing(c.times)[0]].ship} won`, start, leg_ms: ms, over, wait, next_at: over ? closes(w, n) : wait ? start : start + gone * ms, field: c.field.map((e: Racer) => ({ name: e.ship, pilot: e.pilot, pic: pic(e), you: e.player === me.id })), legs: c.course.map((l: Leg) => ({ at: l.at, name: legN(l).name, time: legN(l).time })), times, said: over ? c.said.slice(-3).reverse() : c.said.slice(0, Math.max(0, gone - 1)).slice(-4).reverse() });
    const e = rec?.field.find((e: Racer) => e.player === me.id); if (e && !over) P.push({ ...text(`You are flying ${planOf(T, e.plan).name.toLowerCase()}. ${gone < c.course.length ? 'A new plan counts from the next leg.' : 'This is the last leg. It is in the hands of physics now.'}`), title: 'Your plan', actions: gone < c.course.length ? T.plans.map((p: any) => act(p.name, 'race_plan', { race: rec!.id, plan: p.id }, { off: p.id === e.plan ? 'Flying it now' : undefined })) : [] });
    const L = myBets(rec, me.id), won = rec?.won?.[me.id]; if (L.length || won) P.push({ k: 'table', title: over ? (won.back + won.purse ? `You collected ${cr(won.back + won.purse)}` : 'You collected nothing') : 'Riding on this race', head: ['On', 'Bet', 'Stake', 'Odds', over ? 'Paid' : ''], rows: [...L.map((b: any) => [c.field.find((e: Racer) => e.id === b.on)?.ship, KINDS.find(k => k[0] === b.kind)![1], cr(b.stake), b.odds.toFixed(2), over ? cr(b.back) : '']), ...(won?.purse ? [['Prize money', '', '', '', cr(won.purse)]] : [])], empty: 'Your ship ran, and that was the prize.' });
  }
  const rec2 = raceRec(w, n), nx: any = rec2 ?? card(w, n), O = odds(w, nx), form = formNow(w), ban = (me.race_ban ?? 0) > now, L = myBets(rec2, me.id), me2 = nx.field.find((e: Racer) => e.player === me.id), D = (x: number | null) => (x === null ? 'no bet' : x.toFixed(2)), fixer = Object.entries(rec2?.fixed ?? {}).find(([, id]) => id === me.id)?.[0];
  const f = (e: Racer) => form[e.player ?? e.id] ?? { s: 0, w: 0 };
  const old = over && now - start > (c.course.length * T.leg_seconds + 60) * 1000 ? P.splice(0) : []; // after a minute the last result makes room for the next race
  P.push({ k: 'stats', title: `Next race: ${nx.course.length} legs, to ${nx.course.at(-1).at}`, items: [['Betting closes in', until(closes(w, n))], ['They go in', until(startOf(w, n))], ['House edge', `${T.edge}%`], ['Prizes', T.enter.purse.map(cr).join(', ')]], note: `Odds are what you get back for each credit, stake included. A bet keeps the odds it was given. The most one bet can pay is ${cr(T.bet.payout_cap)}.` });
  P.push({ k: 'table', title: 'The field', head: ['Ship', 'Pilot', 'Form', 'Win', 'Top two', 'Top three'], rows: nx.field.map((e: Racer, i: number) => { const row = T.byId.get(e.id), x = f(e); return [{ t: e.ship, pic: pic(e), sub: ` ${w.D.row('ships', e.hull).name}${e.id === fixer ? ', visited by your mechanic' : ''}` }, { t: e.player === me.id ? `${e.pilot} (you)` : e.pilot, sub: ' ' + (row ? `${row.text} Good at ${row.good}.` : 'Here for the glory, or a dare.') }, x.s ? `${x.w}\u00a0of\u00a0${x.s}` : 'New', D(O[i].win), D(O[i].place), D(O[i].show)]; }) });
  if (L.length) P.push({ k: 'table', title: 'Your bets on the next race', head: ['On', 'Bet', 'Stake', 'Odds'], rows: L.map((b: any) => [nx.field.find((e: Racer) => e.id === b.on)?.ship, KINDS.find(k => k[0] === b.kind)![1], cr(b.stake), b.odds.toFixed(2)]) });
  if (ban) { P.push({ k: 'stats', title: 'Barred', items: [['The stewards forget in', until(me.race_ban)]] }); }
  else {
    const top = most(w, me) - L.reduce((a: number, b: any) => a + b.stake, 0); if (top >= T.bet.min && L.length < T.bet.max_bets) P.push({ k: 'form', title: 'Place a bet', order: 'race_bet', args: { n }, fields: [{ id: 'on', label: 'On', type: 'select', options: (me2 ? [me2] : nx.field).map((e: Racer) => [e.id, `${e.ship}, ${e.pilot}`]) }, { id: 'kind', label: 'To finish', type: 'select', options: KINDS.map(([a, b]) => [a, b === 'To win' ? 'First' : `In the ${b.toLowerCase()}`]) }, num('stake', 'Stake', Math.min(50, top), top, T.bet.min)], submit: 'Bet' });
    if (me2) P.push({ ...text(`${me2.ship} is entered, flying ${planOf(T, me2.plan).name.toLowerCase()}. The real ship stays where it is, whatever happens to this one.`), title: 'Your entry', actions: T.plans.map((p: any) => act(p.name, 'race_plan', { race: rec2!.id, plan: p.id }, { off: p.id === me2.plan ? 'That is the plan' : undefined })) });
    else if (shipOf(w, me)) P.push({ k: 'form', title: 'Enter your own ship', order: 'race_enter', args: { n }, fields: [{ id: 'plan', label: 'How to fly', type: 'select', value: 'steady', options: T.plans.map((p: any) => [p.id, `${p.name}: ${p.text}`]), hint: `A likeness of ${shipOf(w, me)!.name} races, with its real engine, hull and gear. Yours is not moved or scratched. Big and small ships are evened out, so both can win.` }], submit: `Enter for ${cr(T.enter.fee)}` });
    if (!me2 || !fixer) { const free = nx.field.filter((e: Racer) => !e.player); if (!fixer && free.length) P.push({ k: 'form', title: 'A word with the mechanic', order: 'race_fix', args: { n }, fields: [{ id: 'on', label: 'Which ship', type: 'select', options: free.map((e: Racer) => [e.id, e.ship]), hint: `Slows one ship a little. Costs ${cr(T.fix.price_per_level * level(w, me))}. About one time in three the stewards notice: a fine of ${cr(T.fix.fine_per_level * level(w, me))} and a day away from the races.` }], submit: 'Pay the mechanic' }); }
  }
  P.push({ k: 'table', title: 'The course', head: ['Leg', 'Past', 'What it is', 'Suits'], rows: nx.course.map((l: Leg, i: number) => [i + 1, l.at, legN(l).name, legN(l).likes]) });
  P.push(...old);
  const champs = Object.entries(form).map(([id, x]: any) => ({ id, name: x.name ?? T.byId.get(id)?.pilot ?? id, ship: T.byId.get(id)?.ship ?? 'Own ship', ...x })).filter(x => x.w).sort((a, b) => b.w - a.w || a.s - b.s).slice(0, 10);
  P.push({ k: 'table', title: 'Champions', head: ['Pilot', 'Ship', 'Wins', 'Starts'], rows: champs.map(x => [x.name, x.ship, x.w, x.s]), empty: 'Nobody has won anything yet. Somebody will have to.', note: `Races are flown every ${N(T.period_minutes)} minutes, whether anybody watches or not.` }); return P;
});
