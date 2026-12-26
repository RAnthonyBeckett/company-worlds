// Standalone measurements. Run with node tests/astra_math.ts. No save files.
import {makeWorld,pass,builders,doIt} from './util.ts';
import {Hand} from './crew.ts';
import {Steward} from './steward.ts';
import {DAY,HOUR,MIN} from '../src/world.ts';
import {membership,level,mates} from '../src/people.ts';
import {worksOf,nextWorks,wants} from '../src/sphere.ts';
import {deliver,missing,worth} from '../src/project.ts';
import {writeFileSync,appendFileSync,mkdirSync} from 'node:fs';
const log='.astra_tmp/math.jsonl';
mkdirSync('.astra_tmp',{recursive:true});writeFileSync(log,'');
function record(x:any){appendFileSync(log,JSON.stringify(x)+'\n');}
const seeds=[5,7,11,17];
for(const seed of seeds){
  for(const role of ['captain','pirate','commander','governor']){
    const {w,c}=makeWorld({seed});
    if(role==='governor'){
      const g=new Steward(w,c,'earthlike');let ten=0;
      g.play(35,d=>{if(d===10) ten=g.me.credits;});
      record({seed,role,marks:g.marks,ten,end:g.me.credits,build:g.finished,tier:g.p.tier,errors:w.U.errors});
    } else {
      const h=new Hand(w,c,role,{kind:'orbital'});
      const wait=h.wait.bind(h);let hails=0,low=Infinity,dry=0;
      h.wait=(ms:number)=>{
        wait(ms);
        if(h.s){low=Math.min(low,h.s.tank);if(h.s.tank===0) dry++;}
      };
      const can=h.can.bind(h);
      h.can=(name:string,args:any={})=>{if(name==='choose' && args.choice==='pay')hails++;return can(name,args);};
      h.play(10);
      const no=Object.entries(h.no).filter(([x])=>/fuel|money|credit|cooling|price again|take most|answer the ship/i.test(x)).slice(0,6);
      record({seed,role,marks:h.marks,ten:h.me.credits,level:level(w,h.me),trips:h.trips,robbed:h.robbed,lost:h.lost,build:h.built,hulls:h.hulls,low,dry,hails,no,errors:w.U.errors});
    }
    w.db.close();
  }
}
// Matched withdrawal at a common mature base, not a new settlement.
// Production template follows step16_works_cost. Same two developed worlds
// in all runs. No absentee's work credited. No raids or free job completions.
const buildings={mine:12,factory:12,farm:12,housing:18,powerplant:2,clinic:6,park:6,precinct:6,militia:6,pharmacy:1,deep_mine:3,shield:6,geothermal:2,satellite:1,home_fleet:1};
function companyRun(seed:number,without:string[],loads=[15000,15000]){
  const {w,c}=makeWorld({seed}),b=builders(w),co=b.co(),start=w.now(),marks:any={},sent:any={};
  const station=b.St(),worlds=[b.P()];
  w.tx(()=>{
    worlds.push(w.add('planet',{...structuredClone(b.P()),id:undefined,name:'Second'} as any));
    for(const [i,p] of worlds.entries())Object.assign(p,{type:i?'super':'earthlike',tier:6,pop:500,buildings:{...buildings},queue:[],feed:!without.includes('governor'),health:82,morale:82,unrest:10,crime:10,settled_at:start,refine:{metals:100,silicates:100,volatiles:100,rares:100},stock:{}});
    for(const p of b.all){
      p.protected_until=9e15;p.xp=w.D.t.levels.rows[8].xp;
      if(without.includes(p.role)){
        w.drop('membership',membership(w,p)!.id);p.removed=true;
        if(p.ship) w.drop('ship',p.ship);
        w.drop('player',p.id);
      }
    }
    const lead=mates(w,co.id)[0];co.lead=lead.id;membership(w,lead)!.rank='officer';
    if(without.includes('governor'))for(const p of worlds){p.owner=null;p.status='caretaker';}
    if(without.includes('commander'))station.owner=null;
    else station.modules.push({id:'sa',row:'sphere_assembly'});
  });
  const actors=mates(w,co.id);
  let gate:string[]=[],step='',factor=0;
  for(let day=0;day<1250 && !co.won;day++){
    w.tx(()=>{
      for(const p of actors){p.last_seen=w.now();p.debts={};}
      co.trust=50;
      for(const p of worlds)Object.assign(p,{health:82,morale:82,unrest:10,disease:0,stock:{...p.stock,food:20000,medicine:5000}});
    });
    if(!worksOf(w,co)){
      const row=nextWorks(w,co)!;gate=wants(w,co,row).filter(x=>!x[0]).map(x=>x[1]);
      if(gate.length)break;
      doIt(w,actors[0],'works_start');step=row.id;factor=worth(w,worksOf(w,co)!);
    }
    if(!without.includes('governor'))for(const p of worlds){
      w.tx(()=>{b.gov.planet=p.id;});doIt(w,b.gov,'mix_auto');
    }
    w.tx(()=>{
      for(const [i,ship] of [b.cap,b.pir].entries()){
        const pr=worksOf(w,co);
        if(!pr||without.includes(ship.role)||!loads[i]||missing(pr)<=0)continue;
        const goods=Object.fromEntries(Object.keys(pr.needs).map(g=>[g,Math.ceil(loads[i]*Math.max(0,pr.needs[g]-(pr.got[g]??0))/missing(pr))]));
        const taken=deliver(w,pr,goods,ship);
        sent[ship.role]=(sent[ship.role]??0)+Object.values(taken).reduce((x,y)=>x+y,0);
      }
    });
    pass(w,c,DAY,12*HOUR);
    if(!worksOf(w,co))marks[step]=(w.now()-start)/DAY;
  }
  record({seed,without,loads,team:actors.map(p=>p.role),factor,marks,days:co.won?(co.won-start)/DAY:null,gate,sent,errors:w.U.errors});
  w.db.close();
}
for(const seed of seeds){
 for(const omit of [[],['captain'],['pirate'],['commander'],['governor'],['captain','pirate']])companyRun(seed,omit);
}
for(const omit of [[],['captain'],['pirate']])companyRun(5,omit,[30000,0]);
console.log('Measurements saved in '+log);
