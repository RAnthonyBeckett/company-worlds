import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, builders, person, doIt } from './util.ts';
import { startFight } from '../src/fight.ts';
import { wreck } from '../src/siege.ts';
import { worksOf } from '../src/sphere.ts';
import {vacate} from '../src/company.ts';
import {openLinks} from '../src/map.ts';

test('an escaped ship cannot draw an attacker back into a distant fight',()=>{
  const {w}=makeWorld(),a=person(w),b=person(w),c=person(w);
  const one=w.need('ship',a.ship),two=w.need('ship',b.ship),three=w.need('ship',c.ship);
  const battle=startFight(w,{point:one.point,a:[one],b:[two]});
  battle.units[0].gone='jumped';
  three.docked=null;three.point=one.point=openLinks(w,two.point)[0];
  assert.throws(()=>doIt(w,c,'attack',{ship:one.id}),/gone|left|there|over|move/);
});
test('a ship docked at a destroyed planet is released',()=>{
  const {w}=makeWorld(),b=builders(w),s=w.need('ship',b.cap.ship),p=b.P();
  s.point=p.point;s.docked=p.id;
  w.tx(()=>wreck(w,p,[]));
  assert.equal(p.status,'ruin');assert.equal(s.docked,null);
});
test('the first sphere stage refunds a partial pre-start fund exactly once',()=>{
  const {w}=makeWorld(),b=builders(w),x=person(w,'pirate');b.stage(1);
  const before=x.credits;
  doIt(w,x,'pay_attack',{id:b.co().id,amount:100});
  assert.equal(x.credits,before-100);assert.equal(w.all('fund')[0].key,'before');
  doIt(w,b.com,'works_start');
  assert.equal(x.credits,before);assert.equal(w.all('fund').length,0);
});
test('capturing an unstaffed assembly station still burns the defending yard',()=>{
  const {w}=makeWorld(),b=builders(w),attacker=person(w,'pirate');
  b.stage(1);doIt(w,b.com,'works_start');doIt(w,attacker,'found_company',{name:'Takers'});
  const station=b.St(),p=worksOf(w,b.co())!,s=w.need('ship',attacker.ship);
  w.tx(()=>{
    vacate(w,{type:'station',r:station},b.co());p.got={alloy:10000};s.point=station.point;s.docked=null;
    const sg=w.add('siege',{phase:'choice',lead:attacker.id,target:station.id,point:s.point,log:[],
      attackers:[{ship:s.id,player:attacker.id,name:s.name,hp:100,level:5}]});
    s.siege=sg.id;
  });
  doIt(w,attacker,'siege_goal',{goal:'capture'});
  assert.notEqual(station.company,b.co().id);
  assert.equal(p.got.alloy,7500);
});
