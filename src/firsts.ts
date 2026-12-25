// First times: small goals that pay once, the moment they are done, and survey parties, which are always worth sending. Rows live in data/firsts.json and data/finds.json.
import { World, refuse, on, onJob, span, DAY, MIN, type Rec } from './world.ts';
import { order, earn, gain, xp, level, alert, cr, planetOf } from './people.ts';
import { myWorld, settle, size } from './planet.ts';
import { count } from './missions.ts';

export const firstDone = (me: Rec, r: Rec): boolean => (me.firsts?.[r.id] ?? 0) >= (r.count ?? 1);
/** Whose list somebody works through. A row without who is for governors. */
const listOf = (me: Rec): string => (me.seat === 'planet' ? 'governor' : me.seat === 'station' ? 'commander' : me.role === 'pirate' ? 'pirate' : 'captain');
const mine = (w: World, me: Rec): Rec[] => { const l = listOf(me); return w.D.rows('firsts').filter(r => (r.who ?? 'governor') === l); };
/** The next few somebody could do, nearest first. tier is the planet's for a governor, and the player's level for everyone else. */
export function nextFirsts(w: World, me: Rec, n: number): Rec[] { const p = planetOf(w, me), at = me.seat === 'planet' ? p?.tier ?? 0 : level(w, me); return mine(w, me).filter(r => r.tier <= at && !firstDone(me, r)).slice(0, n); }
on('*', (w, e) => {
  if (!e.player?.id) return; const me = w.get('player', e.player.id); if (!me || me.npc) return;
  for (const r of mine(w, me)) {
    if (r.on !== e.ev || firstDone(me, r)) continue; const pr: any = { n: me.firsts?.[r.id] ?? 0, seen: me.firsts_seen?.[r.id] }; if (!count(w, r, pr, e, {})) continue; (me.firsts ??= {})[r.id] = pr.n; if (r.distinct) (me.firsts_seen ??= {})[r.id] = pr.seen; if (!firstDone(me, r)) continue;
    earn(w, me, r.credits, `First time: ${r.name}`); alert(w, me.id, `${r.name}: done. ${r.xp} experience and ${cr(r.credits)}.`, { kind: 'good', screen: 'home' }); gain(w, me, r.xp);
  }
});

// ---- survey parties: short, cheap and always there
const today = (w: World, p: Rec) => { const d = Math.floor(w.now() / DAY); return p.party?.day === d ? p.party.n as number : 0; };
export const partyOut = (w: World, p: Rec) => w.find('job', j => j.kind === 'party' && j.planet === p.id);
export const partyTime = (w: World, p: Rec) => { const P = w.D.rules.planet.party; return Math.round(Math.min(P.most_minutes, P.minutes * P.time_growth ** today(w, p)) * MIN); };
order('party', (w, me) => {
  const p = myWorld(w, me); if (partyOut(w, p)) refuse('One party is out already.'); const ms = partyTime(w, p); p.party = { day: Math.floor(w.now() / DAY), n: today(w, p) + 1 };
  w.job('party', w.now() + ms, { planet: p.id, player: me.id, title: 'Survey party' }); return `They are on their way. Back in ${span(ms)}.`;
});
onJob('party', (w, j) => {
  const p = w.get('planet', j.planet), me = w.get('player', j.player); if (!p) return; settle(w, p); const r = w.weighted(w.D.rows('finds') as any[]); let n = 0;
  if (r.good) { n = Math.round(w.D.rules.planet.base_ore_per_hour * size(w, p) * r.hours * (0.7 + w.rand() * 0.6)); p.stock[r.good] = (p.stock[r.good] ?? 0) + n; } for (const [g, q] of Object.entries(r.stock ?? {})) p.stock[g] = (p.stock[g] ?? 0) + (q as number);
  if (!me) return; if (r.credits) earn(w, me, r.credits, 'Survey party'); xp(w, me, 'probe', 'party'); alert(w, me.id, `Survey party: ${r.text.replace('{n}', n.toLocaleString('en-US'))}`, { kind: 'good', screen: 'survey' }); w.emit('party_back', { player: me, planet: p, find: r.id });
});
