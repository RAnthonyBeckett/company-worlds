import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorld,person,pass,doIt,allScreens} from './util.ts';
import {MIN} from '../src/world.ts';
import {findCreature} from '../src/events.ts';
test('eight optional reports, once each, across three seats',()=>{
 const {w,c}=makeWorld();w.D.t.events.wildlife.scan=w.D.t.events.wildlife.daily=1;
 let total=0;
 for(const role of ['captain','commander','governor']){
  const me=person(w,role),s=w.get('ship',me.ship);
  if(s){s.hp=1;doIt(w,me,'scan_deep');pass(w,c,3*MIN);assert.ok(w.find('event_card',x=>x.player===me.id));}
  for(let i=0;i<4;i++){
   const card=w.find('event_card',x=>x.player===me.id)??w.tx(()=>findCreature(w,me,'daily'));if(!card)break;
   const before=me.credits;doIt(w,me,'choose',{id:card.id,choice:i?'look':'leave'});
   assert.equal(me.credits-before,i?120:0);total++;
  }
  assert.match(JSON.stringify(allScreens(w,me.id).logbook),/Field notes/);if(s)assert.equal(s.hp,1);
 }
 assert.equal(total,8);
});