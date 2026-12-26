import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorld,person,allScreens,doIt} from './util.ts';
import {pump} from '../src/ship.ts';
import {priceTargets} from '../src/market.ts';
test('a costly fill needs the displayed price and balance, even on autopilot',()=>{
 const {w}=makeWorld(),me=person(w),s=w.need('ship',me.ship),p=w.find('station',x=>x.kind==='independent'&&x.sells.includes('fuel'))!;
 w.tx(()=>{s.docked=p.id;s.point=p.point;s.tank=0;p.stock.fuel=priceTargets(w,p,'fuel');me.credits=1550;});
 const bill=pump(w,me,s,p);assert.equal(bill.cost,1069);assert.ok(bill.confirm);
 const a=allScreens(w,me.id).market.panels.flatMap((p:any)=>p.actions??[]).find((a:any)=>a.do==='refuel');
 assert.equal(a.confirm,bill.confirm);assert.match(a.confirm,/481/);
 doIt(w,me,'refuel',{auto:true});assert.equal(me.credits,1550);
 assert.throws(()=>doIt(w,me,'refuel'),/price again/);
 assert.throws(()=>doIt(w,me,'refuel',{...a.args,cost:1}),/price again/);
 doIt(w,me,'refuel',a.args);assert.equal(w.need('player',me.id).credits,481);
});
test('one cheap jump is left alone',()=>{
 const {w}=makeWorld(),me=person(w),s=w.need('ship',me.ship);s.tank--;
 doIt(w,me,'refuel');assert.equal(s.tank,30);
});
