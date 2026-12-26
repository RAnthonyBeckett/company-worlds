import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorld,builders,doIt,pass} from './util.ts';
import {DAY} from '../src/world.ts';
import {wants,nextWorks} from '../src/sphere.ts';
import {membership} from '../src/people.ts';

test('a full watch cannot take a company seat, even at a developed yard',()=>{
 const {w,c}=makeWorld({seed:5}),b=builders(w),co=b.co();b.stage(1);
 const p=b.P(),ships=()=>w.where('ship',x=>x.watch===p.id);
 w.tx(()=>{
  for(const g of w.D.goods())p.stock[g]=1e6;
  b.gov.credits=1e6;
  w.add('installation',{row:'yard',site:p.id,base:p.id,ready:true,point:p.point});
  for(const me of [b.cap,b.pir])w.drop('membership',membership(w,me)!.id);
 });
 const missing=()=>wants(w,co,nextWorks(w,co)!).filter(x=>!x[0]).map(x=>x[1]);
 assert.deepEqual(missing(),['An active captain']);
 for(let n=0;n<6;n++)doIt(w,b.gov,'commission_watch',{base:p.id,hull:'cruiser'});
 pass(w,c,7*DAY,DAY);assert.equal(ships().length,6);
 w.tx(()=>{b.gov.last_seen=b.com.last_seen=w.now();});
 assert.deepEqual(missing(),['An active captain']);
 const wallet=b.gov.credits;pass(w,c,DAY);assert.equal(wallet-b.gov.credits,43200);
 w.tx(()=>{w.drop('membership',membership(w,b.com)!.id);b.gov.last_seen=w.now();});
 assert.deepEqual(missing().sort(),['An active captain','An active commander']);
 w.close();
});