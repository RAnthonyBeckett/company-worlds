// Where things stand in the build pictures, and which picture stands for what. Numbers only; ship_stills/build_parts.py made the pictures and measured the places.
/** Across and down the station picture, from 0 to 1. The frames that hold the later bays are drawn as the station needs them. */
export const SPOT: Record<string, [number, number]> = { gun0: [0.3484, 0.2861], gun1: [0.6516, 0.2861], gun2: [0.3566, 0.7067], gun3: [0.6434, 0.7067], sat0: [0.2269, 0.368], sat1: [0.7731, 0.368], sat2: [0.2363, 0.632], sat3: [0.7637, 0.632], ring0: [0.5, 0.5242], bay0: [0.283, 0.5], bay1: [0.717, 0.5], bay2: [0.5, 0.2497], bay3: [0.5, 0.7347], bay4: [0.4436, 0.0711], bay5: [0.5564, 0.0711], bay6: [0.3346, 0.0711], bay7: [0.6654, 0.0711], bay8: [0.2256, 0.0711], bay9: [0.7744, 0.0711], bay10: [0.1166, 0.0711], bay11: [0.8834, 0.0711], bay12: [0.4494, 0.8851], bay13: [0.5506, 0.8851], bay14: [0.3515, 0.8851], bay15: [0.6485, 0.8851], bay16: [0.2536, 0.8851], bay17: [0.7464, 0.8851], bay18: [0.1557, 0.8851], bay19: [0.8443, 0.8851], bay20: [0.1052, 0.5], bay21: [0.8948, 0.5], bay22: [0.0985, 0.3717], bay23: [0.9015, 0.3717], bay24: [0.1117, 0.6241], bay25: [0.8883, 0.6241], bay26: [0.0915, 0.2389], bay27: [0.9085, 0.2389], bay28: [0.118, 0.7442], bay29: [0.882, 0.7442], away0: [0.028, 0.14], away1: [0.972, 0.14], away2: [0.05, 0.85], away3: [0.95, 0.85] };

type Shape = { file: string; w?: number; full?: boolean; sided?: boolean; by_place?: boolean; tint?: string };
const same = (kind: string, ids: string[]) => Object.fromEntries(ids.map(id => [id, { file: kind + id }])) as Record<string, Shape>;
export const SHAPES: Record<string, Record<string, Shape>> = {
  station: { ...same('m_', ['dock', 'market', 'power', 'storage', 'repair', 'housing', 'hangar', 'factory', 'ring_mine', 'spacedock', 'casino_link', 'shipyard', 'meeting', 'sphere_assembly']), sat_station: { file: 's_sat_station', w: 0.75 }, sat_factory: { file: 's_sat_factory', w: 0.75 }, sat_dock: { file: 's_sat_dock', w: 0.75 },
    turret: { file: 'turret', by_place: true }, scanner: { file: 'scanner', by_place: true }, shield: { file: 'ring0_shield', full: true }, sat_turret: { file: 'd_lane_turret', sided: true }, lane_turret: { file: 'd_lane_turret', sided: true }, mines: { file: 'd_minefield' }, minefield: { file: 'd_minefield' }, patrol: { file: 'd_patrol', sided: true } },
  planet: same('b_', ['mine', 'farm', 'deep_mine', 'moon_mine', 'outpost', 'factory', 'pharmacy', 'powerplant', 'geothermal', 'housing', 'clinic', 'precinct', 'park', 'militia', 'shield', 'satellite', 'home_fleet']),
  ship: { pulse: { file: 'g_weapon' }, rail: { file: 'g_weapon' }, ion: { file: 'g_lance' }, siege_gun: { file: 'g_lance' }, sentinel: { file: 'g_lance' }, screen: { file: 'g_shield' }, bulwark: { file: 'g_shield' }, aegis: { file: 'g_shield' }, paragon: { file: 'g_shield' }, scanner1: { file: 'g_scanner' }, scanner2: { file: 'g_scanner' }, scanner3: { file: 'g_scanner' }, coil: { file: 'g_engine' }, manifold: { file: 'g_engine' }, racks: { file: 'g_hold' }, vault: { file: 'g_vault' }, drill: { file: 'g_drill' }, drill2: { file: 'g_drill' }, fighters: { file: 'g_fighters' }, barracks: { file: 'g_troops' } },
};
/** What a row added later shows until it has a picture of its own. */
export const PLAIN: Record<string, Shape> = { station: { file: 'm_storage' }, planet: { file: 'b_factory' }, ship: { file: 'g_vault' } };

/** Sites stand in a ring round a world or a ship. The third number pair is where the line from the site touches the picture. */
const ARC: Record<string, number> = { defence: -90.5, civic: -6.5, factories: 77.5, mines: 172, weapon: 30, shield: -90, scanner: -30, engine: -150, hold: 90, bay: 150 };
export function siteSpot(group: string, i: number, n: number): [number, number, [number, number]] {
  const ship = ['weapon', 'shield', 'scanner', 'engine', 'hold', 'bay'].includes(group), row = ship ? Math.floor(i / 3) : 0, k = ship ? i % 3 : i, many = ship ? Math.min(3, n - row * 3) : n, step = 21.2;
  const side = ship ? k - (many - 1) / 2 : (n % 2 ? [0, -1, 1, -2, 2] : [-0.5, 0.5, -1.5, 1.5])[k] ?? k, t = ((ARC[group] + side * step) * Math.PI) / 180, far = 1 - row * 0.24, at = (rx: number, ry: number): [number, number] => [Math.round((0.5 + Math.cos(t) * rx) * 1e4) / 1e4, Math.round((0.5 + Math.sin(t) * ry) * 1e4) / 1e4];
  return [...at(0.425 * far, 0.405 * far), at(ship ? 0.13 : 0.158, ship ? 0.15 : 0.23)] as [number, number, [number, number]];
}

/** The picture of one piece, and how it is drawn. */
export const image = (kind: string, id: string, at = '') => { const s = SHAPES[kind][id] ?? PLAIN[kind]; return { url: `/art/build/${at && s.by_place ? `${at}_${s.file}` : s.file}.webp`, w: s.w ?? 1, full: !!s.full, thumb: s.full ? `/art/build/${s.file}_small.webp` : undefined, flip: (kind === 'ship' && /^g_(weapon|lance|engine)$/.test(s.file)) || !!s.sided && /^(gun[13]|sat[13]|bay\d*[13579])$/.test(at) && !s.by_place, tint: s.tint }; };
/** The station as it stands, for the small pictures: the hull, the frames it needs, and every piece at its place. */
export function stationPicture(s: any): any[] {
  const last = Math.max(3, ...s.modules.filter((m: any) => /^bay/.test(m.at ?? '')).map((m: any) => Number(m.at.slice(3)))), z = last > 11 ? 100 : last > 3 ? 128 : 150, frame = (f: string) => ({ url: `/art/build/${f}.webp`, name: s.name, width: 16, height: 11, z });
  return [frame('core'), ...(last > 3 ? [frame('frame1')] : []), ...(last > 11 ? [frame('frame2')] : []), ...(last > 19 ? [frame('frame3')] : []), ...[...s.modules, ...s.defences].filter((m: any) => SPOT[m.at]).map((m: any) => { const i = image('station', m.row, m.at); return i.full ? { ...frame(''), url: i.url } : { url: i.url, name: m.row, width: 1, height: 1, z, spot: [...SPOT[m.at], i.w], flip: i.flip }; })];
}
