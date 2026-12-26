// Generates a universe once, then checks it against the map rules in the spec before accepting it.
import { World, SAVE_REV, Rng, DAY, HOUR, MIN, newCode, on, type Rec } from './world.ts';
import { distances, links, openLinks, path } from './map.ts';
import { priceTargets } from './market.ts';

export type Setup = { name: string; size: 'small' | 'medium' | 'large'; expected_players?: number; seed?: number };

export function createUniverse(w: World, s: Setup): Rec {
  if (w.exists) throw new Error('This save file already holds a universe.');
  const M = w.D.rules.map, size = M.sizes[s.size]; if (!size) throw new Error(`Unknown size "${s.size}". Use small, medium or large.`);
  const players = Math.min(s.expected_players ?? size.players, size.players);
  let seed = s.seed || Math.floor(Math.random() * 2 ** 31), last: string[] = [];
  for (let attempt = 0; attempt < 40; attempt++, seed++) {
    try {
      return w.tx(() => {
        w.graph = null;
        const code = newCode();
        w.U = w.add('universe', { id: code + '-u', code, name: s.name, size: s.size, points: size.points, players, seed, rng: seed | 0, created_at: w.clock(), paused_total: 0, paused_at: null, next_id: 0, numbers: {}, rev: SAVE_REV });
        build(w, size.points, players);
        last = checkMap(w); if (last.length) throw new Error('retry');
        return w.U;
      });
    } catch (e: any) { if (e.message !== 'retry') throw e; }
  }
  throw new Error('Could not make a map that passes its checks: ' + last.join('; '));
}

function build(w: World, n: number, players: number) {
  const D = w.D, M = D.rules.map, B = D.t.bodies, hiddenN = Math.ceil(n * M.hidden_share);
  // points: Earth in the middle, each new one as far as possible from the others
  const pos: [number, number][] = [[0, 0]], R = Math.sqrt(n) * 10;
  while (pos.length < n) {
    let best: [number, number] = [0, 0], bd = -1;
    for (let i = 0; i < 10; i++) {
      const r = R * Math.sqrt(w.rand()), a = w.rand() * Math.PI * 2, c: [number, number] = [r * Math.cos(a), r * Math.sin(a)];
      const d = Math.min(...pos.map(q => (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2)); if (d > bd) { bd = d; best = c; }
    }
    pos.push(best);
  }
  for (let i = 0; i < hiddenN; i++) { const a = (i / hiddenN) * Math.PI * 2 + w.rand() * 0.2, r = R * (1.12 + w.rand() * 0.25); pos.push([r * Math.cos(a), r * Math.sin(a)]); }

  const d2 = (a: number, b: number) => (pos[a][0] - pos[b][0]) ** 2 + (pos[a][1] - pos[b][1]) ** 2;
  const deg = pos.map(() => 0), edges = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const join = (a: number, b: number) => { const k = key(a, b); if (a === b || edges.has(k)) return false; edges.add(k); deg[a]++; deg[b]++; return true; };
  const tree = (ids: number[]) => {
    const inn = new Set([ids[0]]), best = new Map(ids.slice(1).map(i => [i, ids[0]]));
    while (best.size) { let u = -1, bd = Infinity; for (const [i, j] of best) if (d2(i, j) < bd) { bd = d2(i, j); u = i; } join(u, best.get(u)!); best.delete(u); inn.add(u); for (const [i, j] of best) if (d2(i, u) < d2(i, j)) best.set(i, u); }
  };
  const open = Array.from({ length: n }, (_, i) => i);
  tree(open);
  const near = (i: number) => open.filter(j => j !== i).sort((a, b) => d2(i, a) - d2(i, b)).slice(0, 7);
  const extra = Math.round(n * M.extra_lane_share);
  for (let made = 0, tries = 0; made < extra && tries < n * 20; tries++) { const i = w.int(0, n - 1), j = near(i)[w.int(0, 4)]; if (deg[i] < M.max_links && deg[j] < M.max_links && join(i, j)) made++; }
  for (const i of near(0).slice(0, 4)) if (deg[0] < 4) join(0, i);
  // hidden space: a chain of its own, tied to the edge of known space
  const hid = Array.from({ length: hiddenN }, (_, i) => n + i); tree(hid);
  for (const h of hid) if (w.chance(0.3) || h === n) join(h, open.reduce((b, j) => (d2(h, j) < d2(h, b) ? j : b), 1));

  // names and kinds
  const used = new Set<string>(['Earth']);
  const name = () => { for (;;) { const x = w.pick(B.names_a as string[]) + w.pick(B.names_b as string[]); if (!used.has(x)) { used.add(x); return x; } if (used.size > 700) return x + ' ' + w.int(2, 99); } };
  const deepWanted = Math.round(n * M.deep_space_share), deep = new Set<number>();
  const hubs = open.filter(i => i && deg[i] >= M.hub_links), rest = open.filter(i => i && deg[i] < M.hub_links);
  const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = w.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const hubShare = Math.max(Math.ceil(players / 4), Math.round(deepWanted * 0.55));
  for (const i of shuffle(hubs).slice(0, Math.min(hubShare, Math.floor(hubs.length * 0.6)))) deep.add(i);
  for (const i of shuffle(rest)) { if (deep.size >= deepWanted) break; deep.add(i); }

  const pts: Rec[] = [];
  let mark = 1;
  for (let i = 0; i < pos.length; i++) {
    const isDeep = deep.has(i), hidden = i >= n;
    const star = i === 0 ? D.t.bodies.stars.find((x: any) => x.id === 'G') : isDeep ? null : w.weighted(B.stars as any[]);
    const p: any = { n: i + 1, name: i === 0 ? 'Earth' : isDeep ? `${w.pick(B.deep_names as string[])} ${++mark}` : hidden ? 'Unknown' : name(), kind: isDeep ? 'deep' : 'system', x: Math.round(pos[i][0] * 10) / 10, y: Math.round(pos[i][1] * 10) / 10, star: star?.id ?? null, bodies: [] };
    if (hidden) p.hidden = true;
    pts.push(w.add('point', p));
  }
  for (const e of edges) { const [a, b] = e.split(',').map(Number); w.add('lane', { a: pts[a].id, b: pts[b].id }); }
  w.U.earth = pts[0].id; w.graph = null;

  // worlds, giants, moons and belts
  const starters = D.rows('planet_types').filter(t => t.starter);
  for (const p of pts) {
    if (p.kind === 'deep') { if (w.chance(M.asteroid_share / 2)) p.bodies.push(belt(w, p, 1)); continue; }
    if (p.hidden) continue;
    const star = B.stars.find((x: any) => x.id === p.star), count = w.int(star.planets[0], star.planets[1]);
    if (p.id === w.U.earth) continue;
    for (let k = 1; k <= count; k++) {
      if (w.chance(0.3)) { const g = w.weighted(B.giants as any[]); p.bodies.push({ id: `${p.id}/b${p.bodies.length}`, kind: 'giant', cls: g.id, name: `${p.name} ${k}`, rich: 1 + w.int(0, 5) / 10, of: null }); continue; }
      const t = w.pick(starters), pl = freshPlanet(w, p, t.id, `${p.name} ${k}`);
      for (let m = w.int(0, 2); m > 0; m--) p.bodies.push({ id: `${p.id}/b${p.bodies.length}`, kind: 'moon', cls: 'moon', name: `Moon ${m} of ${pl.name}`, rich: 1, of: pl.id });
    }
    if (w.chance(M.asteroid_share)) p.bodies.push(belt(w, p, p.bodies.length + 1));
  }

  // Republic ports: Earth first, then spread so nobody is far from one
  const portN = Math.max(3, Math.round(n * M.republic_port_share)), ports = [pts[0]];
  const sys = pts.filter(p => p.kind === 'system' && !p.hidden && p.id !== w.U.earth);
  while (ports.length < portN) {
    const dist = ports.map(q => distances(w, q.id)); let best: Rec | null = null, bd = -1;
    for (const p of sys) { if (ports.includes(p)) continue; const d = Math.min(...dist.map(m => m.get(p.id)!)) + w.rand() * 0.9; if (d > bd) { bd = d; best = p; } }
    ports.push(best!);
  }
  ports.forEach((p, i) => npcStation(w, p, 'republic', i === 0 ? 'Earth Exchange' : `${p.name} ${w.pick(B.republic_ports as string[]).replace('Republic ', '')}`, B.port_kinds[i % B.port_kinds.length], i === 0));
  // independent stations, each somewhere of its own
  const indN = Math.max(2, Math.round(n * M.independent_share)), free = shuffle(pts.filter(p => !p.hidden && !ports.includes(p)));
  const kept = free.filter(p => p.kind === 'system').slice(0, Math.ceil(indN / 2)).concat(free.filter(p => p.kind === 'deep' && links(w).get(p.id)!.length < M.hub_links).slice(0, Math.floor(indN / 2)));
  kept.forEach((p, i) => { const s = npcStation(w, p, 'independent', B.independent_ports[i % B.independent_ports.length] + (i >= B.independent_ports.length ? ` ${1 + Math.floor(i / B.independent_ports.length)}` : ''), B.port_kinds[(i + 2) % B.port_kinds.length]); if (i === 0 || w.chance(M.casino_station_share)) s.casino = true; });
  const jp = free.find(p => !kept.includes(p) && p.kind === 'system')!;
  npcStation(w, jp, 'junkyard', 'The Boneyard', { id: 'junk', sells: ['alloy', 'metals'], buys: ['fuel'] }).junkyard = true;

  // NPC worlds: ordinary colonies, and prison worlds that give other people a reason to act
  const cands = shuffle(w.where('planet', p => p.status === 'free' && !ports.some(q => q.id === p.point)));
  cands.slice(0, Math.max(2, Math.round(n * M.npc_planet_share))).forEach((p, i) => { p.status = 'npc'; p.npc_kind = i % 3 === 2 ? 'prison' : 'colony'; p.tier = w.int(1, 4); p.gov = i % 3 === 2 ? 'independent' : 'republic'; p.unrest = i % 3 === 2 ? 70 : 20; p.pop = p.pop * 2; p.stock.food = 200; });

  // numbered trade routes: to, from and past planets
  const routeN = Math.max(6, Math.round(n / 100 * M.routes_per_100)); let num = 1, seen = new Set<string>();
  for (let t = 0; t < 400 && num <= routeN; t++) {
    const a = t < ports.length ? pts[0] : w.pick(ports), b = w.pick(ports); if (a === b) continue;
    const pa = path(w, a.id, b.id)!; const k = [a.id, b.id].sort().join(); if (pa.length < 3 || pa.length > 10 || seen.has(k)) continue;
    seen.add(k); w.add('route', { n: num++, name: `${a.name} to ${b.name}`, points: pa });
  }

  // the other power: its buoys exist in the data and are never sent to a player
  for (const p of pts) if (p.hidden || (!p.hidden && w.chance(0.04) && p.id !== w.U.earth)) w.add('buoy', { point: p.id, owner: 'dark', secret: true });

  for (let i = Math.max(2, Math.round(n / 100 * M.derelicts_per_100)); i > 0; i--) w.add('derelict', { point: w.pick(pts.filter(p => !p.hidden && p.id !== w.U.earth)).id, name: `Drifting ${w.pick(D.rows('ships').slice(0, 6)).name}`, trap: w.chance(0.3) ? w.pick(['pirate', 'republic']) : null, value: w.int(800, 6000), found_by: [] });
  spawnTraffic(w, Math.round(n / 100 * D.rules.npc.ships_per_100));

  w.job('daily', w.now() + DAY); w.job('scan', w.now() + HOUR);
}

function belt(w: World, p: any, k: number) { const a = w.weighted(w.D.t.bodies.asteroids as any[]); return { id: `${p.id}/b${p.bodies.length}`, kind: 'belt', cls: a.id, name: `${a.name} ${k}`, rich: 1 + w.int(0, 8) / 10, of: null }; }

export function freshPlanet(w: World, p: Rec, type: string, name: string): Rec {
  const t = w.D.row('planet_types', type);
  return w.add('planet', { name, point: p.id, type, tier: 1, status: 'free', owner: null, company: null, origin: null, gov: 'independent', pop: t.pop, stock: { food: 300, medicine: 30 } });
}

function npcStation(w: World, p: Rec, kind: string, name: string, pk: any, all = false): Rec {
  const M = w.D.rules.market, cap = kind === 'republic' ? M.port_capacity : M.independent_capacity;
  const sells = all ? w.D.goods().filter(g => ['metals', 'silicates', 'food', 'fuel', 'medicine'].includes(g)) : [...pk.sells], buys = all ? w.D.goods().filter(g => !sells.includes(g)) : [...pk.buys];
  if (!sells.includes('fuel') && !buys.includes('fuel')) sells.push('fuel');
  const s = w.add('station', { name, point: p.id, kind, npc: true, owner: null, company: null, level: kind === 'republic' ? 6 : 4, sells, buys, cap, stock: {}, stock_at: w.now() });
  for (const g of [...sells, ...buys]) s.stock[g] = Math.round(priceTargets(w, s, g) * (0.85 + w.rand() * 0.3));
  return s;
}

export function spawnTraffic(w: World, count: number) {
  const F = w.D.t.factions, pts = w.where('point', p => !p.hidden);
  const mix = w.D.rules.npc.mix, kinds = (F.npc_ships as any[]).filter(k => mix[k.id] > 0); if (!kinds.length) return;
  for (let i = 0; i < count; i++) {
    // Whichever kind is furthest below its share comes next, so even a small universe has traders, patrols and somebody to hunt.
    const have = (id: string) => w.where('ship', s => s.npc === id && !s.temp && !s.guest && !s.manual).length, k = [...kinds].sort((a, b) => (have(a.id) + 0.5) / mix[a.id] - (have(b.id) + 0.5) / mix[b.id])[0], hull = w.D.row('ships', w.pick(k.hulls as string[])), corp = k.side === 'corp' ? w.pick(F.megacorps as any[]) : null;
    const s = w.add('ship', { npc: k.id, name: `${w.pick(F.ship_names as string[])}`, hull: hull.id, owner: null, corp: corp?.id ?? null, side: k.side, align: k.align, point: w.pick(pts).id, hp: hull.hull, shield: hull.shield, cargo: {}, bounty: k.bounty ?? 0 });
    if (k.cargo) { const g = corp ? corp.deals_in : w.pick(w.D.goods()); s.cargo[g] = Math.round(hull.hold * (0.3 + w.rand() * 0.6)); }
    w.job('npc_move', w.now() + w.int(1, 20) * MIN, { ship: s.id });
  }
}

on('respawn', w => { if (traffic(w).length < wanted(w)) spawnTraffic(w, 1); });

/** The ships the host runs that come and go by themselves. */
export const traffic = (w: World) => w.where('ship', s => s.npc && !s.manual && !s.temp && !s.guest && w.D.rules.npc.mix[s.npc] !== undefined);
const wanted = (w: World) => Math.round(w.where('point', p => !p.hidden).length / 100 * Math.max(0, w.D.rules.npc.ships_per_100));
const recipe = (w: World) => JSON.stringify([w.D.rules.npc.ships_per_100, w.D.rules.npc.mix]);
/** Brings the number and the kinds of computer ships to what the host asked for. Does nothing when the numbers have not changed. */
export function balanceTraffic(w: World): void {
  if (w.U.traffic === recipe(w)) return; const mix = w.D.rules.npc.mix, sum = Object.values(mix as Record<string, number>).reduce((a, n) => a + Math.max(0, n), 0), all = wanted(w);
  for (const k of Object.keys(mix)) { const most = sum ? Math.round(all * Math.max(0, mix[k]) / sum) : 0; for (const s of traffic(w).filter(s => s.npc === k && !s.battle).slice(most)) { for (const j of w.where('job', j => j.kind === 'npc_move' && j.ship === s.id)) w.drop('job', j.id); w.drop('ship', s.id); } }
  spawnTraffic(w, Math.max(0, all - traffic(w).length)); w.U.traffic = recipe(w);
}

/** The spec's map checks. Returns what is wrong, in plain words. */
export function checkMap(w: World): string[] {
  const M = w.D.rules.map, out: string[] = [], pts = w.where('point', p => !p.hidden);
  if (pts.length !== w.U.points) out.push(`expected ${w.U.points} points, found ${pts.length}`);
  const fromEarth = distances(w, w.U.earth);
  const lost = pts.filter(p => !fromEarth.has(p.id)); if (lost.length) out.push(`${lost.length} points cannot be reached from Earth`);
  const hubs = pts.filter(p => openLinks(w, p.id).length >= M.hub_links); if (hubs.length < pts.length * M.hub_share_min) out.push(`only ${hubs.length} hubs`);
  if (!hubs.some(p => p.kind === 'deep')) out.push('no deep-space hub');
  const ports = w.where('station', s => s.kind === 'republic').map(s => distances(w, s.point));
  const near = w.where('planet', p => p.status === 'free').filter(p => Math.min(...ports.map(d => d.get(p.point) ?? 99)) <= M.starter_max_jumps_to_port);
  const need = Math.ceil(w.U.players * M.starter_extra); if (near.length < need) out.push(`only ${near.length} starter planets, need ${need}`);
  if (near.length !== w.where('planet', p => p.status === 'free').length) out.push('a starter planet is too far from a Republic port');
  return out;
}
