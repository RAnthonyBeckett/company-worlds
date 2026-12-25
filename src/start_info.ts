// What the join pages need before anyone has signed in. Nothing here is secret.
import { World } from './world.ts';
import type { Art } from './art.ts';
export const startExtras: ((w: World, code: string) => any)[] = [];
export function startInfo(w: World, art: Art, code: string): any {
  const skin = w.D.rows('skins')[0];
  return { game: { title: w.D.t.game.title, tagline: w.D.t.game.tagline }, universe: w.U.name, skin: { id: skin.id, colours: skin.colours, shape: skin.shape, font: skin.font }, players: w.where('player', p => !p.removed).length,
    roles: w.D.rows('roles').map(r => ({ id: r.id, name: r.name, text: r.text, start: r.start, seat: r.seat })), avatars: w.D.t.roles.avatars.map((a: any) => ({ ...a, slot: art.picture({ avatar: a.id }) })),
    planet_types: w.D.rows('planet_types').filter(t => t.starter).map(t => ({ id: t.id, name: t.name, catch: t.catch, out: t.out, pop: t.pop, slot: art.picture({ planet_type: t.id }) })), ...Object.assign({}, ...startExtras.map(f => f(w, code))) };
}
