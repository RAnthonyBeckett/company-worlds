import test from 'node:test';
import assert from 'node:assert/strict';
import {plot,drawSystem} from '../web/system.ts';
import {observe} from '../src/observations.ts';
import {makeWorld,person} from './util.ts';
test('stable orbital sites, SVG and list both select, haul has a path',()=>{
 const {w}=makeWorld(),p=person(w,'governor'),b=w.need('planet',p.planet);
 const nodes=observe(w,b.point),points=plot(nodes);
 assert.equal(points.length,nodes.length);assert.deepEqual(plot(structuredClone(nodes)),points);
 assert.equal(points[0].x,0);assert.ok(points.some(n=>n.kind==='lane'&&n.radius>300));
 nodes[1].works.push({row:'haul',name:'Hauler',source:nodes[0].id});
 const draw=(tag:string,a:any,...kids:any[])=>({tag,a,kids:kids.flat().filter(Boolean)});
 let selected=0;const out=drawSystem({nodes,live:true},draw,draw,()=>selected++);
 const groups=out.kids[0].kids.filter((x:any)=>x.tag==='g');
 assert.equal(groups.length,nodes.length);assert.equal(out.kids[2].kids.length,nodes.length);
 groups[0].a.onkeydown({key:'Enter',preventDefault(){}});out.kids[2].kids[0].kids[0].a.onclick();
 assert.equal(selected,2);assert.match(JSON.stringify(out),/animateMotion/);
});