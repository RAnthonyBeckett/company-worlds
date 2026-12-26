// Pictures people bring themselves: a face for a player, a logo for a company. Kept in the save file with everything else, so a backup has them too.
import { on, refuse, type Rec, type World } from './world.ts';
import { company, membership } from './people.ts';

export const MAX_PICTURE = 300_000;
/** What a picture really is, read from its first bytes. Whatever the sender calls it does not count. */
export function kindOf(b: Buffer): string | null {
  if (b.length > 24 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (b.length > 24 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 24 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
export const allowed = (w: World) => !!w.D.rules.pictures.players_may_upload;
export const pictureUrl = (w: World, id?: string | null) => (id && w.get('picture', id) ? `/pic/${id}` : null);
/** A player's face or a company's logo, in the shape the page draws. */
export const ownPicture = (w: World, r: Rec | null | undefined): any => { const url = pictureUrl(w, r?.picture); return url ? { id: 'own', kind: 'picture', name: r!.name, url, width: 1, height: 1 } : null; };

export function savePicture(w: World, me: Rec, a: any): string {
  if(a?.for!==undefined&&!['me','company'].includes(a.for))refuse(w.D.t.faces.blocked);
  if (!allowed(w)) refuse('The host has turned off uploads for this universe.');
  const data = String(a?.data ?? ''); if (data.length > MAX_PICTURE * 1.4) refuse('That picture is too big.');
  const b = Buffer.from(data, 'base64'), type = kindOf(b) ?? refuse('That file is not a PNG, JPEG or WebP picture.'); if (b.length > MAX_PICTURE) refuse('That picture is too big.');
  return w.tx(() => {
    let to = w.get('player', me.id)!; if (a.for === 'company') { const c = company(w, me) ?? refuse('You are not in a company.'); if (membership(w, me)!.rank !== 'officer') refuse('Only an officer can change the logo.'); to = c; }
    if (to.picture) w.drop('picture', to.picture); to.picture = w.add('picture', { type, data: b.toString('base64'), of: to.id }).id; return a.for === 'company' ? `${to.name} has a new logo.` : 'Your picture is up.';
  });
}
export function dropPicture(w: World, r: Rec) { if (r.picture) w.drop('picture', r.picture); r.picture = null; }
on('removed', (w, { player }) => { if (player) dropPicture(w, player); });
