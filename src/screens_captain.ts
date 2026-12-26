// Screens for the captain's seat, and the ones every seat shares.
import { stopPage } from './logbook.ts';
import { jumpSeconds } from './pace.ts';
import { ownPicture, allowed } from './pictures.ts';
import { screen, act, go, num, text, until, when, N, gauges, homePanels, jobsOf, shipPicture, cr, HOUR, type Ctx, type Panel, jumps } from './screens.ts';
import { shipOf, level, title, company, debtOf, whereIs, pointName, planetOf, stationOf, mates } from './people.ts';
import { shipBuild } from './build_view.ts';
import { shipStats, used, room, deals, placeOf, repairCost, danger, plan, gearFor, hullPrice, tradeIn, podPort, mineRate, fillMinutes, pump, canDock, remember } from './ship.ts';
import { quote, refreshStock, capOf, isPort, unitPrice, priceTargets } from './market.ts';
import { openLinks, placesAt, visible } from './map.ts';
import type { Rec, World } from './world.ts';

gauges.set('ship', ({ w, me }) => {
  const s = shipOf(w, me); if (!s) return [{ label: 'Escape pod', value: 0, max: 100, text: 'No ship' }]; const st = shipStats(w, s), t = s.trip, j = t && w.find('job', j => j.kind === 'jump' && j.ship === s.id);
  return [{ label: 'Shields', value: s.parts.shields, max: 100, text: `${Math.round(st.shield * s.parts.shields / 100)}` }, { label: 'Hull', value: s.hp, max: st.hull, text: `${Math.round(s.hp)}` }, { label: 'Fuel', value: s.tank, max: st.tank, text: `${s.tank}` }, { label: 'Hold', value: used(s), max: st.hold, text: `${used(s)} of ${st.hold}`, full_is_bad: true }, { label: 'Jump', value: t ? t.i : 1, max: t ? t.path.length - 1 : 1, text: j ? 'Jumping' : s.cool_until > w.now() ? 'Cooling' : 'Ready' }];
});

const chartName = (w:World,p:Rec) => canDock(p) ? p.name : p.name + ' — ' + w.D.t.navigation.empty;
const vacant = (w:World,s:Rec) => placesAt(w,s.point).filter(p=>!canDock(p)).map(p=>chartName(w,p));
const otherDocks = (w: World, s: Rec) => placesAt(w, s.point).filter(p => p.id !== s.docked && canDock(p)).map(p => act(`Dock at ${p.name} instead`, 'dock', { at: p.id }));
screen('home', c => ({ panels: homePanels.flatMap(f => f(c)) }));
homePanels.push(({ w, me }) => {
  const s = shipOf(w, me), here = whereIs(w, me), lines = [`You are at ${pointName(w, here)}.`];
  if (me.seat === 'ship') { if (!s) return [{ k: 'text', title: 'Now', lines: ['You are in an escape pod at a dock.'], actions: [go('See what is next', 'pod')] }]; lines.push(s.trip ? `Autopilot: ${jumps(s.trip.path.length - 1 - s.trip.i)} left to ${pointName(w, s.trip.path[s.trip.path.length - 1])}.` : s.docked ? `Docked at ${placeOf(w, s).name}.` : 'Holding in open space.'); const near = w.where('ship', x => x.point === s.point && x.id !== s.id && !x.moving).length; if (near) lines.push(`${near === 1 ? 'One other ship is' : `${near} other ships are`} here.`); }
  if (s && !s.trip) lines.push(...vacant(w,s));
  const acts = me.seat === 'ship' && s ? (s.docked ? [go('Trade here', 'market'), ...otherDocks(w, s), go('Pick a destination', 'map')] : s.trip ? [act('Hold at next stop', 'stop')] : placesAt(w, s.point).filter(canDock).map(p => act(`Dock at ${p.name}`, 'dock', { at: p.id })).concat([go('Jump Map', 'map') as any])) : [];
  return [{ k: 'text', title: 'Now', lines, actions: acts }];
});
homePanels.push(({ w, me }) => { const j = jobsOf(w, me); return j.length ? [{ k: 'table', title: 'Running', head: ['Job', 'Left'], rows: j.slice(0, 5).map(x => [x.title, x.ends_at === null ? 'waiting' : until(x.ends_at)]) }] : []; });

screen('map', c => {
  const { w, me, q } = c, s = shipOf(w, me), here = whereIs(w, me), co = company(w, me), panels: Panel[] = [];
  const mineAll = new Set([...w.where('planet', p => p.owner === me.id || (co && p.company === co.id)), ...w.where('station', p => p.owner === me.id || (co && p.company === co.id))].map(p => p.point));
  const marks = new Map(w.where('marker', m => m.by === me.id || (co && mates(w, co.id).some(x => x.id === m.by))).map(m => [m.point, m.text]));
  const jobsAt = new Set<string>(w.where('contract', k => k.taker === me.id && k.state === 'taken').map(k => k.to).filter(Boolean));
  let route: string[] = []; const sel = q.sel ? w.where('point', p => !p.hidden && p.n === Number(q.sel))[0] : undefined;
  const short = q.short && mineAll.size ? [...mineAll] : [];
  const mode = ['fastest', 'safest', 'profitable'].includes(q.mode) ? q.mode : 'fastest';
  if (s && sel && sel.id !== s.point) try { route = plan(w, me, sel.id, mode); } catch { route = []; } else if (q.route) route = w.find('route', r => r.n === Number(q.route))?.points ?? [];
  else if (s?.trip) route = s.trip.path.slice(s.trip.i);
  if (s && short.length && !route.length) route = short.map(p => { try { return plan(w, me, p); } catch { return []; } }).filter(x => x.length > 1).sort((a, b) => a.length - b.length)[0] ?? [];
  const ports = new Map(w.where('station', x => !x.satellite_of).map(x => [x.point, x.kind === 'republic' ? 'R' : x.junkyard ? 'J' : x.kind === 'independent' ? 'I' : 'S']));
  const pts = w.where('point', p => !p.hidden).map(p => { const k = !!me.known[p.id]; return [p.n, p.x, p.y, k ? p.name : null, k ? (ports.get(p.id) ?? (p.kind === 'deep' ? 'd' : '')) : '', (mineAll.has(p.id) ? 1 : 0) | (jobsAt.has(p.id) ? 2 : 0) | (danger(w, p.id) > 0 && k ? 4 : 0) | (s?.avoid?.includes(p.id) ? 8 : 0) | (marks.has(p.id) ? 16 : 0)]; });
  const num1 = (id: string) => w.get('point', id)!.n;
  const names = w.where('point', p=>!p.hidden && me.known[p.id]).flatMap(p=>
    [p.name,...placesAt(w,p.id).map(x=>chartName(w,x))].map(name=>[name,p.n]));
  panels.push({ k: 'map', actions:[go(w.D.t.system.title,'system',{point:sel&&me.known[sel.id]?sel.id:here})], names, words:w.D.t.navigation, points: pts, lanes: w.where('lane', l => visible(w, l.a) && visible(w, l.b)).map(l => [num1(l.a), num1(l.b)]), here: num1(here), sel: sel?.n ?? null, route: route.map(num1), mode, query: q });
  if (sel) {
    const known = !!me.known[sel.id], places = known ? placesAt(w, sel.id) : [];
    const f = s ? shipStats(w, s).fuel * Math.max(0, route.length - 1) : 0, secs = Math.max(0, route.length - 1) * (s ? jumpSeconds(w, s) : 0);
    panels.unshift({ k: 'stats', title: known ? `${sel.name} (${sel.n})` : `Unmapped point ${sel.n}`, items: [['Kind', known ? (sel.kind === 'deep' ? 'Deep-space stop' : w.D.t.bodies.stars.find((x: any) => x.id === sel.star)?.name ?? 'System') : 'Unknown until you go there'], ['Jumps', route.length ? route.length - 1 : sel.id === here ? 0 : '–'], ['Time', route.length ? `${Math.round(secs / 60)} min` : '–'], ['Fuel', s ? `${f} of ${s.tank}` : '–'], ['Danger', known ? ['None seen', 'Low', 'Some', 'High', 'High', 'Extreme'][danger(w, sel.id)] : 'Unknown'], ...(marks.has(sel.id) ? [['Marker', marks.get(sel.id)]] : []), ...(known ? [['Places', places.map(p => chartName(w,p)).join(', ') || 'Nobody home']] : [])],
      actions: s ? [...(sel.id !== s.point && !s.trip ? [act('Go', 'travel', { to: sel.n, mode }, { kind: 'primary' }), act('Go by way of', 'travel', { to: sel.n, mode }, { fields: [{ id: 'stops', label: 'Stops, by number', type: 'text', value: '' }] }), act('Shuttle back and forth', 'travel', { to: sel.n, mode, loop: true }, { confirm: 'The ship will run between here and there, using your standing orders, until you tell it to hold.' })] : []), act(s.avoid.includes(sel.id) ? 'Stop avoiding' : 'Avoid this point', 'avoid', { point: sel.n }), ...(sel.id === s.point ? [act('Leave a marker', 'marker', {}, { fields: [{ id: 'text', label: 'Words', type: 'text', value: '' }] })] : []), ...mapExtras.flatMap(f => f(c, sel))] : mapExtras.flatMap(f => f(c, sel)) });
    if (sel.id !== here) panels.splice(1, 0, { k: 'tabs', on: mode, tabs: ['fastest', 'safest', 'profitable'].map(m => ({ id: m, label: m[0].toUpperCase() + m.slice(1), q: { ...q, mode: m } })) });
  } else panels.unshift({ k: 'text', title: s?.trip ? 'Under way' : 'Where to?', lines: s?.trip ? [`${jumps(s.trip.path.length - 1 - s.trip.i)} to go.`] : ['Pick a point on the map, or a numbered route below. Dots without names have not been visited yet.'], actions: [...(s?.trip ? [act('Hold at next stop', 'stop')] : []), ...(s && !s.trip && s.tank < shipStats(w, s).fuel ? [act('Call a tow', 'tow', {}, { confirm: 'A tow to the nearest friendly port costs by the jump. If you cannot pay, it goes on your debt.' })] : []), ...(mineAll.size && s ? [go('Shortest way home', 'map', { short: 1 })] : [])] });
  if (sel) panels.splice(panels.findIndex(p=>p.k==='map'),0,...stopPage(c,sel));
  if (s) panels.push({ k: 'table', title: 'Numbered routes', head: ['No.', 'Route', 'Jumps', ''], rows: w.all('route').sort((a, b) => a.n - b.n).map(r => [r.n, r.name, r.points.length - 1, [go('Show', 'map', { route: r.n }), ...(s.trip ? [] : [act('Fly it', 'travel', { route: r.n })])]]) });
  return { panels };
});
export const mapExtras: ((c: Ctx, sel: Rec) => any[])[] = [];

screen('market', c => {
  const { w, me, q } = c, s = shipOf(w, me); const own = planetOf(w, me) ?? stationOf(w, me);
  if (!s) return own && marketForOwner.f ? marketForOwner.f(c, own) : { panels: [text('You need a ship at a dock to trade.')] };
  if (!s.docked) { const here = placesAt(w, s.point).filter(p => isPort(p) || p.owner || p.status === 'npc' || p.status === 'caretaker'); return { panels: [{ k: 'text', title: 'Not docked', lines: [s.trip ? 'You are between jumps.' : here.length ? 'Pick a dock.' : 'There is nobody to trade with at this point.', ...(s.trip ? [] : vacant(w,s)), ...(s.refused?.why ? [s.refused.why] : [])], actions: s.trip ? [] : here.map(p => act(`Dock at ${p.name}`, 'dock', { at: p.id })).concat([go('Jump Map', 'map') as any]) }] }; }
  const p = placeOf(w, s); refreshStock(w, p); const d = deals(w, p), st = shipStats(w, s), rows: any[] = [];
  for (const g of w.D.rows('goods')) {
    const sells = d.sells.includes(g.id), buys = d.buys.includes(g.id), have = s.cargo[g.id] ?? 0; if (!sells && !buys && !have) continue;
    const u = sells ? quote(w, p, g.id, 1, 'buy') : buys ? quote(w, p, g.id, 1, 'sell') : null, normal = g.price, stock = Math.floor(p.stock[g.id] ?? 0), max = Math.min(room(w, s), stock - (p.policy?.[g.id]?.keep ?? 0), u ? Math.floor(me.credits / (u * 1.02)) : 0);
    const trend = isPort(p) ? (p.stock[g.id] < priceTargets(w, p, g.id) * 0.97 ? 'falling' : p.stock[g.id] > priceTargets(w, p, g.id) * 1.03 ? 'rising' : 'steady') : 'set by owner';
    rows.push([g.name, sells ? 'Sells' : buys ? 'Wants' : '–', stock, u === null ? '–' : { t: cr(u), sub: `${Math.round((u / normal - 1) * 100) >= 0 ? '+' : ''}${Math.round((u / normal - 1) * 100)}% on normal, ${trend}` }, have ? { t: N(have), sub: `paid ${cr(s.cost[g.id] ?? 0)}${s.stolen?.[g.id] ? `, ${s.stolen[g.id]} flagged` : ''}` } : '–', [...(sells ? [act('Buy', 'buy', { good: g.id }, { fields: [num('qty', 'How many', Math.max(1, max), Math.max(1, max))], off: max < 1 ? (room(w, s) < 1 ? 'Hold full' : 'Cannot afford one') : undefined })] : []), ...(buys && have ? [act('Sell', 'sell', { good: g.id }, { fields: [num('qty', 'How many', have, have)] })] : [])]]);
  }
  const best = Object.entries(me.ports as Record<string, any>).filter(([id]) => id !== p.id && w.get('station', id)).slice(-8), fix = repairCost(w, s);
  const others = otherDocks(w, s);
  const fill=(label:string,qty?:number)=>{
    const bill=pump(w,me,s,p,qty);
    const args={qty,...(bill.confirm?{cost:bill.cost,balance:me.credits,units:bill.q}:{})};
    return act(label+(bill.cost!=null?' · '+cr(bill.cost):''),'refuel',args,{off:bill.off,confirm:bill.confirm});
  };
  return { title: p.name, panels: [
    ...(others.length || vacant(w,s).length ? [{ k: 'text', title: w.D.t.navigation.also, lines: vacant(w,s), actions: others } as Panel] : []),
    { k: 'stats', items: [['Credits', cr(me.credits)], ['Hold', `${used(s)} of ${st.hold}`], ['Fuel', `${s.tank} of ${st.tank}`], ['Hull', `${Math.round(s.hp)} of ${st.hull}`], ['Tax or markup', p.kind === 'republic' ? `${Math.round((w.D.rules.money.republic_tax_base + w.D.rules.money.republic_tax_per_level * st.level) * 100)}% of profit` : p.kind === 'independent' ? 'No tax. Prices are high.' : p.junkyard ? 'Salvage prices' : 'Set by the owner']], actions: [act('Sell everything wanted here', 'sell_all'), fill(w.D.t.fill.label), ...(st.tank-s.tank>st.fuel?[fill(w.D.t.fill.short,st.fuel)]:[]), act(fix ? `Repair (${cr(p.kind === 'independent' ? fix * w.D.rules.market.independent_markup : fix)})` : 'Repair', 'repair', {}, { off: fix ? undefined : 'Nothing is broken' }), ...(isPort(p) || p.modules?.some((m: any) => m.row === 'shipyard') ? [go('Shipyard', 'yard')] : []), go('Leave by the map', 'map')] },
    { k: 'table', title: 'Goods', head: ['Good', 'Port', 'Stock', 'Price', 'You hold', ''], rows },
    { k: 'table', title: 'Standing orders, run at every dock', head: ['Order', 'Good', 'Up to', 'Limit', ''], rows: s.standing.map((o: any, i: number) => [o.side === 'buy' ? 'Buy' : 'Sell', w.D.good(o.good).name, o.qty, `${o.side === 'buy' ? 'at most' : 'at least'} ${cr(o.limit)}`, [act('Remove', 'standing_drop', { i })]]), empty: 'None set.', actions: [act('Add one', 'standing_add', {}, { fields: [{ id: 'side', label: 'Do', type: 'select', options: [['buy', 'Buy'], ['sell', 'Sell']] }, { id: 'good', label: 'Good', type: 'select', options: w.D.rows('goods').map(g => [g.id, g.name]) }, num('qty', 'Up to', st.hold), num('limit', 'Price limit', 20)] })] },
    ...(best.length ? [{ k: 'table', title: 'Ports you have visited', head: ['Port', 'Seen', 'Sells', 'Wants', ''], rows: best.map(([id, v]) => { const x = w.get('station', id)!; const show = (k: string) => Object.entries(v.prices as any).filter(([, y]: any) => y[k]).map(([g, y]: any) => `${w.D.good(g).name} ${Math.round(y[k])}`).join(', '); return [x.name, when(v.t), show('buy'), show('sell'), [go('On map', 'map', { sel: w.get('point', x.point)!.n })]]; }) } as Panel] : []),
  ] };
});
export const marketForOwner: { f: ((c: Ctx, p: Rec) => any) | null } = { f: null };

screen('jobs', ({ w, me }) => ({ panels: [{ k: 'table', title: 'Running and waiting', head: ['Job', 'Ends', 'Left', ''], rows: jobsOf(w, me).map(j => [j.title, j.ends_at === null ? 'when it starts' : when(j.ends_at), j.ends_at === null ? 'waiting' : until(j.ends_at), jobActions.flatMap(f => f(w, me, j))]), empty: 'Nothing is running. Jobs carry on whether or not you are here.' }] }));
export const jobActions: ((w: World, me: Rec, j: Rec) => any[])[] = [(w, me, j) => (['mine', 'scan_deep'].includes(j.kind) && shipOf(w, me)?.busy === j.id ? [act(j.kind === 'mine' ? 'Stop and keep it' : 'Cancel', 'cancel_ship_job', {}, { confirm: j.kind === 'mine' ? 'Stop mining now and keep what is in the hold?' : 'Stop now and get nothing?' })] : [])];

const FROM: Record<string, string> = { bought: 'Bought', salvaged: 'Salvaged', stolen: 'Taken', commissioned: 'Republic commission' };
screen('ship', c => {
  const { w, me } = c, s = shipOf(w, me); if (!s) return { panels: [{ k: 'text', lines: ['You have no ship.'], actions: [go('Escape pod', 'pod')] }] };
  const st = shipStats(w, s), h = w.D.row('ships', s.hull), items = w.where('gear_item', g => g.owner === me.id), fix = repairCost(w, s);
  const picture = !c.q.list; return { title: s.name, panels: [
    picture ? shipBuild(c, s, 'ship', effectText) : { k: 'pic', ...shipPicture(c, s), slots: items.filter(i => i.ship === s.id).map(i => w.D.row('gear', i.row).name), actions: [go('Show the picture', 'ship')] },
    { k: 'stats', title: h.name, items: [['Level', h.level], ['Hull', `${Math.round(s.hp)} of ${st.hull}`], ['Shields', Math.round(st.shield * s.parts.shields / 100)], ['Weapons', `${st.attack}, at ${s.parts.weapons}%`], ['Engines', `${s.parts.engines}%`], ['Hold', `${used(s)} of ${st.hold}`], ['Fuel', `${s.tank} of ${st.tank}, ${st.fuel} a jump`], ['Crew fit to land', st.troops], ['Gear slots', `${items.filter(i => i.ship === s.id).length} of ${st.slots}`], ...(s.towing ? [['Towing', s.towing.name]] : [])], actions: [act('Rename', 'name_ship', {}, { fields: [{ id: 'name', label: 'Name', type: 'text', value: s.name }] }), go('Repair at a dock', 'market')], note: fix ? `Repairs would cost about ${cr(fix)}.` : '' },
    ...(picture ? [] : [{ k: 'table', title: 'Gear', head: ['Item', 'Kind', 'Came from', 'Where', ''], rows: items.map(i => { const g = w.D.row('gear', i.row); return [g.name, g.slot, FROM[i.from], i.ship === s.id ? 'Fitted' : 'Stored', [i.ship === s.id ? act('Remove', 'unfit', { id: i.id }) : act('Fit', 'fit', { id: i.id })]]; }), empty: 'Nothing fitted. A shipyard sells gear.', note: `Below level ${w.D.t.levels.mix_gear_level} a ship takes one item of each kind. After that you can mix freely.` } as Panel]),
    { k: 'table', title: 'Cargo', head: ['Good', 'Amount', ''], rows: Object.entries(s.cargo).map(([g, n]) => [w.D.good(g).name, n as number, [act('Jettison', 'jettison', { good: g }, { fields: [num('qty', 'How many', n as number, n as number)], confirm: 'Throw it out of the airlock?', kind: 'danger' })]]), empty: 'Empty hold.' },
    { k: 'form', title: 'Orders for when you are not here', order: 'battle_defaults', fields: battleFields(me), submit: 'Save' },
  ] };
});
export const battleFields = (me: Rec) => [{ id: 'target', label: 'Aim at', type: 'select', value: me.settings.target, options: [['shields', 'Shields'], ['weapons', 'Weapons'], ['engines', 'Engines'], ['hold', 'Hold']] }, { id: 'posture', label: 'Posture', type: 'select', value: me.settings.posture, options: [['press', 'Press'], ['hold', 'Hold'], ['evade', 'Evade']] }, { id: 'special', label: 'If it goes badly', type: 'select', value: me.settings.special, options: [['none', 'Fight on'], ['jump', 'Jump out below half hull'], ['surrender', 'Offer surrender below a quarter hull']] }];

screen('yard', c => {
  const { w, me } = c, s = shipOf(w, me); if (!s?.docked) return { panels: [{ k: 'text', lines: ['Dock at a port or a player shipyard first.'], actions: [go('Jump Map', 'map')] }] };
  const p = placeOf(w, s); if (!isPort(p) && !p.modules?.some((m: any) => m.row === 'shipyard')) return { panels: [text(`${p.name} has no shipyard.`)] };
  const lv = level(w, me), off = tradeIn(w, s);
  const picture = !c.q.list; return { title: `Shipyard, ${p.name}`, panels: [
    ...(picture ? [shipBuild(c, s, 'yard', effectText)] : [{ k: 'text', lines: [], actions: [go('Show the picture', 'yard')] } as Panel]),
    { k: 'table', title: `Hulls. Yours trades in for ${cr(off)}.`, head: ['Hull', 'Hold', 'Hull and shields', 'Weapons', 'Here', 'Republic price', ''], rows: w.D.rows('ships').map(h => [{ t: h.name, sub: `level ${h.level}` }, h.hold, `${h.hull} + ${h.shield}`, h.attack, cr(hullPrice(w, p, h)), cr(h.price), h.id === s.hull ? 'Yours' : h.level > lv ? `Opens at level ${h.level}` : [act('Buy', 'buy_ship', { hull: h.id }, { confirm: `Trade in ${s.name} and pay ${cr(Math.max(0, hullPrice(w, p, h) - off))}? Cargo that does not fit is lost.`, off: !h.basic && me.credits < hullPrice(w, p, h) - off ? 'Not enough credits' : undefined })]]) },
    ...(picture ? [] : [{ k: 'table', title: 'Gear', head: ['Item', 'Kind', 'Does', 'Price', ''], rows: gearFor(w, p).map(({ g, price }) => [g.name, g.slot, effectText(g.effects), cr(price), g.level > lv ? `Opens at level ${g.level}` : g.commission && !me.commission ? 'Commissioned captains' : [act('Buy', 'buy_gear', { gear: g.id }, { off: me.credits < price ? 'Not enough credits' : undefined })]]) } as Panel]),
  ] };
});
const EFF: Record<string, string> = { attack: 'weapons', shield: 'shields', scan: 'scan strength', evade: 'harder to hit', jump: 'safer escape jumps', hold_share: 'hold', hide_cargo: 'hides flagged cargo', mining: 'mining speed', fighters: 'launches fighters', troops: 'troops', siege: 'cracks planet shields' };
const effectText = (e: any) => Object.entries(e).map(([k, v]: any) => (v < 1 ? `+${Math.round(v * 100)}% ${EFF[k]}` : ['fighters', 'hide_cargo', 'siege'].includes(k) ? EFF[k] : `+${v} ${EFF[k]}`)).join(', ');

screen('scan', ({ w, me }) => {
  const s = shipOf(w, me); if (!s) return { panels: [text('You have no ship.')] }; if (s.moving) return { panels: [text('Nothing to scan between jumps.')] };
  const p = w.get('point', s.point)!, T = w.D.t.bodies, st = shipStats(w, s), wrecks = w.where('derelict', d => d.point === s.point && d.found_by.includes(me.id));
  const others = w.where('ship', x => x.point === s.point && x.id !== s.id && !x.moving);
  return { title: `Scan, ${pointName(w, s.point)}`, panels: [
    { k: 'text', lines: [wrecks.length ? 'Wrecks on the scope are listed below.' : 'A deep scan takes three minutes and shows wrecks that are drifting cold.'], actions: [act('Scan deeper', 'scan_deep', {}, { off: s.busy ? 'Ship is busy' : undefined })] },
    { k: 'table', title: 'Rock and gas', head: ['Body', 'Holds', 'About', ''], rows: p.bodies.filter((b: any) => b.kind !== 'moon').map((b: any) => { const y = (T.asteroids.find((x: any) => x.id === b.cls) ?? T.giants.find((x: any) => x.id === b.cls)).yield; return [b.name, Object.keys(y).join(', '), `${N(Math.max(1, Math.round(mineRate(w, s, b.rich) / 60)))} a minute`, [act('Mine', 'mine', { body: b.id }, { fields: [num('minutes', `Minutes, full in about ${fillMinutes(w, s, b.rich)}`, fillMinutes(w, s, b.rich), 720)], off: s.busy ? 'Ship is busy' : room(w, s) < 1 ? 'Hold is full' : undefined })]]; }), empty: 'Nothing here to mine.' },
    { k: 'table', title: 'Wrecks', head: ['Wreck', 'Reads as', 'Sure', ''], rows: wrecks.map(d => { const r = d.reads?.[me.id]; return [d.name, r ? (r.trap ? 'Something is wrong with it' : 'Cold and empty') : 'Not scanned', r ? `${r.sure}%` : '–', [act('Board and strip', 'board', { id: d.id }, { confirm: 'Go aboard? A bad reading can be wrong either way.' }), act('Tow', 'tow_wreck', { id: d.id })]]; }), empty: 'None found.' },
    { k: 'table', title: 'Ships here', head: ['Ship', 'Class', 'Looks like', ''], rows: others.map(x => { const o = w.get('player', x.owner); return [x.name, w.D.row('ships', x.hull).name, o ? `${o.name}, ${title(w, o)}${x.docked ? ', docked' : ''}` : w.D.t.factions.npc_ships.find((n: any) => n.id === x.npc)?.name ?? 'Unknown', shipActions.flatMap(f => f(w, me, s, x))]; }), empty: `Nobody else. Scan strength ${st.scan}.` },
  ] };
});
export const shipActions: ((w: World, me: Rec, s: Rec, x: Rec) => any[])[] = [];

screen('record', c => {
  const { w, me } = c, lv = level(w, me), next = w.D.t.levels.rows[lv], seat = me.seat === 'ship' ? 'captain' : me.seat === 'planet' ? 'governor' : 'commander', d = me.debts ?? {}, co = company(w, me);
  return { panels: [
    { k: 'stats', title: `${me.name}, ${title(w, me)}`, items: [['Role', w.D.row('roles', me.role).name], ['Level', lv], ['Experience', N(me.xp)], ['Next level', next ? `${N(next.xp)}, opens: ${next[seat]}` : 'Top of the ladder'], ['Alignment', `${me.alignment} (${me.alignment >= 150 ? 'good' : me.alignment <= -150 ? 'bad' : 'in between'})`], ['Trust', `${Math.round(me.trust)} of 100`], ['Company', co?.name ?? 'None'], ['Republic', me.commission ? 'Commissioned' : me.wanted_until > w.now() ? 'Wanted' : me.alignment >= 0 ? 'In good standing' : 'Watched'], ['Bounty on you', cr(w.where('contract', k => k.type === 'bounty' && k.target === me.id && ['open', 'taken'].includes(k.state)).reduce((a, k) => a + k.reward, 0))]], actions: recordActions.flatMap(f => f(c)) },
    ...recordPanels.flatMap(f => f(c)),
    { k: 'table', title: 'Debts', head: ['Owed to', 'Amount', ''], rows: ([['ship', 'Ship loan'], ['republic', 'The Republic'], ['dark', 'The Others']] as const).filter(([k]) => d[k]).map(([k, n]) => [n, { t: cr(d[k]), sub: k === 'dark' && d.dark_due ? 'collectors come when it is overdue' : 'taken from profit' }, [act('Pay', 'pay_debt', { to: k }, { fields: [num('qty', 'Credits', Math.max(1, Math.min(d[k], Math.floor(me.credits))), d[k])] })]]), empty: 'You owe nobody.' },
    { k: 'own', title: 'Your own picture', for: 'me', label: me.name, pic: ownPicture(w, me), off: allowed(w) ? undefined : 'The host has turned off uploads.', note: 'Your own art, a photo, anything. It is cut to a square, and everybody in this universe can see it.' },
    { k: 'form', title: 'Or one of these', order: 'avatar', fields: [{ id: 'avatar', label: 'Avatar', type: 'avatar', value: me.avatar, options: w.D.t.roles.avatars.filter((x:any)=>!x.npcOnly).map((a: any) => ({ id: a.id, name: a.name, slot: c.art.picture({ avatar: a.id }) })) }], submit: 'Change' },
    { k: 'table', title: 'Money, newest first', head: ['When', 'What', 'Change', 'Balance'], rows: w.ledger(me.id, 25).map(r => [when(r.t), r.why, cr(r.delta), cr(r.balance)]) },
  ] };
});
export const recordActions: ((c: Ctx) => any[])[] = [];
export const recordPanels: ((c: Ctx) => Panel[])[] = [];
export { capOf, unitPrice, openLinks, remember, podPort, HOUR };
