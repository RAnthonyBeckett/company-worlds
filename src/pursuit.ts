import { World, on, onJob, refuse, type Rec } from './world.ts';
import { alert, clearAlert, shipOf } from './people.ts';
import { plan, shipStats, defaultDock, jump, finishArrival } from './ship.ts';
import { fleet, startFight } from './fight.ts';

const held = (p:Rec) => p.gov==='republic' && p.status!=='free';
export const refuge = (w:World,id:string) => id===w.U.earth || !!w.find('planet',p=>p.point===id && held(p));

function finish(w:World,s:Rec,msg?:string) {
  const tail=w.get('ship',s.chase);
  if(tail && !tail.battle) w.drop('ship',tail.id);
  if(s.shot) w.drop('job',s.shot);
  s.chase=null;s.shot=null;
  const me=w.get('player',s.owner);
  if(me) clearAlert(me,'chase');
  if(msg) alert(w,s.owner,msg,{screen:'map'});
}
function wait(w:World,s:Rec) {
  const R=w.D.t.pursuit;
  s.cool_until=Math.max(s.cool_until??0,w.now()+w.D.rules.travel.cooldown_hot_seconds*1000);
  s.shot=w.job('chase',Math.min(s.cool_until,w.now()+R.interval_seconds*1000),{ship:s.id,player:s.owner,title:R.wait}).id;
  alert(w,s.owner,R.wait,{screen:'map',kind:'warn',key:'chase',ends_at:s.cool_until});
}
function intercept(w:World,s:Rec,tail:Rec) {
  s.trip=null;
  startFight(w,{point:s.point,a:[tail],b:[s],why:w.D.t.pursuit.intercept});
  finish(w,s);
}
onJob('chase',(w,j)=>{
  const s=w.get('ship',j.ship);
  if(!s || s.shot!==j.id) return;
  const tail=w.get('ship',s.chase), R=w.D.t.pursuit;
  if(!s.trip || s.battle) return finish(w,s);
  if(!tail || tail.battle) { finish(w,s,R.covered); return finishArrival(w,s); }
  if(w.now()>=s.cool_until) {
    s.shot=null;
    if(s.tank<shipStats(w,s).fuel) return intercept(w,s,tail);
    return jump(w,s,0);
  }
  const max=shipStats(w,s).shield, charge=max*s.parts.shields/100;
  const spent=Math.min(charge,R.damage);
  if(max) s.parts.shields=(charge-spent)*100/max;
  s.hp-=R.damage-spent;
  if(s.hp<=0) {
    finish(w,s);
    return w.emit('lose_ship',{player:w.need('player',s.owner),ship:s,why:R.lost});
  }
  alert(w,s.owner,spent>=R.damage?R.absorbed:R.hit,{screen:'map',kind:'warn',key:'shot'});
  s.shot=w.job('chase',Math.min(s.cool_until,w.now()+R.interval_seconds*1000),{ship:s.id,player:s.owner,title:R.wait}).id;
});
function escapeRoute(w:World,me:Rec,s:Rec,c:Rec) {
  const R=w.D.t.pursuit;
  const route=c.course?.path.slice(c.course.i) ?? [s.point], from=route.at(-1);
  if(!route.slice(1).some((id:string)=>refuge(w,id))){
    const exits=w.where('point',p=>!p.hidden && me.known[p.id] && p.id!==from && refuge(w,p.id))
      .flatMap(p=>{try{return [plan(w,me,p.id,'fastest',from)];}catch{return [];}}).sort((a,b)=>a.length-b.length);
    if(!exits.length) refuse(R.blocked);
    route.push(...exits[0].slice(1));
  }
  return route;
}
export function runRisk(w:World,me:Rec,c:Rec){
  const R=w.D.t.pursuit,s=shipOf(w,me);
  if(!s) return R.blocked;
  const st=shipStats(w,s);
  if(s.tank<st.fuel) return R.empty;
  let route;
  try {route=escapeRoute(w,me,s,c);} catch {return R.blocked;}
  const n=route.findIndex((id:string,i:number)=>i>0 && refuge(w,id));
  const hot=w.D.rules.travel.cooldown_hot_seconds;
  const shots=(seconds:number)=>Math.max(0,Math.ceil(seconds/R.interval_seconds)-1);
  const damage=R.damage*(shots(Math.max(hot,(s.cool_until-w.now())/1000))+(n-1)*shots(hot));
  const loss=damage-st.shield*s.parts.shields/100;
  return (loss<=0?R.light:loss>=s.hp?R.fatal:loss>=s.hp*R.heavy_share?R.heavy:R.scuff)
    +(n*st.fuel>s.tank?' '+R.short:'');
}
export function resolveHail(w:World,me:Rec,c:Rec,run:boolean) {
  const s=shipOf(w,me);
  if(!s || s.battle || (c.ship && c.ship!==s.id)) return;
  s.hail=null;
  if(!run) {
    if(c.course) { s.trip=c.course; finishArrival(w,s); }
    return;
  }
  const R=w.D.t.pursuit;
  if(s.tank<shipStats(w,s).fuel) refuse(R.empty);
  const route=escapeRoute(w,me,s,c);
  const end=route.length-1;
  const dock=c.course && route[end]===c.course.path.at(-1)?c.course.dock[c.course.path.length-1]:undefined;
  s.docked=null;
  s.trip={path:route,i:0,dock:{[end]:dock??defaultDock(w,route[end])}};
  const tail=fleet(w,'dark',s.point,1,s.hull,R.name)[0];
  const k=w.D.t.factions.npc_ships.find((r:Rec)=>r.id==='raider');
  Object.assign(tail,{side:k.side,align:k.align,bounty:k.bounty});
  s.chase=tail.id;
  wait(w,s);
}
on('arrive',(w,{ship:s,point})=>{
  if(!s.chase) return;
  const tail=w.get('ship',s.chase),R=w.D.t.pursuit;
  if(!tail || tail.battle || s.battle) return finish(w,s);
  if(refuge(w,point)) return finish(w,s,R.safe);
  tail.point=point;
  w.emit('npc_arrive',{ship:tail,point});
  if(tail.battle) return finish(w,s,R.covered);
  if(!s.trip || s.trip.i>=s.trip.path.length-1) return intercept(w,s,tail);
  wait(w,s);
});
// A separate encounter supersedes the unfinished hail or chase.
on('battle_start',(w,{battle})=>{
  for(const u of battle.units){
    const s=w.get('ship',u.ref);
    if(!s?.owner) continue;
    if(s.chase) finish(w,s);
    if(s.hail){
      w.drop('event_card',s.hail);
      clearAlert(w.need('player',s.owner),s.hail);
      s.hail=null;
    }
  }
});
on('lose_ship',(w,{player,ship})=>{
  if(ship.chase) finish(w,ship);
  if(ship.hail){w.drop('event_card',ship.hail);clearAlert(player,ship.hail);}
});
