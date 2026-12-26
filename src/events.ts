import { meet, rememberReply, replies } from './faces.ts';
// Event cards: one engine for natives, riots, inspections, wrecks and offers. A card is a row in data/events.json.
import { World, refuse, clamp, on, onJob, DAY, HOUR, type Rec } from './world.ts';
import { order, earn, spend, cr, xp, align, trust, alert, alertCompany, company, level, news, shipOf, planetOf, stationOf, whereIs, idle, pointName } from './people.ts';
import { shipStats, room, addCargo, takeCargo } from './ship.ts';
import { settle } from './planet.ts';
import { settleStation } from './station.ts';
import { resolveHail, refuge } from './pursuit.ts';
import { ambush } from './contract_help.ts';

export const cardRow = (w: World, id: string): Rec => w.D.t.events.byId.get(id);
export const fill = (t: string, d: any) => String(t).replace(/\{(\w+)\}/g, (_, k) => (typeof d[k] === 'number' ? d[k].toLocaleString('en-US') : d[k] ?? k));
const seatPlace = (w: World, me: Rec): Rec | undefined => planetOf(w, me) ?? stationOf(w, me);
/** Puts a card in front of somebody. Nobody gets the same card twice at once, or more than three in all. */
export function deal(w: World, me: Rec, id: string, data: any = {}): Rec | null {
  const r = cardRow(w, id); if (!r || w.find('event_card', c => c.player === me.id && c.row === id)) return null; if (r.weight > 0 && w.where('event_card', c => c.player === me.id).length >= 3) return null; const p = seatPlace(w, me), d = { place: p?.name ?? pointName(w, whereIs(w, me)), name: me.name, place_id: p?.id ?? null, ...data }, c = w.add('event_card', { row: id, player: me.id, data: d, t: w.now(), ends_at: w.now() + r.hours * HOUR });
  if(['hail','inspection'].includes(id))meet(w,me,c);
  if(c.face||r.creature)me.soundNotice={key:r.creature?'creature':c.face.regular?'regular':'hail',n:(me.soundNotice?.n??0)+1};
  if(id==='hail'){
    const ship=shipOf(w,me);
    if(ship){ c.ship=ship.id; c.course=ship.trip; ship.trip=null; ship.hail=c.id; }
  }
  w.job('card', c.ends_at, { card: c.id }); alert(w, me.id, fill(`${r.name}. ${r.text}`, d).slice(0, 180), { kind: r.seat === 'ship' && r.hours <= 1 ? 'danger' : 'warn', screen: 'event', q: { id: c.id }, ends_at: c.ends_at, key: c.id }); return c;
}
/** What stops this player choosing something, or null. */
export function cannotChoose(w: World, me: Rec, x: any): string | null {
  const n = x.need ?? {}, p = seatPlace(w, me); if (n.credits && me.credits < n.credits) return `Needs ${cr(n.credits)}`; for (const [g, q] of Object.entries(n.stock ?? {})) if ((p?.stock?.[g] ?? 0) < (q as number)) return `Needs ${q} ${w.D.good(g).name.toLowerCase()} in store`; if (n.troops && (p?.troops ?? 0) < n.troops) return `Needs ${n.troops} troops`; return null;
}
/** The odds as they stand for this player: trust or a scanner can move them. */
export function oddsFor(w: World, me: Rec, x: any): any[] { if (!x.odds) return []; const k = x.odds_from === 'trust' ? (me.trust - 50) / 200 : x.odds_from === 'scan' ? (shipOf(w, me) ? shipStats(w, shipOf(w, me)!).scan * 0.06 : 0) : 0; const p = clamp(x.odds[0].p + k, 0.05, 0.95); return x.odds.map((o: any, i: number) => ({ ...o, p: i ? o.p * (1 - p) / (1 - x.odds[0].p) : p })); }
export function answer(w: World, me: Rec, c: Rec, choice: string): string {
  const r = cardRow(w, c.row), x = replies(w,c).find((x: any) => x.id === choice) ?? refuse('That is not one of the choices.'), no = cannotChoose(w, me, x); if (no) refuse(no + '.'); w.drop('event_card', c.id); me.alerts = (me.alerts ?? []).filter((a: any) => a.key !== c.id); const out: string[] = []; rememberReply(me,c,choice); if(c.face)me.onLine=c.face; if(c.row==='hail' && shipOf(w,me)) shipOf(w,me)!.hail=null; if (x.fx) out.push(...apply(w, me, x.fx, c.data));
  if (x.odds) { let u = w.rand(), pick = x.odds.at(-1); for (const o of oddsFor(w, me, x)) { if (u < o.p) { pick = o; break; } u -= o.p; } out.unshift(pick.text); out.push(...apply(w, me, pick.fx ?? {}, c.data)); }
  if(c.row==='hail'){ resolveHail(w,me,c,!!x.fx?.run); if(x.fx?.run) out.push(w.D.t.pursuit.running); }
  if(r.creature)(me.fieldNotes??=[]).unshift({id:r.id,t:w.now(),place:c.data.place,line:choice===r.default?w.D.t.events.wildlife.left:r.log});
  me.onLine=null;
  xp(w, me, 'event', c.row); w.emit('card_done', { player: me, card: c.row, choice, id: c.id }); return fill(out.filter(Boolean).join(' ') || 'Done.', c.data);
}
order('choose', (w, me, a) => { const c = w.need('event_card', a.id, 'card'); if (c.player !== me.id) refuse('That is not for you.'); const msg = answer(w, me, c, String(a.choice)); return { msg, open: me.battle ? 'battle' : 'home' }; });
onJob('card', (w, j) => { const c = w.get('event_card', j.card), me = c && w.get('player', c.player); if (!c) return; if (!me) return w.drop('event_card', c.id); const r = cardRow(w, c.row); let ch = r.default; if (cannotChoose(w, me, r.choices.find((x: any) => x.id === ch))) ch = (r.choices.find((x: any) => !cannotChoose(w, me, x)) ?? r.choices[0]).id; if (cannotChoose(w, me, r.choices.find((x: any) => x.id === ch))) return w.drop('event_card', c.id); const msg = answer(w, me, c, ch); alert(w, me.id, `${r.name}: you did not answer, so it went the usual way. ${msg}`, { screen: 'home' }); });

/** Everything a choice can do. A new card only needs these words; it never needs new code. */
export function apply(w: World, me: Rec, f: any, d: any = {}): string[] {
  const out: string[] = [], p = seatPlace(w, me), s = shipOf(w, me), lv = level(w, me); if (p) p.modules ? settleStation(w, p) : settle(w, p); const bump = (k: string, n: number, hi = 100) => { if (p && p[k] !== undefined) p[k] = clamp(p[k] + n, 0, hi); };
  if (f.credits) { if (f.credits < 0) { const n = Math.min(me.credits, -f.credits); if (n > 0) spend(w, me, n, fill(d.why ?? 'An event', d)); } else earn(w, me, f.credits, 'An event'); out.push(`${f.credits > 0 ? '+' : ''}${cr(f.credits)}.`); } if (f.credits_level) { const n = Math.round(f.credits_level * lv ** 1.35 * (0.9 + w.rand() * 0.2)); earn(w, me, n, 'An event'); out.push(`+${cr(n)}.`); }
  if (f.align) align(w, me, f.align); if (f.trust) trust(w, me, f.trust); if (f.xp) xp(w, me, 'event', 'bonus', f.xp / 6); const o = w.get('player', d.other_id); if (f.other_credits && o) earn(w, o, f.other_credits, `A gift from ${me.name}`); if (f.tell && o) alert(w, o.id, fill(f.tell, d), { screen: 'home' }); if (f.tell_company) alertCompany(w, company(w, me)?.id, fill(f.tell_company, d), { screen: 'dyson' }); if (f.news) news(w, fill(f.news, d), p?.point, 'world');
  if (p) { for (const [g, q] of Object.entries(f.stock ?? {})) p.stock[g] = Math.max(0, (p.stock[g] ?? 0) + (q as number)); for (const [g, q] of Object.entries(f.stock_share ?? {})) p.stock[g] = Math.floor((p.stock[g] ?? 0) * (1 + (q as number))); for (const k of ['unrest', 'morale', 'health', 'reputation']) if (f[k]) bump(k, f[k]); if (f.troops) p.troops = Math.max(0, p.troops + f.troops); if (f.pop_share && p.pop) p.pop *= 1 + f.pop_share;
    if (f.boost) { p.boost = f.boost; p.boost_until = w.now() + (f.days ?? 7) * DAY; } if (f.mood) { p.mood = f.mood; p.mood_until = w.now() + (f.days ?? 7) * DAY; } if (f.cure) p.disease = 0;
    if (f.quota && p.quota) { const q = p.quota; if (f.quota === 'fill') { const n = Math.floor(Math.min(q.need - q.given, p.stock[q.good] ?? 0)); p.stock[q.good] -= n; q.given += n; out.push(`${n} loaded.`); if (q.given >= q.need) { trust(w, me, 2); align(w, me, 4); w.emit('quota_met', { player: me, planet: p }); } } if (f.quota === 'cut') q.need = Math.round(q.need * 0.67); if (f.quota === 'hide') q.given = q.need; } }
  if (s) { for (const [g, q] of Object.entries(f.cargo ?? {})) { const n = Math.min(room(w, s), q as number); if (n > 0) { addCargo(s, g, n, 0); out.push(`+${n} ${g}.`); } } if (f.hull_share) s.hp = Math.max(1, s.hp + shipStats(w, s).hull * f.hull_share); if (f.toll) { const worth = Object.entries(s.cargo).reduce((a, [g, q]: any) => a + q * w.D.good(g).price, 0), n = Math.min(me.credits, Math.max(f.minimum??w.D.t.faces.toll, Math.round(worth * f.toll * 2))); if (n) spend(w, me, n, 'A toll'); out.push(`You pay ${cr(n)}.`); }
    if (f.inspect) { const hot = Object.entries({ ...(s.stolen ?? {}) }) as [string, number][]; if (hot.length && !(shipStats(w, s).hide_cargo && w.chance(0.8))) { for (const [g, q] of hot) takeCargo(s, g, q); trust(w, me, -1); w.emit('fine', { player: me, amount: 250 * lv, why: 'Flagged cargo' }); out.push('They took the flagged goods and wrote you a fine.'); } else { align(w, me, 1); out.push('They thanked you and left.'); } }
    if (f.lose_ship) { w.emit('lose_ship', { player: me, ship: s, why: f.lose_ship }); } else if (f.fight) { if (s.docked) s.docked = null; ambush(w, me, s, f.fight, 'They came for you'); } }
  return out;
}

// ---- where cards come from
const awake = (w: World, me: Rec) => !me.removed && idle(w, me) < 4 * DAY;
on('day', w => { for (const me of w.where('player', p => awake(w, p))) { if (!w.chance(w.D.rules.mission.card_chance_per_day)) continue; const r = w.weighted(w.D.rows('events').filter(r => r.weight > 0 && (r.seat === 'any' || r.seat === me.seat)) as any[]); if (r.seat === 'ship' && (!shipOf(w, me) || shipOf(w, me)!.battle)) continue; if (r.seat !== 'ship' && me.seat !== 'ship' && !seatPlace(w, me)) continue; deal(w, me, r.id); } });
on('arrive', (w, { player: me, ship: s, point }) => { if (s.battle || s.chase || s.hail || s.shot || refuge(w,point) || !w.chance(w.D.rules.mission.travel_card_chance)) return; const flagged = Object.keys(s.stolen ?? {}).length > 0, rich = Object.keys(s.cargo).length > 0; deal(w, me, flagged || me.alignment < -100 ? w.pick(['inspection', 'inspection', 'hail']) : rich ? w.pick(['hail', 'hail', 'inspection']) : 'inspection'); });
on('day', w => {
  const P = w.D.rules.planet; for (const p of w.where('planet', p => p.status === 'owned' && p.owner)) { const me = w.get('player', p.owner)!, t = w.D.row('planet_types', p.type); settle(w, p);
    if (p.gov !== 'republic' && !p.natives && w.chance(P.native_chance_per_day)) { p.natives = true; w.emit('natives', { player: me, planet: p }); } if (w.chance(P.accident_chance_per_day * t.accidents)) w.emit('collapse', { player: me, planet: p }); if (!p.disease && w.chance(P.disease_chance_per_day * clamp((100 - p.health) / 40, 0.2, 2))) { p.disease = w.now() + 10 * DAY; w.emit('disease', { player: me, planet: p }); }
  }
  for (const p of w.where('planet', p => p.status === 'npc')) { p.stock.food = Math.max(0, (p.stock.food ?? 0) - p.pop); p.stock.medicine = Math.max(0, (p.stock.medicine ?? 0) - p.pop * 0.06); }
});
export function findCreature(w:World,me:Rec,source:'daily'|'scan'){
  if(me.removed||w.where('event_card',c=>c.player===me.id).length>=3||
    w.find('event_card',c=>c.player===me.id&&cardRow(w,c.row)?.creature))return;
  const list=w.D.rows('events').filter(r=>r.creature&&r.seat===me.seat&&!me.fieldNotes?.some((x:any)=>x.id===r.id));
  if(!list.length)return;
  // Isolated sequence so a side trip cannot reroll combat, trade or other encounters.
  const n=me.searchCount=(me.searchCount??0)+1;
  const draw=((Math.imul(n+w.U.seed+me.id.length,2654435761)>>>0)/2**32);
  if(draw<w.D.t.events.wildlife[source])return deal(w,me,list[n%list.length].id);
}
on('creature_scan',(w,{player})=>findCreature(w,player,'scan'));
on('day',w=>{for(const me of w.where('player',p=>awake(w,p)&&!!(seatPlace(w,p)||shipOf(w,p))))findCreature(w,me,'daily');});
export { seatPlace };
