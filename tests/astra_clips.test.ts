import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './util.ts';
import { Art } from '../src/art.ts';
import { ROOT } from '../src/data.ts';
import { join } from 'node:path';
test('retired street footage is absent and the vacant slots have cards',()=>{
  const art=new Art(makeWorld().D,join(ROOT,'art'));
  for(const id of ['street_2','street_7']){
    assert.equal(art.served('clips/'+id+'.mp4'),undefined);
    const slot=art.byId(id);
    assert.notEqual(slot.file,id+'.mp4');
    if (!slot.url) {assert.equal(slot.still,null);assert.ok(slot.brief);}
  }
});
