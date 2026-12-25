import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../src/data.ts';
import { Art } from '../src/art.ts';
import { nameGuide } from '../src/title.ts';
import { frame } from '../src/screens.ts';
import { makeWorld, person, live, emptyArt } from './util.ts';

test('the name is read from one data field everywhere', async () => {
  const { w, D } = makeWorld(), p = person(w, 'captain'), dir = emptyArt(); D.t.game.title = 'Stand <In> $&'; D.t.game.tagline = 'Another line'; const { app, base } = await live(w);
  for (const path of ['/', '/host']) assert.match(await (await fetch(base + path)).text(), /<title>Stand &#60;In&#62; \$&#38;<\/title>/); const I: any = await (await fetch(base + '/api/start')).json(); assert.deepEqual(I.game, { title: 'Stand <In> $&', tagline: 'Another line' }); await app.stop();
  const art = new Art(D, dir); assert.equal(frame({ w, me: w.get('player', p.id)!, q: {}, art }).game, 'Stand <In> $&'); assert.ok(readFileSync(art.writeShotList(), 'utf8').startsWith('# Stand <In> $&: shot list')); const g = join(dir, 'guide.md'); writeFileSync(g, readFileSync(join(ROOT, 'README.md'), 'utf8')); assert.equal(nameGuide(D, g), true); const s = readFileSync(g, 'utf8'); assert.ok(s.includes('# Stand <In> $&: hosting guide\n\n*Another line*')); assert.ok(s.includes('## Start it')); assert.equal(nameGuide(D, g), false);
});
test('no name is written into code, tables or file names, and the guide matches the setting', () => {
  const { D } = makeWorld(), { title, tagline } = D.t.game, bad = new RegExp(`${title}|${tagline}|\\bKS\\b|TW2002|Trade Wars|START_KS|ks-game`); for (const d of ['src', 'web', 'data']) for (const f of readdirSync(join(ROOT, d))) { assert.ok(!bad.test(f), f); if (f !== 'game.json') assert.ok(!bad.test(readFileSync(join(ROOT, d, f), 'utf8')), `${d}/${f}`); }
  for (const f of ['package.json', 'START_GAME.cmd', 'settings.json']) assert.ok(!bad.test(readFileSync(join(ROOT, f), 'utf8')), f); const r = readFileSync(join(ROOT, 'README.md'), 'utf8'); assert.ok(r.includes(`# ${title}: hosting guide`) && r.includes(`*${tagline}*`)); assert.ok(!/\bKS\b|TW2002/.test(r)); assert.ok(existsSync(join(ROOT, 'START_GAME.cmd')));
});
