// Home, for captains, pirates and commanders: how far you are, what pays once, and the short job that is always there. A governor's is in screens_planet.ts.
import { act, go, homePanels, until, N, cr, type Panel } from './screens.ts';
import type { Rec } from './world.ts';
import { level, shipOf, stationOf, pointName } from './people.ts';
import { nextFirsts } from './firsts.ts';
import { hailOut, preyOf } from './early.ts';

const firstsPanel = (me: Rec, F: Rec[]): Panel[] => (F.length ? [{ k: 'table', title: 'First times, each paid once', head: ['Do this', 'Pays', ''], rows: F.map(r => [{ t: r.name, sub: (r.count ?? 1) > 1 ? `${me.firsts?.[r.id] ?? 0} of ${r.count}` : undefined }, `${r.xp} experience, ${cr(r.credits)}`, r.screen === 'home' ? '' : [go('Go to it', r.screen)]]) } as Panel] : []);
homePanels.push(({ w, me }) => {
  const s = me.seat === 'station' ? stationOf(w, me) : me.seat === 'ship' ? shipOf(w, me) : undefined; if (!s) return []; const lv = level(w, me), L = w.D.t.levels.rows, next = L[lv], acts: any[] = [];
  const items: any[] = [next ? { label: `Level ${lv}`, value: me.xp - L[lv - 1].xp, max: next.xp - L[lv - 1].xp, text: `${N(next.xp - me.xp)} experience to level ${lv + 1}` } : { label: `Level ${lv}`, value: 1, max: 1, text: 'top of the ladder' }];
  if (me.seat === 'station') { const j = hailOut(w, s), q = s.queue[0]?.job && w.get('job', s.queue[0].job); if (q) items.push({ label: q.title, run: [q.started_at, q.ends_at], text: until(q.ends_at) }); if (j) items.push({ label: 'Freighter on its way', run: [j.started_at, j.ends_at], text: until(j.ends_at) }); else acts.push(act('Call in a freighter', 'hail', {}, { kind: 'primary' })); }
  const x = me.role === 'pirate' && preyOf(w, me), at = x && w.get('point', x.point); if (x && at) acts.push(x.point === s.point && !s.trip ? go(`Rob ${x.name}`, 'scan') : go(`${x.name} is alone at ${pointName(w, at.id)}`, 'map', { sel: at.n }));
  return [{ k: 'bars', title: 'How far you are', items, first: true, actions: acts } as Panel, ...firstsPanel(me, nextFirsts(w, me, 4))];
});
