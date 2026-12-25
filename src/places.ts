// Where things stand on a station: four corners, four places outside them, the shield mount, and bays for the rest.
import { type World, type Rec } from './world.ts';
import { level } from './people.ts';

export type Group = 'gun' | 'sat' | 'ring' | 'bay';
export type Place = { id: string; group: Group; x: number; y: number };
export const CORNERS = ['top left', 'top right', 'bottom left', 'bottom right'];
const FIXED: Place[] = [
  { id: 'gun0', group: 'gun', x: 0.2617, y: 0.1639 }, { id: 'gun1', group: 'gun', x: 0.7383, y: 0.1639 }, { id: 'gun2', group: 'gun', x: 0.2746, y: 0.8249 }, { id: 'gun3', group: 'gun', x: 0.7254, y: 0.8249 },
  { id: 'sat0', group: 'sat', x: 0.0825, y: 0.3008 }, { id: 'sat1', group: 'sat', x: 0.9175, y: 0.3008 }, { id: 'sat2', group: 'sat', x: 0.0963, y: 0.6997 }, { id: 'sat3', group: 'sat', x: 0.9037, y: 0.6997 },
  { id: 'ring0', group: 'ring', x: 0.5, y: 0.538 },
];
/** Bays in the order they are used: the two arms, the ends of the spine, then inward and out again as the station grows. */
const BAYS: [number, number][] = [
  [0.159, 0.5], [0.841, 0.5], [0.5, 0.1151], [0.5, 0.8614], [0.29, 0.5], [0.71, 0.5], [0.5, 0.31], [0.5, 0.72], [0.385, 0.42], [0.615, 0.42], [0.385, 0.6], [0.615, 0.6], [0.38, 0.2], [0.62, 0.2], [0.38, 0.79],
  [0.62, 0.79], [0.27, 0.34], [0.73, 0.34], [0.27, 0.66], [0.73, 0.66], [0.4, 0.05], [0.6, 0.05], [0.4, 0.95], [0.6, 0.95], [0.15, 0.13], [0.85, 0.13], [0.15, 0.87], [0.85, 0.87], [0.04, 0.5], [0.96, 0.5],
];
const GROUP: Record<string, Group> = { turret: 'gun', scanner: 'gun', shield: 'ring', sat_turret: 'sat', mines: 'sat' };
/** Works out on the lanes, and things at other bodies, are not on the station itself. */
const AWAY = new Set(['minefield', 'lane_turret', 'patrol', 'sat_station', 'sat_factory', 'sat_dock']);
type RowLike = { id: string } | string;
export function groupOf(row: RowLike): Group | null { const id = typeof row === 'string' ? row : row.id; return AWAY.has(id) ? null : GROUP[id] ?? 'bay'; }
export const fits = (row: RowLike, group: string): boolean => groupOf(row) === group;
export const cornerOf = (at: unknown): number => { const m = /^(?:gun|sat)([0-3])$/.exec(String(at)); return m ? Number(m[1]) : -1; };
export const isPlace = (at: unknown): boolean => /^(gun[0-3]|sat[0-3]|ring0|bay\d+)$/.test(String(at));

/** Everything standing on the station or waiting to be built there. */
const things = (s: Rec): Rec[] => [...(s.modules ?? []), ...(s.defences ?? []), ...(s.queue ?? [])];
export const taken = (s: Rec): Set<string> => new Set(things(s).map(x => x.at).filter(Boolean));
/** The first free place for a thing, or null when every one is taken. There is always another bay. */
export function freePlace(s: Rec, row: RowLike): string | null {
  const g = groupOf(row), used = taken(s); if (!g) return null; if (g === 'bay') { let i = 0; while (used.has('bay' + i)) i++; return 'bay' + i; }
  return FIXED.find(p => p.group === g && !used.has(p.id))?.id ?? null;
}
/** Gives a place to anything that has none. An old station with more guns or shields than there are mounts keeps the extra ones in bays. */
export function placeAll(s: Rec): Rec {
  for (const x of things(s)) if (!x.at) x.at = groupOf(x.row) ? freePlace(s, x.row) ?? freePlace(s, 'dock') : x.lane ? 'lane' : 'away'; s.shield_aim ??= 0; return s;
}
export function placesFor(w: World, s: Rec): Place[] {
  placeAll(s); const o = w.get('player', s.owner), lv = o ? level(w, o) : s.level ?? 1; let n = w.D.t.levels.rows[lv - 1].slots; for (const at of taken(s)) if (at.startsWith('bay')) n = Math.max(n, Number(at.slice(3)) + 1);
  return [...FIXED, ...Array.from({ length: n }, (_, i): Place => { const [x, y] = BAYS[i] ?? [((i * 7) % 19 + 1) / 20, 0.02 + (i % 2) * 0.96]; return { id: 'bay' + i, group: 'bay', x, y }; })];
}
