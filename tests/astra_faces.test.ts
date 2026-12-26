import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorld,person,doIt,refuses,allScreens} from './util.ts';
import {deal} from '../src/events.ts';
import {replies} from '../src/faces.ts';
test('regulars recognize payment and ask more, NPC slots are closed',()=>{
 const {w}=makeWorld(),p=person(w);w.D.t.faces.regular_share=1;
 for(const row of ['hail','inspection']){
  const card=()=>w.tx(()=>deal(w,p,row))!,first=card();
  doIt(w,p,'choose',{id:first.id,choice:row==='hail'?'pay':'bribe'});
  const next=card();assert.equal(first.face.avatar,next.face.avatar);assert.notEqual(first.line,next.line);
  assert.ok(next.rate>1);assert.ok(replies(w,next).length>=3);
 }
 refuses(()=>doIt(w,p,'avatar',{avatar:'n01'}),/picture/);
});
test('stock hails, mute and distance',()=>{
 const {w}=makeWorld(),a=person(w),b=person(w);
 const send=()=>doIt(w,a,'signal',{ship:b.ship,i:1,text:'not allowed'});
 send();assert.equal(b.signal.i,1);assert.equal(b.signal.text,undefined);
 assert.match(JSON.stringify(allScreens(w,b.id).home),/Room for an escort/);
 doIt(w,b,'clear_signal');doIt(w,b,'mute',{id:a.id});send();assert.ok(!b.signal);
 w.need('ship',a.ship).moving=true;refuses(send,/signal/);
});