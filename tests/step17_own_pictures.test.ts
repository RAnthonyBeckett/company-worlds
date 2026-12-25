import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, person, doIt, fresh, refuses } from './util.ts';
import { savePicture, kindOf, MAX_PICTURE } from '../src/pictures.ts';
import { balanceTraffic, traffic } from '../src/universe.ts';
import { fillMinutes } from '../src/ship.ts';
import { MIN } from '../src/world.ts';
import { pass, allScreens } from './util.ts';
import { serve } from '../src/http.ts';
import { Art } from '../src/art.ts';

const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(60, 1)]).toString('base64'), b64 = (s: string) => Buffer.from(s.padEnd(60)).toString('base64');
test('a player and a company can bring their own picture, and only real pictures get in', () => {
  const { w } = makeWorld(), a = person(w, 'captain'), b = person(w, 'captain'), me = () => fresh(w, 'player', a);
  assert.equal(savePicture(w, me(), { for: 'me', data: PNG }), 'Your picture is up.'); const first = me().picture; assert.equal(w.get('picture', first)!.type, 'image/png');
  savePicture(w, me(), { for: 'me', data: PNG }); assert.equal(w.get('picture', first), undefined, 'the old one is not left behind'); assert.equal(w.all('picture').length, 1);
  for (const bad of ['<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>', '<html><script>1</script></html>', '']) refuses(() => savePicture(w, me(), { data: b64(bad) }), /not a PNG/); refuses(() => savePicture(w, me(), { data: 'A'.repeat(MAX_PICTURE * 2) }), /too big/);
  refuses(() => savePicture(w, me(), { for: 'company', data: PNG }), /not in a company/); w.tx(() => { me().credits = 1e7; w.get('player', a.id)!.credits = 1e7; }); doIt(w, a, 'found_company', { name: 'Own Works' }); savePicture(w, me(), { for: 'company', data: PNG }); const co = w.all('company').find((c: any) => c.name === 'Own Works')!; assert.ok(co.picture);
  w.tx(() => { w.add('membership', { company: co.id, player: b.id, rank: 'member', joined_at: w.now() }); w.get('player', b.id)!.company = co.id; }); refuses(() => savePicture(w, fresh(w, 'player', b), { for: 'company', data: PNG }), /Only an officer/);
  assert.match(JSON.stringify(allScreens(w, a.id).company), /\/pic\//); doIt(w, a, 'avatar', { avatar: 'a01' }); assert.equal(me().picture, null); w.D.override('pictures.players_may_upload', 0); refuses(() => savePicture(w, me(), { data: PNG }), /turned off/); assert.equal(kindOf(Buffer.from('GIF89a')), null);
});
test('pictures go through the web server as pictures, and nobody uploads without signing in', async () => {
  const { w } = makeWorld(), a = person(w, 'captain'); savePicture(w, fresh(w, 'player', a), { data: PNG }); const S = serve(w, new Art(w.D, 'art')); await new Promise<void>(r => S.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${(S.server.address() as any).port}`;
  try {
    const r = await fetch(`${base}/pic/${fresh(w, 'player', a).picture}`); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); await r.arrayBuffer(); const g = await fetch(`${base}/pic/${a.id}`); assert.equal(g.status, 404); await g.text();
    const p = await fetch(`${base}/api/picture`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: PNG }) }); assert.equal(p.status, 401); await p.text();
  } finally { await S.stop(); }
});
test('the host sets how many computer ships there are and of what kind', () => {
  const { w } = makeWorld({ size: 'medium' }), set = (p: string, v: number) => { w.D.override(p, v); w.tx(() => balanceTraffic(w)); }, of = (k: string) => traffic(w).filter(s => s.npc === k).length; w.tx(() => balanceTraffic(w)); const n = traffic(w).length; assert.ok(n > 40, `${n}`);
  set('npc.ships_per_100', 10); assert.ok(traffic(w).length < n / 2); set('npc.mix.raider', 0); assert.equal(of('raider'), 0); set('npc.ships_per_100', 40); assert.equal(of('raider'), 0); assert.ok(of('trader') > of('patrol')); set('npc.ships_per_100', 0); assert.equal(traffic(w).length, 0);
  for (const r of w.D.t.host.population) assert.equal(typeof w.D.numberAt(r.path), 'number', r.path);
});
test('mining fills a small hold in minutes, and stopping early keeps what was dug', () => {
  const { w, c } = makeWorld(), p = person(w, 'captain'), s = () => w.get('ship', fresh(w, 'player', p).ship)!, at = w.where('point', x => x.bodies?.some((b: any) => b.kind !== 'moon'))[0], b = at.bodies.find((b: any) => b.kind !== 'moon'); w.tx(() => { Object.assign(s(), { point: at.id, docked: null }); }); const m = fillMinutes(w, s(), b.rich); assert.ok(m <= 20, `${m}`);
  doIt(w, p, 'mine', { body: b.id }); pass(w, c, m * MIN / 2, 10_000); doIt(w, p, 'cancel_ship_job'); const half = Object.values(s().cargo as Record<string, number>).reduce((a, n) => a + n, 0); assert.ok(half > 8 && half < 45, `${half}`); assert.equal(s().busy, null);
});
test('the tutorial button opens the screen the step is about, with the step on top of it', () => {
  for (const role of ['captain', 'pirate', 'governor', 'commander']) { const { w } = makeWorld(), p = person(w, role), all: any = allScreens(w, p.id), T = w.D.t.missions.tutorial[fresh(w, 'player', p).seat][0]; assert.match(all.home.panels.find((x: any) => x.first).title, /step 1 of/); assert.match(all[T.screen].panels[0].title, /step 1 of/); }
});
test('a belt charted for a governor is still there after a refused order and after a restart', () => {
  for (let seed = 1; seed < 9; seed++) { const { w } = makeWorld({ seed }), g = person(w, 'governor'), at = fresh(w, 'player', g).planet, count = () => w.get('point', w.get('planet', at)!.point)!.bodies.length, n = count(); refuses(() => doIt(w, g, 'claim', { body: 'nowhere' }), /no such body/); assert.equal(count(), n, `seed ${seed}`); const saved = (w as any).db.prepare("SELECT json FROM record WHERE id=?").get(w.get('planet', at)!.point); assert.equal(JSON.parse(saved.json).bodies.length, n); }
});
