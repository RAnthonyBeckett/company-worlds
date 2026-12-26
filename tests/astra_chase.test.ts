import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, person, doIt, pass } from './util.ts';
import { frame, build } from '../src/screens.ts';
import { Art } from '../src/art.ts';
import { deal } from '../src/events.ts';
import { MIN,HOUR } from '../src/world.ts';
import { openLinks } from '../src/map.ts';
import { refuge } from '../src/pursuit.ts';
function setup(station=false){
  const {w,c}=makeWorld({seed:5}), me=person(w), s=w.need('ship',me.ship);
  const com=station?person(w,'commander'):null, st=com?w.need('station',com.station):null;
  const via=st?.point??openLinks(w,w.U.earth).find(id=>!refuge(w,id))!;
  const start=openLinks(w,via).find(id=>!refuge(w,id))!;
  w.D.rules.mission.travel_card_chance=0;
  Object.assign(s,{point:start,docked:null,hp:500,trip:{path:station?[start,via]:[start,via,w.U.earth],dock:{},i:0}});
  const card=w.tx(()=>deal(w,me,'hail'))!, ctx={w,me,q:{id:card.id},art:new Art(w.D,'art')};
  const choose=(choice:string)=>doIt(w,me,'choose',{id:card.id,choice});
  return {w,c,me,s,st,com,card,ctx,choose,start,via};
}
test('four pinned answers, cleared on payment or timeout',()=>{
  for(const pay of [true,false]){
    const {w,c,me,card,ctx,choose}=setup();
    assert.equal(frame(ctx).urgent.q.pinned,true);
    assert.equal(build(ctx,'event').panels[0].actions.length,4);
    if(pay) choose('pay');else pass(w,c,HOUR);
    pass(w,c,5*MIN);assert.equal(w.need('ship',me.ship).point,w.U.earth);
    assert.ok(!frame(ctx).urgent?.q?.pinned);assert.ok(!me.alerts.some((a:any)=>a.key===card.id));
  }
});
test('shots, delayed launch, same pursuer on the next lane, Earth ends chase',()=>{
  const {w,c,s,start,via,choose}=setup();choose('run');const tail=s.chase;
  pass(w,c,4*MIN);assert.equal(s.point,start);assert.ok(s.hp<500);assert.equal(s.moving??false,false);
  pass(w,c,2*MIN);assert.equal(s.point,via);assert.equal(w.need('ship',tail).point,via);
  pass(w,c,6*MIN);assert.equal(s.point,w.U.earth);assert.ok(!s.chase && !w.get('ship',tail));
});
test('shots can cost the ship',()=>{
  const {w,c,s,me,choose}=setup();s.hp=1;s.parts.shields=0;choose('run');pass(w,c,MIN);assert.ok(me.pod);assert.ok(!me.ship);
});
test('a starter spends fifty shield before losing twenty-two hull per first cooldown',()=>{
  const {w,c,s,ctx,choose}=setup();s.hp=100;
  assert.match(build(ctx,'event').panels[0].actions.at(-1).label,/most/);
  s.hp=80;assert.match(build(ctx,'event').panels[0].actions.at(-1).label,/Unlikely/);
  s.hp=100;choose('run');pass(w,c,MIN);assert.equal(s.hp,100);assert.equal(s.parts.shields,64);
  pass(w,c,3*MIN);assert.equal(s.hp,78);assert.equal(s.parts.shields,0);
  pass(w,c,8*MIN);assert.equal(s.hp,6);
});
for(const fire of [true,false])test('offline station, fire '+fire,()=>{
  const {w,c,s,st,com,choose}=setup(true);const last=com!.last_seen;
  st!.modules.push({id:'guns',row:'turret'});st!.fire={below:fire?-200:-1000,bounty:fire,companies:[]};
  choose('run');pass(w,c,6*MIN);
  assert.equal(!!st!.battle,fire);assert.equal(!!s.chase,!fire);assert.equal(com!.last_seen,last);
});
