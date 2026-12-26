// Joining: name, avatar, company code, role, starting place. Passwords are kept only as salted hashes.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { dropPicture } from './pictures.ts';
import { World, refuse, type Rec } from './world.ts';
import { newPlayer, earn, news, seen, order, alert } from './people.ts';
import { newShip, remember } from './ship.ts';

const hashPass = (p: string, salt = randomBytes(16)) => salt.toString('hex') + ':' + scryptSync(p, salt, 32).toString('hex');
const checkPass = (p: string, s: string) => { const [a, b] = s.split(':'); return timingSafeEqual(scryptSync(p, Buffer.from(a, 'hex'), 32), Buffer.from(b, 'hex')); };
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export type Starter = (w: World, me: Rec, a: any) => void;
/** One starting routine per seat. Codes for company worlds are checked by codeFor. */
export const starters = new Map<string, Starter>();
export const codeHook: { use: ((w: World, me: Rec, code: string) => boolean) | null } = { use: null };

starters.set('ship', (w, me) => {
  const at = me.role === 'pirate' ? w.where('station', s => s.kind === 'independent') : [w.find('station', s => s.point === w.U.earth)!], port = w.pick(at);
  const s = newShip(w, me, w.D.rows('ships').find(h => h.basic)!.id, port.point); s.docked = port.id;
  for (const r of w.all('route')) if (me.role !== 'pirate' || r.points.includes(port.point) || r.n <= 4) for (const p of r.points) me.known[p] = 1;
  me.known[w.U.earth] = 1; earn(w, me, w.D.rules.money.start_credits, 'Starting money'); remember(w, me, port);
});

export function join(w: World, a: any): Rec {
  const name = String(a.name ?? '').trim().replace(/\s+/g, ' ');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '\-.]{1,23}$/u.test(name)) refuse('Pick a name of 2 to 24 letters or numbers.');
  if (String(a.password ?? '').length < 8) refuse('Pick a password of at least 8 characters.');
  if (!w.D.t.roles.byId.has(a.role)) refuse('Pick one of the four roles.');
  if (!w.D.t.roles.avatars.some((x: any) => !x.npcOnly && x.id === a.avatar)) refuse('Pick a picture.');
  const pass = hashPass(String(a.password));
  return w.tx(() => {
    if (w.find('player', p => p.name_key === name.toLowerCase())) refuse('That name is taken here.');
    const me = newPlayer(w, { name, avatar: a.avatar, role: a.role, pass });
    const code = String(a.code ?? '').trim(); let placed = false; if (code) placed = codeHook.use ? codeHook.use(w, me, code) : refuse('Codes do not work yet.');
    if (!placed) { const f = starters.get(me.seat); if (!f) refuse('That role is not ready yet.'); f!(w, me, a.start ?? {}); }
    w.emit('joined', { player: me }); news(w, `${me.name} has arrived.`, undefined, 'people');
    alert(w, me.id, `Welcome. For ${w.D.rules.protection_days} days nobody can take or destroy what you own, unless you attack another player first.`, { screen: 'help' });
    return me;
  });
}

const tries = new Map<string, { n: number; t: number }>();
export function login(w: World, name: string, password: string, now = Date.now()): Rec {
  const key = String(name ?? '').trim().toLowerCase(), t = tries.get(key); if (t && t.n >= 6 && now - t.t < 60_000) refuse('Too many tries. Wait a minute.');
  const me = w.find('player', p => p.name_key === key), ok = me?.pass && checkPass(String(password ?? ''), me.pass);
  if (!ok) { tries.set(key, { n: t && now - t.t < 60_000 ? t.n + 1 : 1, t: now }); if (tries.size > 5000) tries.clear(); refuse('That name and password do not match.'); }
  if (me!.removed) refuse('The host has removed you from this universe.'); tries.delete(key);
  w.tx(() => { seen(w, me!); w.emit('login', { player: me }); }); return me!;
}
export function openSession(w: World, me: Rec): string { const t = randomBytes(24).toString('base64url'); w.tx(() => { w.add('session', { id: 'session-' + sha(t), player: me.id, t: w.clock() }); for (const s of w.where('session', s => w.clock() - s.t > 90 * 864e5)) w.drop('session', s.id); }); return t; }
export const whoIs = (w: World, token: string | undefined): Rec | undefined => { const p = token ? w.get('player', w.get('session', 'session-' + sha(token))?.player) : undefined; return p && !p.removed ? p : undefined; };
export const closeSession = (w: World, token: string) => w.tx(() => w.drop('session', 'session-' + sha(token)));

order('avatar', (w, me, a) => { if (!w.D.t.roles.avatars.some((x: any) => !x.npcOnly && x.id === a.avatar)) refuse('Pick a picture.'); dropPicture(w, me); me.avatar = a.avatar; return 'Picture changed.'; });
order('battle_defaults', (w, me, a) => { const S = me.settings; if (['shields', 'weapons', 'engines', 'hold'].includes(a.target)) S.target = a.target; if (['press', 'hold', 'evade'].includes(a.posture)) S.posture = a.posture; if (['none', 'jump', 'surrender'].includes(a.special)) S.special = a.special; return 'Saved. These orders are used whenever you do not answer in time.'; });
order('settings', (w, me, a) => { const S = me.settings; if (a.text !== undefined) S.text = Math.min(200, Math.max(80, Number(a.text) || 100)); if (a.clips !== undefined) S.clips = !!a.clips; if (a.pay_taxes !== undefined) S.pay_taxes = !!a.pay_taxes; if (a.sound !== undefined) S.sound = !!a.sound; if (a.music !== undefined) S.music = Math.min(100, Math.max(0, Math.round(Number(a.music) || 0))); return 'Saved.'; });
