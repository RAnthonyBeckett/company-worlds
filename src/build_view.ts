// The build screens: a picture of the thing, the places on it, what stands there and what would fit.
// It decides nothing. Prices, hours and refusals come from the same functions the orders use.
import { type World, type Rec, span } from './world.ts';
import { open, cr, N, type Ctx, type Panel, type Act } from './screens.ts';
import { orders, level } from './people.ts';
import { canAdd, stationPower, slotsFor } from './station.ts';
import { tell } from './drill.ts';
import { placesFor, fits, groupOf } from './places.ts';
import { canBuild, built, work, power } from './planet.ts';
import { moduleWork } from './pace.ts';
import { gearFor, placeOf, shipStats, mustBeFree } from './ship.ts';
import { isPort } from './market.ts';
import { SPOT, SHAPES, PLAIN, siteSpot, image } from './build_spots.ts';

type Opt = { id: string; name: string; text: string; cost: string; time: string; note?: string; why_not?: string; image?: any; order: string; args: any };
type Item = { name: string; text: string; image?: any; count?: number; ready_at?: number; started_at?: number; waits?: string; buttons: Act[]; notes?: string[] };
type Spot = { id: string; x: number; y: number; group: string; name: string; item?: Item; options: Opt[]; to?: [number, number] };

const goodsText = (w: World, b: Record<string, number>) => Object.entries(b).filter(([, n]) => n > 0).map(([g, n]) => `${N(n)} ${w.D.good(g).name.toLowerCase()}`).join(', ');
const shortOf = (w: World, b: Record<string, number>, stock: Record<string, number>) => { const s = Object.entries(b).filter(([g, n]) => (stock[g] ?? 0) < n); return s.length ? `Waits until there is ${s.map(([g, n]) => `${N(Math.ceil(n - (stock[g] ?? 0)))} more ${w.D.good(g).name.toLowerCase()}`).join(' and ')}` : undefined; };
const powerText = (n: number) => (n > 0 ? `Makes ${n} power` : n < 0 ? `Uses ${-n} power` : 'Uses no power');
const job = (w: World, q: any): Partial<Item> => { const j = q.job && w.get('job', q.job); return j ? { ready_at: j.ends_at, started_at: j.started_at } : { waits: q.waits ?? 'In line' }; };

// ---- a station
const CORNER = ['Top left', 'Top right', 'Bottom left', 'Bottom right'];
const placeName = (id: string) => { const i = Number(id.replace(/\D/g, '')); return id.startsWith('gun') ? `${CORNER[i]} corner` : id.startsWith('sat') ? `Outside, ${CORNER[i].toLowerCase()}` : id === 'ring0' ? 'Shield mount' : id.startsWith('away') ? 'Elsewhere in the system' : `Bay ${i + 1}`; };
export function stationBuild({ w, me }: Ctx, s: Rec): Panel {
  const M = w.D.t.modules, lv = level(w, me), slots = slotsFor(w, lv), waiting = s.queue.filter((q: any) => q.kind === 'modules').length, free = slots - s.modules.length - waiting, pw = stationPower(w, s), known = placesFor(w, s), rowOf = (kind: string, id: string) => (kind === 'modules' ? w.D.row('modules', id) : M[kind].find((r: any) => r.id === id));
  const all = [...s.modules.map((m: any) => ({ kind: 'modules', m })), ...s.defences.map((m: any) => ({ kind: 'defences', m })), ...s.satellites.map((m: any) => ({ kind: 'satellites', m })), ...s.queue.map((q: any, i: number) => ({ kind: q.kind, m: q, i }))] as { kind: string; m: any; i?: number }[], held = new Map<string, any>(), away: any[] = [];
  for (const x of all) if (x.kind === 'satellites') away.push(x); else if (x.kind === 'defences' && !groupOf(x.m.row)) continue; else held.set(x.m.at, x);
  const itemOf = (x: any, at: string): Item => {
    const r = rowOf(x.kind, x.m.row), pic = image('station', r.id, at);
    if (x.i !== undefined) return { name: r.name, text: r.text, image: pic, ...job(w, x.m), buttons: [{ label: 'Stop work', do: 'module_cancel', args: { i: x.i }, confirm: x.m.job ? `Stop building the ${r.name.toLowerCase()}? You get back ${goodsText(w, Object.fromEntries(Object.entries(x.m.paid ?? {}).map(([g, n]) => [g, Math.floor((n as number) / 2)])))}.` : `Take the ${r.name.toLowerCase()} off the list? Nothing has been spent on it yet.` }] };
    const back = goodsText(w, Object.fromEntries(Object.entries(w.D.bill(r.materials)).map(([g, n]) => [g, Math.floor((n as number) * 0.4)]))), aim: Act[] = at === 'ring0' && orders.has('aim_shield') ? CORNER.map((n, c) => ({ label: n, do: 'aim_shield', args: { corner: c }, kind: s.shield_aim === c ? 'aimed' : 'aim' })) : [];
    return { name: r.name, text: r.text, image: pic, notes: [powerText(r.power ?? 0)], buttons: [...aim, { label: 'Take it apart', do: 'module_scrap', args: { id: x.m.id }, kind: 'danger', confirm: `Take the ${r.name.toLowerCase()} apart? You get back ${back}.` }] };
  };
  const optionsFor = (kinds: string[], fit: (r: Rec) => boolean, at: string): Opt[] => kinds.flatMap(kind => (kind === 'modules' ? w.D.rows('modules') : M[kind]).filter((r: Rec) => open(w, me, r) && fit(r)).map((r: Rec): Opt => {
    const J = moduleWork(w, s, r), bill = J.bill, no = canAdd(w, me, s, kind as any, r) ?? (s.queue.length >= 8 ? 'The work list is full' : null), over = (r.power ?? 0) < 0 && pw.make - pw.use + r.power < 0 ? 'More power than the station makes: everything will slow down' : undefined;
    return { id: r.id, name: r.name, text: r.text, cost: goodsText(w, bill), time: span(J.ms), note: [r.power !== undefined ? powerText(r.power) : '', shortOf(w, bill, s.stock) ?? '', over ?? ''].filter(Boolean).join('. '), why_not: no ?? undefined, image: image('station', r.id, at), order: 'module', args: kind === 'satellites' ? { kind, id: r.id } : { kind, id: r.id, at } };
  })).sort((a, b) => Number(!!a.why_not) - Number(!!b.why_not));
  const places: Spot[] = []; let empty = 0, last = 3, far = false;
  for (const p of known) {
    const x = held.get(p.id), [px, py] = SPOT[p.id] ?? [p.x, p.y]; if (p.group === 'bay') { if (!x && empty >= Math.max(free, places.some(q => q.group === 'bay') ? 0 : 1)) continue; if (!x) empty++; last = Math.max(last, Number(p.id.slice(3))); }
    places.push({ id: p.id, group: p.group, name: placeName(p.id), x: px, y: py, item: x ? itemOf(x, p.id) : undefined, options: x ? [] : optionsFor(['modules', 'defences'], r => fits(r as any, p.group), p.id) });
  }
  const room = Math.max(1, w.where('planet', p => p.point === s.point).length + w.get('point', s.point)!.bodies.length), firstSat = Math.min(...M.satellites.map((r: any) => r.level));
  if (away.length || lv >= firstSat) for (let i = 0; i < Math.min(4, Math.max(away.length, Math.min(away.length + 1, room))); i++) { const x = away[i], id = 'away' + i, [px, py] = SPOT[id]; far = true; places.push({ id, group: 'away', name: placeName(id), x: px, y: py, item: x ? itemOf(x, id) : undefined, options: x ? [] : optionsFor(['satellites'], () => true, id) }); }
  const on = (at: string, row: string) => [...s.modules, ...s.defences].some((m: any) => m.at === at && m.row === row), shield = on('ring0', 'shield');
  const cover = CORNER.map((_, c) => ({ corner: c, by: on('gun' + c, 'turret') ? 'turret' : on('sat' + c, 'sat_turret') ? 'satellite' : on('sat' + c, 'mines') ? 'mines' : on('gun' + c, 'scanner') ? 'scanner' : 'none' }));
  const layers = ['core', ...(last > 3 ? ['frame1'] : []), ...(last > 11 ? ['frame2'] : []), ...(last > 19 ? ['frame3'] : [])].map(f => `/art/build/${f}.webp`), drill = s.last_drill, raid = s.raids?.[0], seen = (d: any, label: string, words?: string) => ({ label, log: d.log, fight: { at: d.at, corner: d.corner, wave: d.wave, killed: d.killed, got_in: d.got_in, held: d.held, words } });
  return {
    k: 'build', scene: 'station', image: layers[0], layers, zoom: last > 11 || far ? 0.93 : last > 3 ? 1.15 : 1.42, centre: last > 11 || far ? [0.5, 0.485] : last > 3 ? [0.5, 0.42] : [0.5, 0.495], places, cover, shield: shield ? { corner: s.shield_aim ?? 0 } : undefined,
    stats: [['Places used', `${s.modules.length + waiting} of ${slots}`], ['Spare power', String(pw.make - pw.use)], ['Corners guarded', `${cover.filter(c => ['turret', 'satellite'].includes(c.by)).length} of 4`]],
    hint: free > 0 ? 'Every glowing ring is an empty place. Pick one to see what fits there.' : `Every slot is used. ${lv < 10 ? `Level ${lv + 1} gives you ${slotsFor(w, lv + 1)}.` : 'Take something apart to make room.'}`,
    replays: [...(drill ? [{ ...seen(drill, 'Watch it again', tell(drill)), practice: true }] : []), ...(raid ? [seen(raid, `Watch the raid by ${raid.by?.[0] ?? 'strangers'}`)] : [])], raider: '/art/ships/ship_raider.png', fighter: '/art/ships/ship_scout_core.png',
    buttons: [...(orders.has('drill') ? [{ label: 'Practice raid', do: 'drill', args: {}, kind: 'primary' }] : []), { label: 'Show as a list', open: 'modules', q: { list: 1 } }],
  };
}

// ---- a planet: each kind of building has one site, and the next empty site of each sort of ground is shown
const GROUND: Record<string, [string, string]> = { mines: ['mines', 'Mining ground'], factories: ['factories', 'Factory ground'], civic: ['civic', 'Town'], defence: ['defence', 'Defence ground'] };
export function planetBuild({ w, me, art }: Ctx, p: Rec): Panel {
  const rows = w.D.rows('buildings'), pw = power(w, p), use = w.D.row('planet_types', p.type).power_use ?? 1, places: Spot[] = [], pic = art.picture({ planet_type: p.type }), full = p.queue.length >= w.D.rules.planet.queue_max ? 'The building queue is full' : null;
  const opt = (b: Rec): Opt => { const J = work(w, p, b), no = canBuild(w, p, b, me) ?? full, over = b.power < 0 && pw.make - pw.use + b.power * use < 0 ? 'More power than the planet makes: everything will slow down' : ''; return { id: b.id, name: b.name, text: b.text, cost: goodsText(w, J.bill), time: span(J.ms), note: [powerText(b.power), shortOf(w, J.bill, p.stock) ?? '', over].filter(Boolean).join('. '), why_not: no ?? undefined, image: image('planet', b.id), order: 'build', args: { id: b.id } }; };
  for (const [col, [group, name]] of Object.entries(GROUND)) {
    const kinds = rows.filter(b => b.column === col), here = [...new Set([...Object.keys(p.buildings ?? {}).filter(id => p.buildings[id] > 0), ...p.queue.map((q: any) => q.row)])].filter(id => kinds.some(b => b.id === id)), rest = kinds.filter(b => !here.includes(b.id));
    here.forEach((id, i) => {
      const b = w.D.row('buildings', id), n = built(p, id), line = p.queue.map((q: any, k: number) => ({ q, k })).filter((x: any) => x.q.row === id), now = line.find((x: any) => x.q.job) ?? line[0], o = opt(b), [x, y, to] = siteSpot(col, i, kinds.length);
      const stop = now && { label: line.length > 1 || n ? 'Stop work on the next one' : 'Stop work', do: 'unbuild', args: { i: now.k }, confirm: now.q.job ? `Stop building the ${b.name.toLowerCase()}? You get back ${goodsText(w, Object.fromEntries(Object.entries(now.q.paid ?? {}).map(([g, m]) => [g, Math.floor((m as number) * 0.5)])))}.` : `Take the ${b.name.toLowerCase()} out of the queue? Nothing has been spent on it yet.` };
      places.push({ id: `${col}${i}`, group, name, x, y, to, options: [], item: { name: b.name, text: b.text, count: n, image: image('planet', id), ...(now ? job(w, now.q) : {}), notes: [n ? `${n} built${line.length ? `, ${line.length} more on the way` : ''}` : '', powerText(b.power), `Another one takes ${o.time} and ${o.cost}`, o.note?.split('. ').slice(1).join('. ') ?? ''].filter(Boolean), buttons: [{ label: 'Build another', do: 'build', args: { id }, off: o.why_not, kind: 'primary' }, ...(now && now.k > 0 && !now.q.job ? [{ label: 'Move to front', do: 'build_first', args: { i: now.k } }] : []), ...(stop ? [stop] : [])] } });
    });
    if (rest.length) { const i = here.length, [x, y, to] = siteSpot(col, i, kinds.length); places.push({ id: `${col}${i}`, group, name, x, y, to, options: rest.map(opt).sort((a, b) => Number(!!a.why_not) - Number(!!b.why_not)) }); }
  }
  return { k: 'build', scene: 'planet', image: pic?.url ?? null, layers: [pic?.url].filter(Boolean), box: [0.5, 0.5, 0.52], zoom: 1, places, stats: [['Tier', String(p.tier)], ['Spare power', String(pw.make - pw.use)], ['Being built', String(p.queue.length)]], hint: 'Every glowing ring is open ground. Pick one to see what can be built there.', buttons: [{ label: 'Show as a list', open: 'industry', q: { list: 1 } }] };
}

// ---- a ship: one mount for each kind of gear, and more of a kind once the captain may mix
const KINDS: [string, string][] = [['weapon', 'Weapon mount'], ['shield', 'Shield mount'], ['scanner', 'Scanner mount'], ['engine', 'Engine mount'], ['hold', 'Hold'], ['bay', 'Ship bay']];
export function shipBuild({ w, me, art }: Ctx, s: Rec, screen: string, does: (e: any) => string): Panel {
  const st = shipStats(w, s), lv = level(w, me), mix = w.D.t.levels.mix_gear_level, mine = w.where('gear_item', g => g.owner === me.id), on = mine.filter(g => g.ship === s.id), kept = mine.filter(g => g.ship !== s.id), free = st.slots - on.length, port = s.docked ? placeOf(w, s) : null, yard = port && (isPort(port) || port.modules?.some((m: any) => m.row === 'shipyard')) ? port : null;
  let busy: string | undefined; try { mustBeFree(w, s); } catch (e: any) { if (e.constructor.name !== 'Refuse') throw e; busy = e.message.replace(/\.$/, ''); }
  const sale = yard ? gearFor(w, yard) : w.D.rows('gear').filter(g => !g.commission || me.commission).map(g => ({ g, price: g.price })), full = free <= 0 ? 'No room for that. Remove something first' : undefined, places: Spot[] = [], pic = art.picture({ ship_class: s.hull, layer: 'core' }), total = KINDS.map(([k]) => { const n = on.filter(i => w.D.row('gear', i.row).slot === k).length; return n + (!n || (free > 0 && lv >= mix) ? 1 : 0); });
  KINDS.forEach(([kind, name], j) => {
    const here = on.filter(i => w.D.row('gear', i.row).slot === kind);
    for (let i = 0; i < total[j]; i++) {
      const it = here[i], [x, y, to] = siteSpot(kind, i, total[j]), base = { id: kind + i, group: kind, name: i ? `${name} ${i + 1}` : name, x, y, to }; if (it) { const g = w.D.row('gear', it.row); places.push({ ...base, options: [], item: { name: g.name, text: does(g.effects), image: image('ship', g.id), notes: ['Taking it off is free. It goes into storage and stays yours'], buttons: [{ label: 'Take it off', do: 'unfit', args: { id: it.id }, off: busy }] } }); continue; }
      const stored = kept.map(k => ({ k, g: w.D.row('gear', k.row) })).filter(x => x.g.slot === kind).map(({ k, g }): Opt => ({ id: k.id, name: g.name, text: does(g.effects), cost: 'In storage', time: 'At once', image: image('ship', g.id), why_not: full ?? busy, order: 'fit', args: { id: k.id } }));
      const shop = sale.filter(x => x.g.slot === kind).map(({ g, price }): Opt => ({ id: g.id, name: g.name, text: does(g.effects), cost: cr(price), time: 'At once', image: image('ship', g.id), why_not: g.level > lv ? `Opens at level ${g.level}` : g.commission && !me.commission ? 'Commissioned captains' : full ?? (!yard ? (port ? `${port.name} has no shipyard` : 'Dock at a port or a player shipyard first') : me.credits < price ? 'Not enough credits' : undefined), order: 'buy_gear', args: { gear: g.id } }));
      places.push({ ...base, options: [...stored, ...shop].sort((a, b) => Number(!!a.why_not) - Number(!!b.why_not)) });
    }
  });
  return { k: 'build', scene: 'ship', image: pic?.url ?? null, layers: [pic?.url].filter(Boolean), box: [0.5, 0.5, 0.62], zoom: 1, places, stats: [['Gear slots', `${on.length} of ${st.slots}`], ['Weapons', String(st.attack)], ['Shields', String(Math.round(st.shield))], ['Hold', String(st.hold)], ['Credits', cr(me.credits)]], hint: free > 0 ? `Every glowing ring is an empty mount. ${lv < mix ? `Below level ${mix} a ship takes one item of each kind.` : 'You can mix freely.'}` : 'Every slot is used. Take something off to make room.', buttons: [...(yard && screen !== 'yard' ? [{ label: 'Shipyard', open: 'yard' }] : []), { label: 'Show as a list', open: screen, q: { list: 1 } }] };
}

