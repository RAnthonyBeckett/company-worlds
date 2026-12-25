import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { DAY, HOUR } from '../src/world.ts';
import { makeWorld, pass, person, live, Client, emptyArt, allScreens, doIt, fresh } from './util.ts';
import { Art, probe } from '../src/art.ts';
import { frame, skinFor } from '../src/screens.ts';

/** A real PNG of one colour, written by hand. */
function png(w: number, h: number): Buffer { const part = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); }, head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 0, 0, 0, 0], 8); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(Buffer.alloc((w + 1) * h, 60))), part('IEND', Buffer.alloc(0))]); }
const put = (dir: string, file: string, b: Buffer) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), b); };
const ff = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('with no art at all, every slot is a card that says what belongs there', () => {
  const { D } = makeWorld(), dir = emptyArt(), art = new Art(D, dir); for (const r of D.rows('clips')) { const s = art.slot(r); assert.equal(s.url, null, r.id); assert.ok(s.name && s.brief && s.format && s.file && /^art\//.test(s.folder), r.id); if (r.kind !== 'sound') assert.ok(/\d+ × \d+/.test(s.size), r.id); if (r.kind === 'clip') assert.ok(/\d.*s$/.test(s.length), r.id); }
  const list = readFileSync(art.writeShotList(), 'utf8'); for (const r of D.rows('clips')) assert.ok(list.includes(r.file.split('/').pop()!), r.id); assert.ok(list.includes(`0 of ${D.rows('clips').length} slots filled`)); assert.equal(D.rows('clips').filter(r => r.kind === 'clip').length >= 60, true);
});
test('all four roles can open every screen with the art missing, and again with all of it in place', async () => {
  const { w, D } = makeWorld(), ps = ['captain', 'pirate', 'governor', 'commander'].map(r => person(w, r)); for (const p of ps) allScreens(w, p.id);
  const dir = emptyArt(), art = new Art(D, dir), s = png(64, 64); for (const r of D.rows('clips')) put(dir, r.file.replace(/\.(mp4|mp3)$/, (_: string, e: string) => (e === 'mp4' ? '.mp4' : '.mp3')), s); art.scan(true); for (const r of D.rows('clips')) assert.ok(art.slot(r).url, r.id); for (const p of ps) { const f = frame({ w, me: w.get('player', p.id)!, q: {}, art }); assert.ok(f.avatar.url); assert.ok(f.picture.layers.every((l: any) => l.url)); assert.ok(f.skin.art.panel); assert.equal(Object.keys(f.sounds).length, D.rows('clips').filter(r => r.kind === 'sound').length); }
  const kit = ps.map(p => skinFor(w, fresh(w, 'player', p)).id); assert.equal(kit[2], 'grunge'); assert.equal(kit[3], 'dark'); assert.equal(kit[0], 'blue'); w.tx(() => { w.get('player', ps[0].id)!.alignment = -400; }); assert.equal(skinFor(w, fresh(w, 'player', ps[0])).id, 'red', 'the skin turns with alignment');
});
test('dropping in a file with the right name replaces the card at once, with no restart', { skip: !ff && 'ffmpeg is not installed here' }, async () => {
  const { w, D } = makeWorld(), dir = emptyArt(), p = person(w, 'captain'), { app, base } = await live(w); void p; await app.stop(); const { serve } = await import('../src/http.ts'), art = new Art(D, dir), a2 = serve(w, art); await new Promise<void>(ok => a2.server.listen(0, '127.0.0.1', ok)); const c = new Client(`http://127.0.0.1:${(a2.server.address() as any).port}`); void base; await c.call('/api/join', { name: 'Clipper', password: 'long enough', avatar: 'a01', role: 'captain', start: {} });
  const row = D.rows('clips').find(r => r.phase === 'charge')!, all = D.rows('clips').filter(r => r.phase === 'charge'); assert.equal(art.byId(row.id).url, null); for (const [r, size, secs] of [[row, `${row.width}x${row.height}`, 3], [all[1], '320x180', 9]] as const) { const f = join(dir, r.file); mkdirSync(dirname(f), { recursive: true }); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${size}:rate=30:duration=${secs}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f]); }
  await new Promise(ok => setTimeout(ok, 1100)); const got = art.byId(row.id); assert.ok(got.url); const r = await fetch(c.base + got.url); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'video/mp4'); const part = await fetch(c.base + got.url, { headers: { range: 'bytes=0-99' } }); assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 100); assert.deepEqual(art.check(row).notes, []); const bad = art.check(all[1]).notes.join(' '); assert.match(bad, /Size is 320 × 180/); assert.match(bad, /Length is 9\.0 s/); assert.ok(art.byId(all[1].id).url, 'a file that is off still plays'); for (let i = 0; i < 10; i++) assert.ok(art.choose({ event: 'jump', phase: 'charge' }).url, 'a filled slot is preferred to a card');
  const m = probe(join(dir, row.file)); assert.equal(m.width, row.width); assert.equal(m.codec, 'avc1'); assert.equal((await fetch(c.base + '/art/../settings.json')).status, 404); assert.equal((await fetch(c.base + '/art/%2e%2e/settings.json')).status, 404); rmSync(join(dir, row.file)); art.scan(true); assert.equal(art.byId(row.id).url, null, 'taking it away brings the card back'); await a2.stop();
});
test('a slice of a longer film fills a slot, a still stands in, and pictures may be another format', () => {
  const { D } = makeWorld(), dir = emptyArt(), art = new Art(D, dir), withStill = D.rows('clips').find(r => r.fallback)!, still = D.row('clips', withStill.fallback); put(dir, still.file, png(1920, 1080)); art.scan(true); const s = art.slot(withStill); assert.equal(s.url, null); assert.ok(s.still); const pic = D.rows('clips').find(r => r.kind === 'picture')!; put(dir, pic.file.replace(/\.\w+$/, '.png'), png(pic.width, pic.height)); put(dir, 'CREDITS.txt', Buffer.from('Ships by Somebody, CC-BY 4.0\n')); art.scan(true); assert.ok(art.slot(pic).url); assert.deepEqual(art.check(pic).notes, []); assert.ok(existsSync(join(dir, 'CREDITS.txt')));
});
test('events play the clip that fits, and never the same three in a row', () => {
  const { D, w } = makeWorld(), art = new Art(D, emptyArt()); for (const t of [{ event: 'fight', result: 'destroyed' }, { event: 'ground', result: 'won' }, { event: 'mayday' }, { event: 'jump', phase: 'arrival' }, { event: 'sphere', stage: 5 }, { shows: 'casino' }, { shows: 'dock' }, { event: 'card' }, { event: 'pod' }, { event: 'tier' }, { event: 'salvage' }, { event: 'build', seat: 'planet' }]) assert.ok(art.choose(t), JSON.stringify(t)); assert.equal(art.choose({ event: 'sphere', stage: 3 }).id, D.rows('clips').find(r => r.stage === 3)!.id); const seen: string[] = []; for (let i = 0; i < 12; i++) seen.push(art.choose({ shows: 'dock' }, 'clip', 'me').id); for (let i = 1; i < 12; i++) assert.notEqual(seen[i], seen[i - 1]);
  const p = person(w, 'captain'); doIt(w, p, 'settings', { sound: true, text: 150 }); assert.equal(fresh(w, 'player', p).settings.text, 150);
});
test('every screen of every role still opens after days have passed', () => {
  const { w, c } = makeWorld({ seed: 9 }), ps = ['captain', 'pirate', 'governor', 'commander'].map(r => person(w, r)); for (let d = 0; d < 6; d++) { pass(w, c, 1.3 * DAY, 6 * HOUR); for (const p of ps) { const s = JSON.stringify(allScreens(w, p.id)); assert.ok(!/undefined|NaN|\[object/.test(s), s.match(/.{60}(undefined|NaN|\[object).{30}/)?.[0]); } }
});
