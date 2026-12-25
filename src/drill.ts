// Practice raids: the real rules run on a copy of the station, so nothing is lost, used up or earned.
import { World, refuse, Rng, type Rec } from './world.ts';
import { order } from './people.ts';
import { act, type Panel } from './screens.ts';
import { corners, myStation, weakest } from './station.ts';
import { CORNERS } from './places.ts';
import { placeLevel } from './fight.ts';
import { siegeOf, shieldOf, garrison, mines, strike, after, clash, book, type Attacker, type Shot } from './siege.ts';

/** Three ships that add up to the station's level, with the troops an ordinary raid of that level brings. */
export function wave(w: World, lv: number): Attacker[] { const n = w.D.t.battle.corner.drill_ships; return Array.from({ length: n }, (_, i) => ({ player: null, ship: null, name: `Raider ${i + 1}`, level: lv * (lv < 3 ? w.D.t.battle.corner.drill_ease ?? 1 : 1) / n, troops: Math.round((14 * lv + 10) / n), siege: 0, hp: 100 })); }

export function rehearse(w: World, s: Rec, roll: () => number) {
  const p = structuredClone(s), C = w.D.rules.combat, lv = placeLevel(p), all = wave(w, lv), corner = weakest(w, p, roll), log: Shot[] = []; let ticks = 0;
  const hurt = (a: Attacker, n: number) => { a.hp -= n; if (a.hp <= 0) a.gone = a.dead = true; }, live = () => all.filter(a => !a.gone);
  const m = mines(w, p, corner, all[0], log); if (m) hurt(all[0], m); const mined = m > 0;
  while (live().length && shieldOf(p) > 0 && ticks < 500) { ticks++; const free = live(), { drop, shares } = strike(w, p, corner, free, roll); p.hp = Math.max(0, p.hp - drop); free.forEach((a, i) => hurt(a, shares[i])); after(w, p, corner, all, free, log); }
  const left = live(), got_in = left.length > 0 && shieldOf(p) <= 0; let held = true;
  if (got_in) {
    book(w, log, [300, 'r' + all.indexOf(left[0]), 'gun' + corner, 'hull']); const force = (side: number, owner: string | null, n: number, level: number) => ({ side, owner, level, n, n0: n, order: null, rest: 0 });
    const A = force(0, null, left.reduce((n, a) => n + a.troops, 0), Math.max(1, Math.round(lv))), D = force(1, s.owner, garrison(w, p), lv); let win: number | null = null; for (let r = 1; win === null; r++) win = clash(w, A, D, r, roll).win; held = win === 1;
  }
  return { at: w.now(), corner, wave: all.length, killed: all.filter(a => a.dead).length, got_in, held, mined, hours: ticks * C.siege_tick_minutes / 60, log };
}
export function tell(d: any): string {
  const where = `the ${CORNERS[d.corner]} corner`, shot = `${d.killed === d.wave ? 'All' : d.killed ? `${d.killed} of the` : 'None of the'} ${d.wave} were shot down`;
  if (!d.got_in) return `They came in at ${where} and never got through. ${shot}.`; return `They got in at ${where} after ${d.hours} hours. ${shot}. ${d.held ? 'Your crew threw the rest out.' : 'Your crew could not hold them.'}`;
}
order('drill', (w, me) => {
  const s = myStation(w, me); if (siegeOf(w, s.id)) refuse('This is no time to practise. You are under attack.'); let h = w.now() % 2147483647; for (const c of s.id) h = (h * 31 + c.charCodeAt(0)) | 0;
  s.last_drill = rehearse(w, s, new Rng(h).next); return { msg: `Practice raid. ${tell(s.last_drill)} Nothing was harmed.`, open: 'modules' };
});

/** The four corners, as the owner sees them. */
export function cornerPanels(w: World, me: Rec, s: Rec): Panel[] {
  const D = w.D.t.modules.defences, list = corners(w, s), last = s.last_drill, shield = s.modules.some((m: any) => m.at === 'ring0'), mined = (c: number) => s.defences.some((d: any) => d.at === 'sat' + c && d.row === 'mines');
  return [{ k: 'table', title: 'Corners', head: ['Corner', 'Guarded by', ''], rows: list.map(l => [l.name[0].toUpperCase() + l.name.slice(1), { t: [...l.by, mined(l.corner) && 'mines'].filter(Boolean).join(', ') || 'Nothing', sub: l.weak ? 'Raiders would come in here' : '' }, [
    ...['sat_turret', 'mines'].map(id => act(D.find((r: any) => r.id === id).name, 'module', { kind: 'defences', id, at: 'sat' + l.corner }, { off: [...s.defences, ...s.queue].some((x: any) => x.at === 'sat' + l.corner) ? 'Something is already there' : undefined })),
    act('Point the shield here', 'aim_shield', { corner: l.corner }, { off: !shield ? 'No shield yet' : s.shield_aim === l.corner ? 'It points here' : undefined })]]), note: last ? `Last practice raid: ${tell(last)}` : 'Attackers pick one corner. Guns count for most at their own corner.', actions: [act('Practice raid', 'drill', {}, { kind: 'primary', off: siegeOf(w, s.id) ? 'You are under attack' : undefined })] } as Panel];
}
/** What a captain who has scanned the system knows about the corners. */
export const scouted = (w: World, p: Rec): string => corners(w, p).map(c => `${c.name[0].toUpperCase() + c.name.slice(1)}: ${c.by.join(' and ') || 'nothing'}${c.weak ? ', looks weak' : ''}`).join('. ');
export const cornerChoice = (w: World, p: Rec, seen: boolean) => (p.modules ? [{ id: 'corner', label: 'Come in at', type: 'select', value: '', options: [['', 'Whichever corner looks weakest'], ...corners(w, p).map(c => [String(c.corner), `${c.name[0].toUpperCase() + c.name.slice(1)}${seen && c.weak ? ', looks weak' : ''}`])] }] : []);
