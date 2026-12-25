// Players: money, experience, alignment, trust, alerts, and the order desk every button goes through.
import { World, Refuse, refuse, clamp, DAY, HOUR, type Rec } from './world.ts';

export type OrderResult = string | { msg?: string; clip?: any; open?: string; q?: any } | void;
export type OrderFn = (w: World, me: Rec, a: any) => OrderResult;
export const orders = new Map<string, OrderFn>();
export const order = (name: string, fn: OrderFn) => { orders.set(name, fn); };

export function run(w: World, playerId: string, name: string, args: any = {}): any {
  return w.tx(() => {
    const me = w.need('player', playerId, 'player'); const fn = orders.get(name); if (!fn) refuse('That order does not exist.');
    if (me.removed) refuse('The host has removed you from this universe.');
    seen(w, me);
    const r = fn!(w, me, args && typeof args === 'object' ? args : {}); w.emit('order', { player: me, name });
    return typeof r === 'string' ? { msg: r } : r ?? {};
  });
}
export function seen(w: World, me: Rec) { me.last_seen = w.now(); if (me.away && me.away.from <= w.now()) me.away = null; if (me.autopilot) w.emit('back', { player: me }); }

// ---- money
const label = (r: Rec) => r.id;
export function earn(w: World, who: Rec, n: number, why: string) {
  n = Math.round(n); if (!n) return; const k = 'treasury' in who ? 'treasury' : 'credits';
  who[k] = (who[k] ?? 0) + n; w.log(label(who), n, who[k], why);
}
export function spend(w: World, who: Rec, n: number, why: string) {
  n = Math.round(n); const k = 'treasury' in who ? 'treasury' : 'credits';
  if ((who[k] ?? 0) < n) refuse(`That costs ${cr(n)} and ${k === 'treasury' ? 'the treasury has' : 'you have'} ${cr(who[k] ?? 0)}.`);
  earn(w, who, -n, why);
}
export const cr = (n: number) => `${Math.round(n).toLocaleString('en-US')} cr`;
export const debtOf = (me: Rec) => (me.debts?.ship ?? 0) + (me.debts?.republic ?? 0) + (me.debts?.dark ?? 0);
export function owe(w: World, me: Rec, to: 'ship' | 'republic' | 'dark', n: number) { me.debts ??= {}; me.debts[to] = Math.max(0, Math.round((me.debts[to] ?? 0) + n)); if (to === 'dark' && n > 0 && !me.debts.dark_due) me.debts.dark_due = w.now() + w.D.rules.money.collector_days * DAY; if (!me.debts.dark) delete me.debts.dark_due; }
/** Profit pays debts first (spec 9.5). Returns what is left for the player. */
export function profitToDebt(w: World, me: Rec, profit: number): number {
  let left = Math.max(0, Math.round(profit));
  for (const k of ['ship', 'republic', 'dark'] as const) { const d = me.debts?.[k] ?? 0, p = Math.min(d, left); if (p > 0) { spend(w, me, p, `Debt paid from profit (${k === 'ship' ? 'ship loan' : k === 'republic' ? 'Republic' : 'the Others'})`); owe(w, me, k, -p); left -= p; } }
  return left;
}

// ---- standing
export function level(w: World, me: Rec): number {
  let l = 1; for (const r of w.D.t.levels.rows) if (me.xp >= r.xp) l = r.level; return l;
}
export function xp(w: World, me: Rec, act: string, target = '', scale = 1): number {
  const X = w.D.rules.xp, day = Math.floor(w.now() / DAY); if (me.npc) return 0;
  if (me.xp_day?.day !== day) me.xp_day = { day, total: 0, seen: {} };
  const k = act + '|' + target, times = me.xp_day.seen[k] ?? 0; me.xp_day.seen[k] = times + 1;
  let n = (X.act[act] ?? 5) * scale * X.repeat_decay ** times;
  const room = level(w, me) <= (X.free_to_level_by_seat?.[me.seat] ?? X.free_to_level) ? Infinity : Math.max(0, X.daily_soft_cap - me.xp_day.total); n = Math.min(n, room) + Math.max(0, n - room) * X.over_cap_share;
  me.xp_day.total += n; gain(w, me, n); return n;
}
/** Experience that can only be earned once does not count against the day. */
export function gain(w: World, me: Rec, n: number) {
  const before = level(w, me); me.xp += n; const now = level(w, me); if (now > before) { const seat = me.seat === 'ship' ? 'captain' : me.seat === 'planet' ? 'governor' : 'commander'; alert(w, me.id, `You are now level ${now}. That opens: ${w.D.t.levels.rows[now - 1][seat]}.`, { kind: 'good', screen: 'record' }); w.emit('level_up', { player: me.id, level: now }); }
}
export function align(w: World, me: Rec, n: number) { const b = me.alignment; me.alignment = clamp(Math.round(b + n), -1000, 1000); if (n < 0 && me.commission) me.commission.fall = (me.commission.fall ?? 0) + (b - me.alignment); }
export function trust(w: World, who: Rec, n: number) { who.trust = clamp(Math.round((who.trust + n) * 10) / 10, 0, 100); if (n < 0) who.trust_broken = w.now(); }
export function title(w: World, me: Rec): string { const T = w.D.t.levels.titles, L = w.D.t.levels.title_line; return T[me.alignment >= L ? 'good' : me.alignment <= -L ? 'evil' : 'neutral'][level(w, me) - 1] + (me.sphere_done ? `, ${w.D.t.levels.sphere_title}` : ''); }
export const company = (w: World, me: Rec | undefined): Rec | undefined => me ? w.get('company', w.find('membership', m => m.player === me.id)?.company) : undefined;
export const membership = (w: World, me: Rec) => w.find('membership', m => m.player === me.id);
export const mates = (w: World, companyId: string): Rec[] => w.where('membership', m => m.company === companyId).map(m => w.get('player', m.player)!).filter(Boolean);
export const sameSide = (w: World, a: Rec, b: Rec) => a.id === b.id || (!!company(w, a) && company(w, a)?.id === company(w, b)?.id);
/** How long this player has been gone, leaving out time they said they would be away. */
export function idle(w: World, me: Rec, now = w.now()): number {
  let t = now - me.last_seen; const a = me.away; if (a) t -= Math.max(0, Math.min(now, a.until) - Math.max(me.last_seen, a.from)); return Math.max(0, t);
}
export const shipOf = (w: World, me: Rec): Rec | undefined => w.get('ship', me.ship);
export const planetOf = (w: World, me: Rec): Rec | undefined => w.get('planet', me.planet);
export const stationOf = (w: World, me: Rec): Rec | undefined => w.get('station', me.station);
export const whereIs = (w: World, me: Rec): string => shipOf(w, me)?.point ?? planetOf(w, me)?.point ?? stationOf(w, me)?.point ?? w.U.earth;

// ---- telling people things
export function alert(w: World, pid: string | null | undefined, text: string, o: { kind?: 'info' | 'good' | 'warn' | 'danger'; ends_at?: number; screen?: string; q?: any; key?: string } = {}) {
  const me = w.get('player', pid); if (!me) return;
  me.alerts ??= []; if (o.key) me.alerts = me.alerts.filter((a: any) => a.key !== o.key);
  me.alerts.unshift({ n: (me.alert_n = (me.alert_n ?? 0) + 1), t: w.now(), text, kind: 'info', ...o }); me.alerts.length = Math.min(me.alerts.length, 30);
}
export function clearAlert(me: Rec, key: string) { me.alerts = (me.alerts ?? []).filter((a: any) => a.key !== key); }
export const alertCompany = (w: World, cid: string | null | undefined, text: string, o: any = {}) => { if (cid) for (const m of mates(w, cid)) alert(w, m.id, text, o); };
export const news = (w: World, text: string, point?: string, tag = 'world') => w.post('news', { text, point: point ?? null, tag });
export const pointName = (w: World, id: string) => { const p = w.get('point', id); return p ? `${p.name} (${p.n})` : 'somewhere unknown'; };

/** Asks the player's screen to play a clip for something that just happened to them. */
export const cue = (me: Rec, clip: any) => { me.cue = { n: (me.cue?.n ?? 0) + 1, clip }; };

export function newPlayer(w: World, a: any): Rec {
  return w.add('player', { name: a.name, name_key: a.name.toLowerCase(), pass: a.pass ?? null, avatar: a.avatar, role: a.role, seat: w.D.row('roles', a.role).seat, credits: 0, xp: 0, alignment: a.role === 'pirate' ? w.D.rules.pirate_start_alignment : 0, trust: w.D.rules.trust.start, joined_at: w.now(), last_seen: w.now(), protected_until: w.now() + w.D.rules.protection_days * DAY, ship: null, planet: null, station: null, known: {}, ports: {}, alerts: [], stats: {}, settings: { pay_taxes: true, text: 100, clips: true, posture: 'hold', target: 'shields', special: 'none' }, tutorial: 0, main: null });
}
export const protectedNow = (w: World, p: Rec | undefined) => !!p && p.protected_until > w.now();
/** Republic gear is lent. Returns how many items went back. */
export function recallGear(w: World, me: Rec): number { const l = w.where('gear_item', g => g.owner === me.id && g.from === 'commissioned'); for (const g of l) w.drop('gear_item', g.id); return l.length; }
export { Refuse, HOUR };
