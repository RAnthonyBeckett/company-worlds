import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, cpSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Data, ROOT } from '../src/data.ts';
import { World } from '../src/world.ts';
import { checkMap, createUniverse } from '../src/universe.ts';
import { makeWorld, Clock } from './util.ts';

const tmp = () => mkdtempSync(join(tmpdir(), 'ks-'));

test('a 200-point universe passes every map check and is identical after a restart', () => {
  const dir = tmp(), file = join(dir, 'u.db'), c = new Clock();
  const a = new World(new Data(), file, c.now); createUniverse(a, { name: 'T', size: 'medium', seed: 5 });
  assert.equal(a.where('point', p => !p.hidden).length, 200);
  assert.deepEqual(checkMap(a), []);
  const print = a.fingerprint(); a.close();
  const b = new World(new Data(), file, c.now);
  assert.equal(b.fingerprint(), print); assert.deepEqual(checkMap(b), []);
  b.close(); rmSync(dir, { recursive: true });
});

test('many seeds and every size pass the map checks', () => {
  for (let seed = 1; seed <= 12; seed++) assert.deepEqual(checkMap(makeWorld({ size: 'small', seed: seed * 97 }).w), []);
  for (const seed of [3, 44, 501]) assert.deepEqual(checkMap(makeWorld({ size: 'medium', seed }).w), []);
  assert.deepEqual(checkMap(makeWorld({ size: 'large', seed: 9 }).w), []);
});

test('backup and restore bring back the exact universe', async () => {
  const dir = tmp(), c = new Clock(), w = new World(new Data(), join(dir, 'u.db'), c.now);
  createUniverse(w, { name: 'T', size: 'small', seed: 5 });
  const print = w.fingerprint(); await w.backupTo(join(dir, 'b.db'));
  w.tx(() => { w.U.name = 'Changed'; w.drop('planet', w.all('planet')[0].id); });
  assert.notEqual(w.fingerprint(), print);
  w.restoreFrom(join(dir, 'b.db')); assert.equal(w.fingerprint(), print);
  w.close(); rmSync(dir, { recursive: true });
});

test('a refused order leaves nothing behind', () => {
  const { w } = makeWorld(); const print = w.fingerprint();
  assert.throws(() => w.tx(() => { w.U.name = 'x'; w.rand(); w.add('news', { a: 1 }); throw new Error('no'); }));
  assert.equal(w.fingerprint(), print);
});

test('pausing stops the universe clock', () => {
  const { w, c } = makeWorld(); const t = w.now(); w.tx(() => w.pause()); c.add(5e6); assert.equal(w.now(), t);
  w.tx(() => w.resume()); assert.equal(w.now(), t); c.add(1000); assert.equal(w.now(), t + 1000);
});

test('a broken data file is reported in plain words', () => {
  const dir = tmp(); cpSync(join(ROOT, 'data'), dir, { recursive: true });
  const s = JSON.parse(readFileSync(join(dir, 'ships.json'), 'utf8')); delete s.rows[1].hold; writeFileSync(join(dir, 'ships.json'), JSON.stringify(s));
  assert.throws(() => new Data(dir), /ships\.json: "scout" needs a number called "hold"/); rmSync(dir, { recursive: true });
});
