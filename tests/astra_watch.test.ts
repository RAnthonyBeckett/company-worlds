import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorld,person,doIt,pass,refuses} from './util.ts';
import {DAY,HOUR} from '../src/world.ts';
import {fleet} from '../src/fight.ts';
import {openLinks} from '../src/map.ts';
import {yardPlan} from '../src/watch.ts';
test('grades unlock larger hulls with real wages, work time and costs',()=>{
 const {w,c,me,b}=setup();
 assert.equal(yardPlan(w,b).limit,3);
 w.tx(()=>{b.tier=5;for(const g of w.D.goods())b.stock[g]=50000;me.credits=20000;me.last_seen=w.now();});
 assert.equal(yardPlan(w,b).limit,5);
 const cost=w.D.bill(12000),start=b.stock.alloy;
 doIt(w,me,'commission_watch',{base:b.id,hull:'frigate'});assert.equal(b.stock.alloy,start-cost.alloy);
 pass(w,c,DAY*3);assert.ok(!w.find('ship',x=>x.watch&&x.hull==='frigate'));
 pass(w,c,DAY);const f=w.find('ship',x=>x.watch&&x.hull==='frigate')!;assert.ok(f);
 w.tx(()=>{me.credits=500;});pass(w,c,DAY);assert.ok(f.unpaid);
 refuses(()=>doIt(w,me,'commission_watch',{base:b.id,hull:'cruiser'}),/Improve/);
});
function setup(){
 const {w,c}=makeWorld(),me=person(w,'governor'),b=w.need('planet',me.planet);
 w.tx(()=>{w.add('installation',{row:'yard',base:b.id,ready:true});me.credits=5000;});
 doIt(w,me,'commission_watch',{base:b.id});pass(w,c,DAY);
 const s=w.find('ship',s=>s.watch===b.id)!;assert.ok(s);
 return {w,c,s,b,me,order:(a:any)=>doIt(w,me,'watch_order',{ship:s.id,...a})};
}
test('patrol, scout reports, wages and standing down without a login',()=>{
 const {w,c,s,b,me,order}=setup(),to=openLinks(w,b.point)[0];me.known[to]=1;
 order({mode:'patrol',lane:w.need('point',to).n});const seen=me.last_seen;
 pass(w,c,12*HOUR);assert.equal(s.point,to);assert.ok(me.visits[to].board);
 pass(w,c,12*HOUR);assert.equal(s.point,b.point);assert.equal(me.last_seen,seen);
 order({mode:'scout'});pass(w,c,12*HOUR);assert.notEqual(s.point,b.point);
 w.D.t.watch.upkeep=1e9;pass(w,c,12*HOUR);assert.ok(s.unpaid);
});
test('high alert starts an ordinary battle, avoidance does not',()=>{
 const {w,s,b,order}=setup();const foe=fleet(w,'dark',b.point,1,'runabout')[0];
 const arrival=()=>w.tx(()=>w.emit('npc_arrive',{ship:foe,point:b.point}));
 order({alert:'quiet'});arrival();assert.ok(!s.battle);
 order({alert:'high'});arrival();assert.ok(w.need('battle',s.battle).units.some((u:any)=>u.ref===foe.id));
});
