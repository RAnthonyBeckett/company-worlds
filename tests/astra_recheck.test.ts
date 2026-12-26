import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorld,person,doIt,refuses,builders} from './util.ts';
import {wreck} from '../src/siege.ts';
import {startFight,fleet} from '../src/fight.ts';
import {membership} from '../src/people.ts';
import {build} from '../src/screens.ts';
import {Art} from '../src/art.ts';

test('a sponsored station can actually receive the ship that paid for it',()=>{
 const {w}=makeWorld(),p=person(w),s=w.need('ship',p.ship);
 const pt=w.find('point',x=>x.kind==='system'&&!x.hidden&&!w.find('station',y=>y.point===x.id)&&w.where('planet',y=>y.point===x.id).every(y=>y.status==='free'))!;
 w.tx(()=>{p.xp=10000;p.credits=100000;s.point=pt.id;s.docked=null;});
 const id=doIt(w,p,'charter',{kind:'station',point:pt.id,delivered:true}).q.base;
 const page=build({w,me:p,art:new Art(w.D,'art'),q:{site:id}},'system');
 assert.ok(page.panels.some((x:any)=>x.actions?.some((a:any)=>a.do==='dock')));
 doIt(w,p,'dock',{at:id});assert.equal(s.docked,id);
});
test('a buoy without stores cannot swallow an ore shipment',()=>{
 const {w}=makeWorld(),p=person(w,'governor'),b=w.need('planet',p.planet);
 const buoy=w.tx(()=>{w.add('installation',{row:'mine',base:b.id,site:b.id,ready:true});return w.add('buoy',{point:b.point,player:p.id});});
 refuses(()=>doIt(w,p,'site_build',{base:b.id,site:buoy.id,point:b.point,row:'haul'}),/cargo dock/);
});
test('destruction frees construction sites and cancels associated work',()=>{
 const {w}=makeWorld(),p=person(w,'governor'),b=w.need('planet',p.planet);
 doIt(w,p,'site_build',{base:b.id,site:b.id,point:b.point,row:'mine'});
 w.tx(()=>wreck(w,b,[]));assert.equal(w.all('installation').length,0);
 assert.ok(!w.find('job',j=>j.kind==='site'));
});
test('a muted hail cannot reappear on unmute',()=>{
 const {w}=makeWorld(),a=person(w),b=person(w);
 doIt(w,a,'signal',{ship:b.ship,i:0});assert.ok(b.signal);
 for(let i=0;i<2;i++)doIt(w,b,'mute',{id:a.id});
 assert.ok(!b.signal&&!b.alerts.some((x:any)=>x.key==='signal'));
});
test('escort cannot defend a former company member',()=>{
 const {w}=makeWorld(),b=builders(w),s=w.need('ship',b.cap.ship),p=b.P();
 w.tx(()=>{
  s.point=p.point;s.docked=null;
  const guard=fleet(w,'republic',p.point,1,'scout')[0];
  Object.assign(guard,{sponsor:b.gov.id,watch:p.id,mode:'escort',target:s.id,alert:'watch'});
  w.drop('membership',membership(w,b.cap)!.id);
  const fight=startFight(w,{point:p.point,a:fleet(w,'dark',p.point,1,'scout'),b:[s]});
  assert.ok(!fight.units.some((u:any)=>u.ref===guard.id));
 });
});
test('a station charter respects a pending company invitation',()=>{
 const {w}=makeWorld(),p=person(w,'governor'),b=w.need('planet',p.planet);
 w.tx(()=>w.add('invite_code',{place:b.id,used:false}));
 refuses(()=>doIt(w,p,'charter',{kind:'station',point:b.point,base:b.id}),/spoken/);
});