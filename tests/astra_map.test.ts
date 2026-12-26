import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorld, person, doIt} from './util.ts';
import {build} from '../src/screens.ts';
import {Art} from '../src/art.ts';
import {canDock} from '../src/ship.ts';
test('known stops include empty worlds, no empty dock order, no uncharted name',()=>{
  const {w}=makeWorld(), me=person(w), s=w.need('ship',me.ship), world=w.find('planet',p=>!canDock(p))!, pt=w.need('point',world.point);
  const show=(name:string)=>build({w,me,q:{sel:pt.n},art:new Art(w.D,'art')},name);
  delete me.known[pt.id];
  assert.ok(!JSON.stringify(show('map')).includes(world.name));
  me.known[pt.id]=1; s.point=pt.id;s.docked=null;
  for(const name of ['home','market','map']){
    const page=JSON.stringify(show(name));assert.ok(page.includes(world.name+' — Nobody lives here'),name);
    assert.ok(!page.includes('Dock at '+world.name));
  }
  assert.throws(()=>doIt(w,me,'dock',{at:world.id}),/Nobody lives here/);
});
