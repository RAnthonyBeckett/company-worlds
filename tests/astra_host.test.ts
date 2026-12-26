import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, person, pass } from './util.ts';
import { hostDesk } from '../src/host.ts';
import { level } from '../src/people.ts';
import { openLinks } from '../src/map.ts';
import { HOUR, DAY, World } from '../src/world.ts';
import { Art } from '../src/art.ts';

const host=(w:World)=>hostDesk(w,new Art(w.D,'art'),{save_file:'demo.db'},p=>p);
for(const [field,value] of Object.entries({credits:25000,level:4,alignment:-480,trust:87.5,hull:'scout'})){
  test('host sets '+field,async()=>{
    const {w}=makeWorld(),p=person(w);
    await host(w).act('character',{player:p.id,[field]:value});
    assert.equal(field==='level'?level(w,p):field==='hull'?w.need('ship',p.ship).hull:p[field],value);
    assert.ok(w.ledger('host')[0].why.includes(String(value)));
  });
}
test('god, validation and paused time',async()=>{
  const {w}=makeWorld(),p=person(w),h=host(w);
  await h.act('god',{player:p.id});
  assert.equal(p.trust,100); assert.equal(level(w,p),10); assert.ok(p.credits>=1e7);
  assert.equal(w.need('ship',p.ship).hull,'battleship');
  const grant=p.credits;
  await assert.rejects(h.act('character',{player:p.id,credits:5,trust:-1}));
  assert.equal(w.need('player',p.id).credits,grant);
  await h.act('pause',{});const start=w.now();
  await h.act('skip',{minutes:60});assert.ok(w.U.paused_at);assert.equal(w.now(),start+HOUR);
  await h.act('resume',{});assert.equal(w.now(),start+HOUR);
  await assert.rejects(h.act('skip',{minutes:-1}));
});
test('hold, dispatch and release',async()=>{
  const {w,c}=makeWorld(),h=host(w);
  await h.act('add_npc',{point:w.U.earth,kind:'raider'});
  const s=w.find('ship',s=>s.manual)!,ship=s.id,point=openLinks(w,s.point)[0];
  await h.act('npc_order',{ship,order:'move',point});
  await h.act('npc_order',{ship,order:'hold'});
  pass(w,c,HOUR); assert.equal(s.point,point);
  await h.act('npc_order',{ship,order:'auto'});
  assert.equal(s.manual,false);assert.ok(w.find('job',j=>j.ship===ship && j.kind==='npc_move'));
});
test('a month skipped is 120 four-hour ticks, including NPC arrivals',async()=>{
  const a=makeWorld(),b=makeWorld();
  for(const {w} of [a,b]) person(w,'captain',{name:'Tester'});
  await host(a.w).act('skip',{minutes:43200});pass(b.w,b.c,30*DAY,4*HOUR);
  const snapshot=(w:World)=>(w.db.prepare('select * from record order by id').all() as any[]).map(r=>{
    const v=JSON.parse(r.json);delete v.skip_ms;delete v.pass;
    return JSON.stringify(v).replaceAll(w.U.code,'SAME');
  });
  assert.equal(a.w.now(),b.w.now()); assert.deepEqual(snapshot(a.w),snapshot(b.w));
});
