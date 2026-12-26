import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorld,person,doIt,refuses} from './util.ts';
import {heldSystem,price} from '../src/charter.ts';
import {hourly} from '../src/planet.ts';
import {whyNot} from '../src/siege.ts';
test('cash alone cannot buy a flyer a colony at level one',()=>{
 for(const role of ['captain','pirate']){
  const {w}=makeWorld(),me=person(w,role);me.credits=1e7;
  const p=w.find('planet',p=>p.status==='free'&&p.point!==w.U.earth&&!w.need('point',p.point).hidden)!;
  w.need('ship',me.ship).point=p.point;
  refuses(()=>doIt(w,me,'charter',{point:p.point,kind:'settlement',site:p.id,delivered:true}),/level 7/);
 }
});
for(const role of ['captain','pirate','commander','governor'])test(role+' can hold the whole stop',()=>{
 const {w}=makeWorld({seed:5}),me=person(w,role);me.credits=200000;me.xp=w.D.t.levels.rows[6].xp;
 const point=w.find('point',x=>!x.hidden&&x.kind==='system'&&!w.find('station',s=>s.point===x.id)&&w.where('planet',p=>p.point===x.id).length>=2&&w.where('planet',p=>p.point===x.id).every(p=>p.status==='free'))!.id;
 if(me.ship)w.need('ship',me.ship).point=point;
 const a=doIt(w,me,'charter',{kind:'station',point,expedition:!me.ship,delivered:true}),id=a.q.point;
 const worlds=w.where('planet',p=>p.point===id);
 assert.ok(worlds.length);assert.ok(!heldSystem(w,me,id));
 for(const p of worlds)doIt(w,me,'charter',{kind:'settlement',point:id,site:p.id,delivered:true});
 assert.ok(heldSystem(w,me,id));assert.ok(hourly(w,worlds[0]).k<hourly(w,{...worlds[0],status:'owned'}).k);
 const rival=person(w);assert.match(whyNot(w,rival,worlds[0])!,/protected/);
 assert.equal(price(w,me,'settlement').units,me.ship?400:300);
 refuses(()=>doIt(w,rival,'charter',{kind:'settlement',point:id,site:worlds[0].id,delivered:true}),/must be|spoken/);
});
