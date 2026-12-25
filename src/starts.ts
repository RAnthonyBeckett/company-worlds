// Things the game sets off so that a mission never waits on luck: a raid, a rival, trouble on the lanes, a convoy, a ship to rob.
// A row in data/missions.json names one under "start"; its numbers say how strong, how soon and how often.
import { World, clamp, HOUR, type Rec } from './world.ts';
import { alert, idle, pointName, shipOf, stationOf, whereIs } from './people.ts';
import { distances } from './map.ts';
import { danger, incident } from './ship.ts';
import { deal } from './events.ts';
import { ambush } from './contract_help.ts';
import { begin } from './siege.ts';

/** Each returns true if it happened, or false to be tried again within the hour. m is the side mission it belongs to, if any. */
export const STARTS: Record<string, (w: World, me: Rec, s: any, m?: Rec) => boolean> = {
  dispute: (w, me) => !!deal(w, me, 'dispute'),
  raid: (w, me, s) => {
    const p = stationOf(w, me); if (!p || w.find('siege', g => g.target === p.id)) return false; const n = clamp(p.level + (s.over ?? 0), 1, 10);
    begin(w, p, [{ player: null, ship: null, name: 'Raiders', level: n, troops: 12 * n, siege: 0, hp: 100 }], { lead: null, goal: 'sack', npc: 'Raiders', why: 'raiders' }); return true;
  },
  // Only while the captain is at the controls: nobody should lose a ship to a mission in their sleep.
  rival: (w, me, s) => { const x = shipOf(w, me); return !!x && !x.moving && idle(w, me) < HOUR && !!ambush(w, me, x, 'raider', 'They have heard of you', clamp(w.D.row('ships', x.hull).level + (s.over ?? 0), 1, 10)); },
  trouble_spots: (w, me, s) => {
    const d = distances(w, whereIs(w, me)), near = w.where('point', p => !p.hidden && p.id !== w.U.earth && (d.get(p.id) ?? 99) <= 6 && d.get(p.id) !== 0); let n = near.filter(p => danger(w, p.id) > 0).length; const calm = near.filter(p => !danger(w, p.id));
    while (n++ < s.spots && calm.length) { const p = calm.splice(w.int(0, calm.length - 1), 1)[0]; incident(w, p.id); me.known[p.id] = 1; alert(w, me.id, `Raiders have been seen near ${pointName(w, p.id)}.`, { screen: 'map' }); } return true;
  },
  convoy: (w, me, s, m) => {
    if (!m || w.find('contract', k => k.id === m.data.contract && k.state === 'taken')) return true; const to = m.data.works_point, d = distances(w, to), from = w.pick(w.where('point', p => !p.hidden && (d.get(p.id) ?? 0) >= 2 && d.get(p.id)! <= 5)); if (!from) return false;
    const k = w.add('contract', { type: 'escort', title: 'Escort', by: m.data.company_id, poster: null, state: 'taken', taker: me.id, taken_at: w.now(), made_at: w.now(), reward: 0, base: 0, trust_needed: 0, days: 0, from: from.id, to, hits: s.hits ?? 1, met: whereIs(w, me) === from.id, mission: m.id, ends_at: m.ends_at + HOUR });
    m.data.contract = k.id; m.data.point = from.id; alert(w, me.id, `${m.name}: the convoy is waiting at ${pointName(w, from.id)}.`, { screen: 'map', q: { sel: from.n } }); return true;
  },
  target: (w, me, s, m) => {
    const old = m && w.get('ship', m.data.target); if (!m || (old && (old.battle || old.side === 'wanted' || Object.keys(old.cargo).length))) return true; if (old) w.drop('ship', old.id); const to = m.data.works_point, d = distances(w, to), near = w.where('point', p => !p.hidden && (s.at_works ? p.id === to : (d.get(p.id) ?? 0) >= 1 && d.get(p.id)! <= 4)); if (!near.length) return false; const at = w.pick(near), mine = w.D.row('ships', shipOf(w, me)?.hull ?? 'runabout').level;
    const lv = clamp(mine + (s.over ?? 0), 1, 10), hull = s.hull ? w.D.row('ships', s.hull) : [...w.D.rows('ships')].sort((a, b) => Math.abs(a.level - lv) - Math.abs(b.level - lv))[0], hunted = s.side === 'wanted';
    const x = w.add('ship', { npc: hunted ? 'raider' : 'freighter', guest: true, tag: m.id, name: s.name, hull: hull.id, owner: null, corp: null, side: s.side, align: hunted ? -400 : 50, point: at.id, hp: hull.hull, shield: hull.shield, cargo: hunted ? {} : { alloy: Math.round(hull.hold * 0.6) }, bounty: hunted ? 200 * hull.level : 0 });
    m.data.target = x.id; m.data.tag = m.id; m.data.point = at.id; alert(w, me.id, `${m.name}: ${s.name} is at ${pointName(w, at.id)}.`, { screen: 'map', q: { sel: at.n } }); return true;
  },
};
/** Clears away whatever was set up for a mission that has ended. */
export function tidy(w: World, m: Rec) {
  const k = w.get('contract', m.data?.contract); if (k?.mission === m.id && k.state === 'taken') k.state = 'void';
  for (const s of w.where('ship', s => s.tag === m.id)) if (s.battle) s.temp = true; else w.drop('ship', s.id);
}
