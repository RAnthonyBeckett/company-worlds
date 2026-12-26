// A captain, a pirate and a station commander who play alone and look in as often as the governor in steward.ts does.
import type { World, Rec } from '../src/world.ts';
import { DAY, HOUR, MIN } from '../src/world.ts';
import { person, doIt, fresh, pass, type Clock } from './util.ts';
import { sittings } from './steward.ts';
import { level } from '../src/people.ts';
import { distances } from '../src/map.ts';
import { quote, isPort } from '../src/market.ts';
import { deals, room, repairCost, hullPrice, tradeIn, gearFor, shipStats } from '../src/ship.ts';
import { canAdd, slotsFor, stationPower } from '../src/station.ts';

const STEP = 10_000;
export class Hand {
  w: World; c: Clock; id: Rec; role: string; t0: number; marks: Record<string, number> = {}; early = 0; posted = 0; errands = 0; trips = 0; robbed = 0; built = 0; lost = 0; no: Record<string, number> = {}; end = 0; earned = 0; hulls: string[] = []; plan: [number, number][] = [];
  constructor(w: World, c: Clock, role: string, start: any = {}) { this.w = w; this.c = c; this.role = role; this.t0 = w.now(); this.id = person(w, role, { start }); }
  get me() { return fresh(this.w, 'player', this.id); } get s() { return this.w.get('ship', this.me.ship)!; } get st() { return this.w.get('station', this.me.station)!; } get min() { return (this.w.now() - this.t0) / MIN; }
  can(name: string, args: any = {}) { try { doIt(this.w, this.id, name, args); return true; } catch (e: any) { const k = `${name}: ${e.message}`; this.no[k] = (this.no[k] ?? 0) + 1; return false; } }
  mark(k?: string) { if (k) this.marks[k] ??= this.min; for (let l = 2; l <= level(this.w, this.me); l++) this.marks['L' + l] ??= this.min; }
  wait(ms: number) { for (let left = ms; left > 0; left -= STEP) { pass(this.w, this.c, Math.min(STEP, left));
      // The scripted pilot is at the controls. A new blocking hail needs an answer.
      if(this.s?.hail) this.can('choose',{id:this.s.hail,choice:'pay'});
      this.mark(); } } get here() { return this.min < this.end; }
  till(m: number) { while (this.min < m) { pass(this.w, this.c, Math.min(10 * MIN, (m - this.min) * MIN)); this.mark(); } }
  play(days: number, plan = sittings(days)) { for (const [at, n] of plan) { this.till(at); this.end = at + n; if (this.role === 'commander') this.desk(); else this.fly(); if (at === 0) this.early = Object.keys(this.me.firsts ?? {}).length; } this.till(days * 1440); return this; }

  // ---- the two who fly
  /** Every ten seconds until the ship is where it was sent. */
  go(to: string) { const { w } = this; if (this.s.point === to) return true; while (this.s.cool_until > w.now()) this.wait(STEP); this.can('undock'); if (!this.can('travel', { to: w.get('point', to)!.n })) return false; let n = 0; while (this.me.ship && this.s.point !== to && n++ < 400) this.wait(STEP); this.mark('move'); return this.me.ship && this.s.point === to; }
  dock(id: string) { if (this.s.docked !== id) this.can('dock', { at: id }); return this.s.docked === id; }
  shop() {
    const { w } = this, s = this.s, p = w.get('station', s.docked); if (!p || !isPort(p)) return; this.can('refuel'); if (repairCost(w, s) > 0) this.can('repair'); const lv = level(w, this.me), now = w.D.row('ships', s.hull).level;
    const h = w.D.rows('ships').filter(h => h.level <= lv && h.level > now && hullPrice(w, p, h) - tradeIn(w, s) < this.me.credits * 0.85).at(-1); if (h && this.can('buy_ship', { hull: h.id })) { this.hulls.push(`${h.id} ${clock(this.min)}`); this.mark('ship' + h.level); this.can('refuel'); }
    const want = this.role === 'pirate' ? ['pulse', 'screen', 'racks'] : ['racks', 'screen', 'pulse', 'scanner1']; const on = w.where('gear_item', g => g.owner === this.me.id).map(g => g.row); for (const id of want) if (!on.includes(id) && on.length < now + (now > 1 ? 2 : 0) && on.length < shipStats(w, this.s).slots) { const o = gearFor(w, p).find(x => x.g.id === id); if (o && o.price < this.me.credits * 0.5 && this.can('buy_gear', { gear: id })) { this.mark('gear'); on.push(id); } }
  }
  /** Ships cost much more where nobody asks questions, so a pirate with the money goes to a Republic yard. */
  yard(): boolean { const { w } = this, s = this.s, now = w.D.row('ships', s.hull), h = w.D.rows('ships').filter(h => h.level <= level(w, this.me) && h.level > now.level && h.price - tradeIn(w, s) < this.me.credits * 0.9).at(-1); if (!h || w.get('station', s.docked)?.kind === 'republic') return false; const d = distances(w, s.point), p = w.where('station', x => x.kind === 'republic').sort((a, b) => d.get(a.point)! - d.get(b.point)!)[0]; w.tx(() => { this.me.known[p.point] = 1; }); if (!this.go(p.point) || !this.dock(p.id)) return false; this.shop(); return true; }
  /** The best thing to do with this hold from here: what to buy, and where it goes. */
  run() {
    const { w } = this, s = this.s, d = distances(w, s.point), here = w.get('station', s.docked), n = room(w, s); let best: any = null; if (!here) return null; for (const q of w.where('station', x => isPort(x) && !x.junkyard && (d.get(x.point) ?? 99) <= 4 && x.id !== here.id)) for (const g of deals(w, here).sells) { if (!deals(w, q).buys.includes(g)) continue; const qty = Math.min(n, Math.floor(this.me.credits * 0.95 / quote(w, here, g, 1, 'buy') / 1.1), Math.floor(here.stock[g] ?? 0)); if (qty < 1) continue; const gain = (quote(w, q, g, qty, 'sell') - quote(w, here, g, qty, 'buy')) / (d.get(q.point)! + 1); if (gain > 0 && (!best || gain > best.gain)) best = { g, q, qty, gain }; } return best;
  }
  /** One job from the board: a letter, a world that is short of something, or a haul that fits in one hold. */
  errand(): boolean {
    const { w } = this, me = this.me, s = this.s, d = distances(w, s.point), here = w.get('station', s.docked); if (Object.keys(s.stolen).length) return false; const letter = w.find('mission', m => m.player === me.id && m.state === 'active' && m.row === 'courier'); if (letter && this.posted !== this.end && (d.get(letter.data.point) ?? 99) <= 4) { this.posted = this.end; this.wait(20_000); return this.go(letter.data.point); }
    const jobs: { good: string; qty: number; place: string; take: [string, any]; give: [string, any] }[] = []; for (const m of w.where('mission', m => m.player === me.id && m.row === 'relief')) jobs.push({ good: m.data.good, qty: m.data.need, place: m.data.place, take: m.state === 'offered' ? ['mission_take', { id: m.id }] : ['settings', {}], give: ['sell', { good: m.data.good, qty: m.data.need }] });
    for (const k of w.where('contract', k => k.type === 'haul' && (k.state === 'open' && k.trust_needed <= me.trust || k.state === 'taken' && k.taker === me.id))) jobs.push({ good: k.good, qty: k.qty - k.given, place: k.place, take: k.state === 'open' ? ['contract_take', { id: k.id }] : ['settings', {}], give: ['contract_deliver', { id: k.id }] });
    const at = (id: string) => (w.get('station', id) ?? w.get('planet', id))?.point as string; for (const j of jobs.filter(j => at(j.place) && d.get(at(j.place))! <= 5 && j.qty <= room(w, s)).sort((a, b) => d.get(at(a.place))! - d.get(at(b.place))!)) {
      if (!here || !deals(w, here).sells.includes(j.good) || quote(w, here, j.good, j.qty, 'buy') > me.credits * 0.9 || !this.can('buy', { good: j.good, qty: j.qty })) continue; this.can(...j.take); this.wait(20_000); w.tx(() => { this.me.known[at(j.place)] = 1; }); if (this.go(at(j.place)) && this.dock(j.place)) { this.can(...j.give); this.trips++; this.errands++; } return true; }
    return false;
  }
  fly() {
    const { w } = this; if (!this.me.ship) { this.lost++; this.can('pod_choose', { at: this.me.pod?.choose?.[0] }); this.can('buy_ship', { hull: 'runabout' }); } if (!this.me.firsts?.c_scan && !this.me.firsts?.p_scan && this.min > 5) { this.can('undock'); if (this.can('scan_deep')) this.wait(3.2 * MIN); }
    while (this.here && this.me.ship) {
      if (this.s.busy || this.s.trip) { this.wait(MIN); continue; } if (!this.s.docked) { const p = w.find('station', x => x.point === this.s.point && isPort(x)); if (p) this.dock(p.id); } if (this.s.docked) { this.can('sell_all'); this.shop(); }
      for (const m of w.where('mission', m => m.player === this.me.id && m.state === 'offered' && ['courier', 'lookaround'].includes(m.row))) this.can('mission_take', { id: m.id }); const quick = w.find('mission', m => m.player === this.me.id && m.state === 'active' && m.row === 'lookaround'); if (quick && this.trips > 2) { this.can('undock'); if (this.can('scan_deep')) { this.wait(3.2 * MIN); continue; } }
      if (this.role === 'pirate' && ((!Object.keys(this.s.stolen).length && this.yard()) || this.rob())) continue;
      if (this.trips > 3 && this.errand()) continue; const r = this.run(); this.wait(40_000); if (r) this.can('buy', { good: r.g, qty: r.qty }); const d = distances(w, this.s.point), to = r?.q ?? w.where('station', x => isPort(x) && !x.junkyard && x.point !== this.s.point).sort((a, b) => d.get(a.point)! - d.get(b.point)!)[w.int(0, 2)]; w.tx(() => { this.me.known[to.point] = 1; });
      if (this.go(to.point)) { this.trips++; this.dock(to.id); this.can('sell_all'); } else { this.can('tow'); this.wait(MIN); }
    }
    if (this.me.ship && !this.s.busy && !this.s.trip) { const b = w.get('point', this.s.point)!.bodies.find((b: any) => b.kind === 'belt'); if (b && room(w, this.s) > 5) { this.can('undock'); this.can('mine', { body: b.id, hours: this.min > 1440 ? 12 : 2 }); } }
  }
  /** Goes after the lone trader the game told them about, or anybody weaker who happens to be here. */
  rob(): boolean {
    const { w } = this, s = this.s, prey = w.find('ship', x => x.tag === 'prey-' + this.me.id && Object.keys(x.cargo).length) ?? w.find('ship', x => !!x.npc && x.point === s.point && !x.moving && ['free', 'corp'].includes(x.side) && Object.keys(x.cargo).length && w.D.row('ships', x.hull).level <= w.D.row('ships', s.hull).level); if (!prey || room(w, s) < shipStats(w, s).hold * 0.3 || s.hp < shipStats(w, s).hull * 0.5) return false;
    this.wait(20_000); if (!this.go(prey.point)) return false; if (w.get('ship', prey.id)?.point !== this.s.point) return true; this.can('undock'); if (!this.can('attack', { ship: prey.id })) return false;
    for (let i = 0; i < 30; i++) { const b = w.get('battle', this.me.battle); if (!b || b.over) break; if (!this.can('fight', { posture: 'press', target: 'shields', weapon: 'guns', special: i > 1 ? 'demand' : 'none' })) this.wait(MIN); this.wait(STEP); } this.can('fight_done'); if (!this.me.ship) return true;
    if (Object.keys(this.s.stolen).length) { this.robbed++; this.mark('robbed'); const d = distances(w, this.s.point), f = w.where('station', x => x.kind === 'independent' && isPort(x) && Object.keys(this.s.stolen).some(g => x.buys.includes(g))).sort((a, b) => d.get(a.point)! - d.get(b.point)!)[0]; if (f) { w.tx(() => { this.me.known[f.point] = 1; }); if (this.go(f.point) && this.dock(f.id)) { this.can('sell_all'); this.mark('fenced'); } } }
    return true;
  }

  // ---- the one who stays
  desk() { const { w } = this; for (const [n, a] of [['fees', { dock: 40, repair: 100, hull: 100 }], ['dock_rules', { default: 'admit', min_alignment: -1000 }]] as const) if (!this.me.firsts?.['s_' + (n === 'fees' ? n : 'rules')]) this.can(n, a);
    while (this.here) { this.can('station_collect'); this.can('hail'); for (let i = 0; i < 6 && this.st.queue.length < 5; i++) { const x = this.next(); if (!x || !this.can('module', x)) break; } this.wait(30_000); this.count(); } while (this.st.queue.length < 8) { const x = this.next(); if (!x || !this.can('module', x)) break; } this.can('hail'); }
  count() { const s = this.st, n = s.modules.length + s.satellites.length + s.defences.length - 3; if (n > 0) this.mark('module'); if (n >= 4) this.mark('four'); if (s.modules.some((m: any) => m.row === 'repair')) this.mark('repair'); this.built = n; }
  next(): any { const { w } = this, me = this.me, s = this.st, M = w.D.t.modules, had = (id: string) => [...s.modules, ...s.satellites, ...s.defences, ...s.queue].some((m: any) => m.row === id), pw = stationPower(w, s), load = s.queue.reduce((a: number, q: any) => a + (w.D.t.modules.byId.get(q.row)?.power ?? 0), 0);
    if (pw.make - pw.use + load < 6 && !canAdd(w, me, s, 'modules', w.D.row('modules', 'power'))) return { id: 'power' }; for (const [kind, rows] of [['modules', M.rows], ['satellites', M.satellites], ['defences', M.defences]] as [any, Rec[]][]) for (const r of rows) if (!had(r.id) && !canAdd(w, me, s, kind, r) && r.id !== 'sphere_assembly') return { kind, id: r.id, lane: w.get('point', w.where('lane', l => l.a === s.point || l.b === s.point).map(l => (l.a === s.point ? l.b : l.a)).find(x => !w.get('point', x)!.hidden))?.n };
    const four = ['dock', 'power', 'storage', 'housing'], n = (id: string) => [...s.modules, ...s.queue].filter((m: any) => m.row === id).length, r = four.filter(id => !canAdd(w, me, s, 'modules', w.D.row('modules', id))).sort((a, b) => n(a) - n(b))[0]; return r && (n(r) < 2 || s.modules.length + s.queue.length < slotsFor(w, level(w, me)) - 1) ? { id: r } : null; }
}
export const clock = (min?: number) => (min === undefined ? 'never' : min < 100 ? `${min.toFixed(1)} min` : min < 2880 ? `${(min / 60).toFixed(1)} h` : `${(min / 1440).toFixed(1)} d`);
export const told = (h: Hand) => Object.entries(h.marks).map(([k, v]) => `${k} ${clock(v)}`).join(', ');
export { DAY, HOUR, MIN };
