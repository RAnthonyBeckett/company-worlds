// How long things take and what they cost early on, for ships and stations. The numbers are rows: ships.json (jump), modules.json (hours, materials), rules.json (station.build, xp).
import { HOUR, type World, type Rec } from './world.ts';
import { level } from './people.ts';

/** A small ship charges its drive faster than a big one. jump is the share of the ordinary time. */
export const jumpSeconds = (w: World, s: Rec): number => Math.round(w.D.rules.travel.seconds_per_jump * (w.D.row('ships', s.hull).jump ?? 1));
/** What the next piece of a kind costs on this station, and how long it takes. Both grow with the commander's level past the one that opened it, as far as until_level, and the time also with how many there are, up to a day or the piece's own time. */
export function moduleWork(w: World, s: Rec, r: Rec): { materials: number; bill: Record<string, number>; ms: number } {
  const B = w.D.rules.station.build, me = w.get('player', s.owner), up = Math.max(0, Math.min(me ? level(w, me) : s.level, B.until_level) - r.level), have = [...s.modules, ...s.satellites, ...s.defences].filter((m: any) => m.row === r.id).length, materials = Math.round(r.materials * B.cost_per_level ** up);
  return { materials, bill: w.D.bill(materials), ms: Math.round(Math.min(r.hours * B.time_per_level ** up * (1 + B.time_per_copy * have), Math.max(r.hours, B.most_hours)) * HOUR) };
}
