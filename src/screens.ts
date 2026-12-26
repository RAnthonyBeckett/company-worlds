// Builds what a player sees. A screen is a list of plain panels; the browser has one renderer for all of them.
// Only what this player may know is ever put in here.
import { World, refuse, DAY, HOUR, type Rec } from './world.ts';
import { dockTags, mineTags } from './clip_tags.ts';
import { stationPicture } from './build_spots.ts';
import { ownPicture, pictureUrl } from './pictures.ts';
import { level, title, company, debtOf, whereIs, shipOf, planetOf, stationOf, pointName, protectedNow, cr } from './people.ts';
import { openLinks } from './map.ts';
import type { Art } from './art.ts';

export type Panel = { k: string; title?: string; [x: string]: any };
export type Act = { do?: string; args?: any; label: string; open?: string; q?: any; confirm?: string; fields?: any[]; kind?: string; off?: string };
export type Ctx = { w: World; me: Rec; q: any; art: Art };
export const screens = new Map<string, (c: Ctx) => { title?: string; panels: Panel[]; clip?: any }>();
export const screen = (id: string, fn: (c: Ctx) => { title?: string; panels: Panel[]; clip?: any }) => { screens.set(id, fn); };
export const act = (label: string, d: string, args: any = {}, more: Partial<Act> = {}): Act => ({ label, do: d, args, ...more });
export const go = (label: string, open: string, q: any = {}): Act => ({ label, open, q });
export const num = (id: string, lab: string, value = 1, max?: number, min = 1) => ({ id, label: lab, type: 'number', value, min, max });
export const until = (t: number) => ({ until: t });
export const when = (t: number) => ({ at: t });
export const text = (...lines: string[]): Panel => ({ k: 'text', lines });
export const N = (n: number) => Math.floor(n).toLocaleString('en-US');
export const jumps = (n: number) => `${N(n)} jump${n === 1 ? '' : 's'}`;

/** The seat a player is in decides the buttons. Everything else follows from the row in screens.json. */
export function skinFor(w: World, me: Rec): Rec { let pick = w.D.rows('skins')[0]; for (const s of w.D.rows('skins')) { const c = s.when ?? {}; if ((!c.seat || c.seat === me.seat) && (c.alignment_below === undefined || me.alignment < c.alignment_below)) pick = s; } return pick; }

export const gauges = new Map<string, (c: Ctx) => any[]>();
/** Panels that go on top of whatever screen is open. */
export const above: ((c: Ctx, id: string) => Panel[])[] = [];
export const homePanels: ((c: Ctx) => Panel[])[] = [];
export const lit = new Map<string, (c: Ctx) => string | null>();
/** Screens nobody is told about until they have earned them. A row in screens.json names its lock, and the server keeps it. */
export const locks = new Map<string, (w: World, me: Rec) => boolean>();
/** Any data row can name a lock. */
export const open = (w: World, me: Rec, r: any): boolean => !r?.lock || !!locks.get(r.lock)?.(w, me);
export const unlocked = (w: World, me: Rec, id: string): boolean => open(w, me, w.D.t.screens.byId.get(id));
/** Screens that push themselves forward, such as a fight. The first one that answers wins. */
export const urgent: ((c: Ctx) => { screen: string; q?: any } | null)[] = [];
export const jobsOf = (w: World, me: Rec) => w.where('job', j => j.title && (j.player === me.id || (me.planet && j.planet === me.planet) || (me.station && j.station === me.station))).sort((a, b) => (a.ends_at ?? 9e15) - (b.ends_at ?? 9e15));

export function picture(c: Ctx, me: Rec): any {
  const { w, art } = c, s = shipOf(w, me);
  if (me.seat === 'ship') return s ? shipPicture(c, s) : { layers: [], name: 'Escape pod', damage: 100 };
  if (me.seat === 'planet') { const p = planetOf(w, me); return p ? { layers: [art.picture({ planet_type: p.type })], name: p.name, damage: Math.round(100 - (p.shield ?? 100)) } : { layers: [], name: 'No planet', damage: 0 }; }
  const st = stationOf(w, me); return st ? { layers: [...stationPicture(st)], name: st.name, damage: Math.round(100 - (st.hp ?? 100)) } : { layers: [], name: 'No station', damage: 0 };
}
export function shipPicture(c: Ctx, s: Rec): any {
  const { w, art } = c, row = w.D.row('ships', s.hull), on = w.where('gear_item', g => g.ship === s.id).map(g => w.D.row('gear', g.row).slot as string);
  const layers = row.layered ? ['core', ...['weapon', 'shield', 'engine', 'scanner', 'hold', 'bay'].filter(x => on.includes(x))] : ['core'];
  return { layers: layers.map(l => art.picture({ ship_class: s.hull, layer: l })).filter(Boolean), name: s.name, damage: Math.round(100 - s.hp / row.hull * 100), slots: on };
}

/** What is outside the window: the world here, seen whole from its own ground screens and from below a station. */
export function outside(c: Ctx): { planet: string | null; view: 'whole' | 'below' | 'far'; moving: boolean } {
  const { w, me } = c, s = shipOf(w, me), st = stationOf(w, me), here = whereIs(w, me);
  if (me.seat === 'planet') return { planet: planetOf(w, me)?.type ?? null, view: 'whole', moving: false };
  if (me.seat === 'station') return { planet: st?.orbits ? w.get('planet', st.orbits)?.type ?? null : null, view: 'below', moving: false };
  const moving = !!s?.trip, p = moving ? undefined : w.find('planet', x => x.point === here); return { planet: p?.type ?? null, view: s?.docked ? 'whole' : 'far', moving };
}

/** Home first, then the seat's own screens, then the shared ones. */
export const place1 = (s: any) => (s.id === 'home' ? 0 : s.roles.length === 1 ? 1 : 2);
/** How far this player is from the level they are on to the next one. */
const climb = (w: World, me: Rec) => { const L = w.D.t.levels.rows, lv = level(w, me), a = L[lv - 1].xp, b = L[lv]?.xp; return b ? { value: Math.floor(me.xp - a), max: b - a } : { value: 1, max: 1 }; };
export function hudButtons(c:Ctx,part:string,all=false){
  const {w,me}=c,h=me.hud??{},list=w.D.rows('screens').filter(s=>s.roles.includes(me.seat)&&unlocked(w,me,s.id))
    .sort((a,b)=>place1(a)-place1(b));
  const order=h[part]??(part==='quick'?w.D.t.hud.buttons[me.seat]:list.map(x=>x.id));
  const ids=[...new Set([...order,...list.map(x=>x.id)])];
  return ids.flatMap(id=>{
    const s=list.find(x=>x.id===id);if(!s)return [];
    const hidden=(h[part+'Hidden']??[]).includes(id)||part==='quick'&&!order.includes(id);
    return hidden&&!all?[]:[{id,name:s.name,text:s.text,hidden,off:lit.get(id)?.(c)??null}];
  });
}
export function frame(c: Ctx): any {
  const { w, me, art } = c, comp = company(w, me), here = whereIs(w, me), p = w.get('point', here)!, sk = skinFor(w, me);
  const colours = { ...(me.hud?.follow ? sk.colours : w.D.t.hud.afterglow),...me.hud?.colours }, art4 = Object.fromEntries(['backdrop', 'panel', 'button', 'gauge'].map(k => [k, art.byId(`hud_${sk.id}_${k}`).url]));
  const push = urgent.map(f => f(c)).find(Boolean) ?? null;
  return {
    name: me.name, title: title(w, me), level: level(w, me), climb: climb(w, me), role: w.D.row('roles', me.role).name, seat: me.seat, avatar: ownPicture(w, me) ?? art.picture({ avatar: me.avatar }), company: comp?.name ?? null, logo: pictureUrl(w, comp?.picture),
    credits: Math.round(me.credits), debt: debtOf(me), alignment: me.alignment, trust: Math.round(me.trust), protected_until: protectedNow(w, me) ? me.protected_until : null,
    clock: { now: w.now(), real: w.clock(), started: w.U.created_at, paused: !!w.U.paused_at }, universe: w.U.name, game: w.D.t.game.title,
    skin: { id: sk.id, name: sk.name, colours, shape: sk.shape, font: sk.font, art: art4 },
    buttons:hudButtons(c,'menu'), quick:hudButtons(c,'quick'), layout:me.hud?.layout, hudName:w.D.t.hud.name,
    gauges: gauges.get(me.seat)?.(c) ?? [], alerts: (me.alerts ?? []).slice(0, 20), picture: picture(c, me),
    place: pointName(w, here), outside: outside(c), local: { x: p.x, y: p.y, points: [p, ...openLinks(w, here).map(i => w.get('point', i)!)].map(q => ({ n: q.n, x: q.x, y: q.y, name: me.known[q.id] ? q.name : null, here: q.id === here })) },
    settings: me.settings, soundNotice:me.soundNotice, urgent: push, cue: me.cue ? { n: me.cue.n, clip: slots(c, me.cue.clip) } : null, sounds: Object.fromEntries(w.D.rows('clips').filter(r => r.kind === 'sound').map(r => [r.cue, art.slot(r).url]).filter(x => x[1])),
  };
}
export function slots(c: Ctx, tags: any): any[] { return (Array.isArray(tags) ? tags : [tags]).filter(Boolean).map(t => c.art.choose(t, 'clip', c.me.id)).filter(Boolean); }

export function build(c: Ctx, id: string): any {
  const row = c.w.D.t.screens.byId.get(id), fn = screens.get(id); if (!row || !fn || !unlocked(c.w, c.me, id)) return { id, title: 'Not here', panels: [text('That screen does not exist.')] };
  if (row.roles.length && !row.roles.includes(c.me.seat)) return { id, title: row.name, panels: [text('That screen belongs to a different seat.')] };
  const no = lit.get(id)?.(c); if (no) return { id, title: row.name, panels: [text(no)] };
  try { const s = fn(c);
    if(id==='home') Object.assign(s,{boardTitle:c.w.D.t.system.title});
    if(['station','planet','survey','modules'].includes(id)) s.panels.push({k:'text',lines:[],actions:[go(c.w.D.t.system.title,'system')]});
    const top = s.panels.some((p: any) => p?.k === 'build') ? [] : above.flatMap(f => f(c, id)); return { id, title: row.name, ...s, panels: [...top, ...s.panels], clip: undefined }; } catch (e: any) { if (e.constructor.name !== 'Refuse') throw e; return { id, title: row.name, panels: [text(e.message)] }; }
}
/** The clip for opening a screen: the row's tags, plus what is true about this player's place. */
export function openingClip(c: Ctx, id: string): any[] {
  const row = c.w.D.t.screens.byId.get(id); if (!row?.clip || !unlocked(c.w, c.me, id)) return []; const t = { ...row.clip }, s = shipOf(c.w, c.me);
  if(t.shows==='dock'){
    const p=c.w.get('station',s?.docked)??c.w.get('planet',s?.docked)??stationOf(c.w,c.me)??planetOf(c.w,c.me);
    return slots(c,dockTags(c.w,p));
  }
  if(t.shows==='mine'){
    const body=c.w.get('point',s?.point)?.bodies.find((b:Rec)=>b.kind!=='moon');
    return body?slots(c,mineTags(body)):[];
  }
  if(t.screen==='home' && s?.point===c.w.U.earth) return slots(c,c.me.tutorial===0?{event:'tutorial'}:{shows:'orbit',planet_type:'earth'});
  if (t.screen === 'home') { t.seat = c.me.seat; if (s?.docked) t.state = 'docked'; } if (t.shows === 'orbit') t.planet_type = planetOf(c.w, c.me)?.type; if (t.event === 'build') t.seat = c.me.seat;
  if (t.event === 'jump') return []; return slots(c, t);
}
/** Says what a form would do before it is sent. */
export const previews = new Map<string, (c: Ctx, a: any) => string[]>();
export { refuse, DAY, HOUR, cr };
