// Simulated play. No starting cash or experience grants.
import {makeWorld,doIt} from './util.ts';
import {Hand} from './crew.ts';
import {Steward,sittings} from './steward.ts';
import {level,whereIs} from '../src/people.ts';
import {price,heldSystem} from '../src/charter.ts';
import {distances} from '../src/map.ts';
import {DAY} from '../src/world.ts';
import {appendFileSync,writeFileSync,mkdirSync} from 'node:fs';
mkdirSync('.astra_tmp',{recursive:true});
const path='.astra_tmp/solo_final.jsonl';
writeFileSync(path,'');
for(const seed of [5,7,11,17])for(const role of ['governor','commander','captain','pirate']){
 const {w,c}=makeWorld({seed}),start=w.now();
 const pilot=role==='governor'?new Steward(w,c,'earthlike'):new Hand(w,c,role,{kind:'orbital'});
 const worlds=(id:string)=>w.where('planet',x=>x.point===id);
 const land=pilot.me.seat!=='ship';
 const home=whereIs(w,pilot.me);
 let day=null,gate=null,reason='',count=0,expedition=false;
 const tryClaim=()=>{
   const p=pilot.me;
   if(level(w,p)<w.D.t.charter.minimumLevel[role])return;
   gate??=(w.now()-start)/DAY;
   let point=home;
   if(!land){
     const h=pilot as Hand;if(!h.s||h.s.battle||h.s.trip||h.s.busy)return;
     const d=distances(w,h.s.point);
     const dest=w.where('point',x=>!x.hidden&&x.kind==='system'&&!w.find('station',s=>s.point===x.id)&&worlds(x.id).length===2&&worlds(x.id).every(p=>p.status==='free')).sort((a,b)=>d.get(a.id)!-d.get(b.id)!)[0];
     if(!dest){reason='no vacant pair';return;}point=dest.id;
     if(p.credits<price(w,p,'station').fee+2*price(w,p,'settlement').fee){reason='cash';return;}
     if(!h.go(point)){reason='route';return;}
   }
   const list=worlds(point),base=p.station??p.planet;
   count=list.length;
   if(list.some(x=>x.owner!==p.id&&x.status!=='free')||w.find('station',x=>x.point===point&&x.owner!==p.id)){
      reason='expedition funds';
      const fare=price(w,p,'station').fee;
      if(p.credits<fare+5*price(w,p,'settlement').fee)return;
      const remote=doIt(w,p,'charter',{kind:'station',expedition:true,delivered:true}).q.point;
      expedition=true;count=worlds(remote).length;
      for(const x of worlds(remote))doIt(w,p,'charter',{kind:'settlement',point:remote,site:x.id,delivered:true});
      if(!heldSystem(w,p,remote))throw Error('incomplete expedition');
      day=(w.now()-start)/DAY;reason='';return;
   }
   const orders=[...(!p.station?[{kind:'station'}]:[]),...list.filter(x=>x.status==='free').map(x=>({kind:'settlement',site:x.id}))];
   // Only commit a whole plan that can be afforded, so a partial charter cannot strand the script.
   const stock={...(w.get('station',base)??w.get('planet',base))?.stock};let cost=0;
   const batch=orders.map(a=>{
     const {bill,fee}=price(w,p,a.kind);
     const delivered=!land||!Object.entries(bill).every(([g,q])=>stock[g]>=q);
     if(delivered)cost+=fee;else for(const [g,q] of Object.entries(bill))stock[g]-=q;
     return {...a,point,base,delivered};
   });
   if(pilot.me.credits<cost){reason='cash';return;}
   for(const a of batch)doIt(w,pilot.me,'charter',a);
   if(!heldSystem(w,pilot.me,point))throw Error('not held');
   day=(w.now()-start)/DAY;reason='';
 };
 try{
   if(land)tryClaim();
   if(day===null){
    if(pilot instanceof Steward){
      const done=new Error('done');try{pilot.play(60,()=>{tryClaim();if(day!==null)throw done;});}catch(e){if(e!==done)throw e;}
    }else{
      const plan=sittings(150);
      for(let d=1;d<=150&&day===null;d++){
        pilot.play(d,plan.filter(([m])=>Math.floor(m/1440)===d-1));tryClaim();
      }
    }
   }
   const row={seed,role,gate,day,count,expedition,level:level(w,pilot.me),cash:pilot.me.credits,reason,errors:w.U.errors};
   appendFileSync(path,JSON.stringify(row)+'\n');console.log(seed,role,day,reason);
 }finally{w.close();}
}
