// Standalone measurements. Run with node tests/astra_math.ts. No save files.
import {makeWorld,pass,builders,doIt} from './util.ts';
import {Hand} from './crew.ts';
import {Steward} from './steward.ts';
import {DAY,HOUR,MIN} from '../src/world.ts';
import {membership,level,mates} from '../src/people.ts';
import {worksOf,nextWorks,wants} from '../src/sphere.ts';
import {deliver,missing,worth} from '../src/project.ts';
import {writeFileSync,appendFileSync,mkdirSync} from 'node:fs';
const control=process.argv.includes('--control');
const log=control?'.astra_tmp/held-back.jsonl':'.astra_tmp/contested.jsonl';
mkdirSync('.astra_tmp',{recursive:true});writeFileSync(log,'');
function record(x:any){appendFileSync(log,JSON.stringify(x)+'\n');}
const seeds=process.argv.includes("--pilot")?[5]:[5,7,11,17];
import {on} from '../src/world.ts';
import {person} from './util.ts';
import {addCargo,learn} from '../src/ship.ts';
const counts=new WeakMap<any,any>();
on('siege_start',(w,{place})=>{const a=counts.get(w);if(a&&place.company===a.cid)a.attacks++;});
on('raided',(w,{defendingCompany})=>{const a=counts.get(w);if(a&&defendingCompany===a.cid)a.sacked++;});
// A staged weekly shipment. The rival consents to surrender. Only real
// cargo transferred by the round and landed through the desk is credited.
function convoy(w:any,b:any,enemy:any,stats:any,station:any){
 const me=b.pir,s=w.get('ship',me.ship),x=w.get('ship',enemy.ship);
 if(!s||!x||s.battle||x.battle||s.busy||x.busy||station.battle)return;
 const pr=worksOf(w,b.co());if(!pr||missing(pr)<=0)return;
 const good=Object.keys(pr.needs).sort((a,c)=>pr.needs[c]-pr.got[c]-(pr.needs[a]-pr.got[a]))[0];
 w.tx(()=>{
   for(const ship of [s,x])Object.assign(ship,{point:station.point,docked:null,hull:'heavy_freighter',hp:w.D.row('ships','heavy_freighter').hull,cargo:{},stolen:{},cost:{}});
   learn(w,enemy,station.point);addCargo(x,good,w.D.row('ships',x.hull).hold,0);
 });
 doIt(w,me,'attack',{ship:x.id});doIt(w,me,'fight',{posture:'evade'});doIt(w,enemy,'fight',{special:'surrender'});
 const q=s.stolen[good]??0;if(!q||s.battle)return;
 doIt(w,me,'dock',{at:station.id});if(s.docked!==station.id)return;
 doIt(w,me,'prize');stats.hits++;stats.landed+=q;
 if(control)return;
 w.tx(()=>{const a=deliver(w,pr,station.stock,me,{[good]:q});stats.used+=a[good]??0;});
}
// Matched withdrawal at a common mature base, not a new settlement.
// Production template follows step16_works_cost. Same two developed worlds
// in all runs. No absentee's work credited. Active raids and real cargo seizures.
const buildings={mine:12,factory:12,farm:12,housing:18,powerplant:2,clinic:6,park:6,precinct:6,militia:6,pharmacy:1,deep_mine:3,shield:6,geothermal:2,satellite:1,home_fleet:1};
function companyRun(seed:number,without:string[],loads=[15000,15000]){
  const {w,c}=makeWorld({seed}),b=builders(w),co=b.co(),start=w.now(),marks:any={},sent:any={};
  const station=b.St(),worlds=[b.P()];
  w.tx(()=>{
    worlds.push(w.add('planet',{...structuredClone(b.P()),id:undefined,name:'Second'} as any));
    for(const [i,p] of worlds.entries())Object.assign(p,{type:i?'super':'earthlike',tier:6,pop:500,buildings:{...buildings},queue:[],feed:!without.includes('governor'),health:82,morale:82,unrest:10,crime:10,settled_at:start,refine:{metals:100,silicates:100,volatiles:100,rares:100},stock:{}});
    for(const p of b.all){
      p.protected_until=0;p.xp=w.D.t.levels.rows[8].xp;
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
  const enemy=person(w,'captain');doIt(w,enemy,'found_company',{name:'Opposition'});
  w.tx(()=>{enemy.protected_until=0;});
  const stats={cid:co.id,attacks:0,sacked:0,hits:0,landed:0,used:0};
  counts.set(w,stats);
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
    if(day%7===0&&!without.includes('pirate'))convoy(w,b,enemy,stats,station.owner?station:worlds[0]);
    pass(w,c,DAY,12*HOUR);
    if(!worksOf(w,co))marks[step]=(w.now()-start)/DAY;
  }
  record({stats,seed,without,loads,team:actors.map(p=>p.role),factor,marks,days:co.won?(co.won-start)/DAY:null,gate,sent,errors:w.U.errors});
  w.db.close();
}
for(const seed of seeds){
 for(const omit of control?[[]]:[[],['captain'],['pirate'],['commander'],['governor'],['captain','pirate']])companyRun(seed,omit);
}
if(!control&&!process.argv.includes("--pilot"))for(const omit of [[],['captain'],['pirate']])companyRun(5,omit,[30000,0]);
console.log('Measurements saved in '+log);
