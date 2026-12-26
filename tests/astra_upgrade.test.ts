import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { readFileSync,writeFileSync,mkdtempSync } from 'node:fs';
import { makeWorld,allScreens } from './util.ts';
import { upgrade } from '../src/upgrade.ts';
test('pre-run SQLite universe opens twice and still builds the HUD',()=>{
  const path=mkdtempSync(tmpdir()+'/astra-old-')+'/save.db';
  writeFileSync(path,gunzipSync(readFileSync('tests/before-astra.gz')));
  for(let i=0;i<2;i++){
    const {w}=makeWorld({path});
    try {upgrade(w);const me=w.find('player',p=>p.name==='Before')!;
      assert.ok(allScreens(w,me.id).home);assert.equal(w.need('ship',me.ship).hp,100);
    }finally{w.close();}
  }
});