import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld,person } from './util.ts';
import { openingClip } from '../src/screens.ts';
import { Art } from '../src/art.ts';
import { dockTags,mineTags,arrivalTags } from '../src/clip_tags.ts';
import { ReelBalance } from '../web/reel_balance.ts';
test('reels hold the top bar across refreshes, release on stop and when leaving',()=>{
  const b=new ReelBalance(), f={name:'A',credits:100},g={name:'A',credits:200};
  const p=(n:number)=>({panels:[{k:'slots',n}]});
  b.update(p(1),p(2),f,g);b.update(p(2),p(2),g,g);
  assert.equal(b.show(200),100);assert.equal(b.land(1),false);assert.equal(b.show(200),100);
  b.land(2);assert.equal(b.show(200),200);b.update(p(2),p(3),g,f);
  b.update(p(3),{panels:[]},f,f);assert.equal(b.show(100),100);
});
test('matched dock, mining, arrival, tutorial, distress and Earth clips',()=>{
  const {w}=makeWorld(),me=person(w),s=w.need('ship',me.ship),art=new Art(w.D,'art'),ctx={w,me,art,q:{}};
  assert.equal(openingClip(ctx,'home')[0].id,'tutorial_1');me.tutorial=-1;
  assert.equal(openingClip(ctx,'home')[0].id,'orbit_earth');
  for(let i=0;i<20;i++){
    assert.match(openingClip(ctx,'market')[0].id,/^dock_[12]$/);
    assert.equal(art.choose(dockTags(w,w.find('station',p=>p.junkyard))!).id,'dock_7');
    assert.equal(art.choose(dockTags(w,w.all('planet')[0])!).id,'dock_6');
    assert.equal(art.choose(mineTags({kind:'giant'} as any)).id,'mine_4');
    assert.match(art.choose(mineTags({kind:'belt'} as any)).id,/^mine_[12]$/);
    assert.equal(art.choose(arrivalTags(w,s)).id,'jump_arrival_2');
    assert.equal(art.choose({event:'alert',location:'distress',signal:'bad'}).id,'alert_2');
  }
});
