// What the join pages need before anyone has signed in. Nothing here is secret.
import { World } from './world.ts';
import type { Art } from './art.ts';
/** What a kind of world is rich and poor in, in words. The join page and My Planet both show it. */
export const ground = (w: World, t: any) => { const W = w.D.rules.planet.words; return Object.entries(t.out as Record<string, number>).map(([g, v]) => ({ label: w.D.good(g).name, value: Math.min(v, W.bar_full), max: W.bar_full, text: v >= W.rich_from ? 'rich' : v <= W.poor_to ? 'poor' : 'fair', low: v <= W.poor_to })); };
export const startExtras: ((w: World, code: string) => any)[] = [];
export function startInfo(w: World, art: Art, code: string): any {
  const skin = w.D.rows('skins')[0];
  return { game: { title: w.D.t.game.title, tagline: w.D.t.game.tagline }, universe: w.U.name, skin: { id: skin.id, colours: w.D.t.hud.afterglow, shape: skin.shape, font: skin.font }, players: w.where('player', p => !p.removed).length,
    uploads: !!w.D.rules.pictures.players_may_upload, roles: w.D.rows('roles').map(r => ({ id: r.id, name: r.name, text: r.text, start: r.start, seat: r.seat })), avatars: w.D.t.roles.avatars.filter((x:any)=>!x.npcOnly).map((a: any) => ({ ...a, slot: art.picture({ avatar: a.id }) })),
    planet_types: w.D.rows('planet_types').filter(t => t.starter).map(t => ({ id: t.id, name: t.name, catch: t.catch, ground: ground(w, t), room: Math.round(t.pop * w.D.rules.planet.housing_start_factor), slot: art.picture({ planet_type: t.id }) })), ...Object.assign({}, ...startExtras.map(f => f(w, code))) };
}
