import {World,DAY,HOUR,on,onJob,refuse,type Rec} from './world.ts';
import {act,cr,type Panel} from './screens.ts';
import {order,alert,sameSide,spend} from './people.ts';
import {enlist,shootable,startFight} from './fight.ts';
import {learn} from './ship.ts';
import {openLinks,path} from './map.ts';
import {anchor,controls,storeBill,extraPanels,refresh} from './system.ts';

const yard=(w:World,b:Rec)=>w.find('installation',x=>x.base===b.id&&x.ready&&x.row==='yard')??
  b.modules?.find((m:any)=>m.row==='shipyard');
export function yardPlan(w:World,b:Rec){
  const D=w.D.t.watch,grade=Math.max(b.tier??b.level??1,b.modules?.some((m:any)=>m.row==='shipyard')?D.moduleGrade:1);
  const rows=[D,...D.growth.filter((r:any)=>r.grade<=grade)];
  return {rows,grade,limit:D.limit+rows.length-1};
}
const deployed=(w:World,id:string)=>w.where('ship',s=>s.watch===id);
order('commission_watch',(w,me,a)=>{
  const D=w.D.t.watch,b=anchor(w,a.base);
  if(!b||!b.stock||!controls(w,me,b)||!yard(w,b))refuse(D.off);
  const plan=yardPlan(w,b),row=plan.rows.find((r:any)=>r.hull===(a.hull??D.hull));
  if(!row)refuse(D.better);
  if(deployed(w,b.id).length+w.where('job',j=>j.kind==='launch_watch'&&j.base===b.id).length>=plan.limit)refuse(D.cap);
  refresh(w,b);const no=storeBill(w,b,row.cost,true);if(no)refuse(no);
  w.job('launch_watch',w.now()+row.hours*HOUR/(yard(w,b).factor??1),{base:b.id,hull:row.hull,player:me.id,title:D.build+' · '+w.D.row('ships',row.hull).name});
  return D.build+' · '+w.D.row('ships',row.hull).name;
});
onJob('launch_watch',(w,j)=>{
  const D=w.D.t.watch,b=anchor(w,j.base),me=w.get('player',j.player);
  if(!me||!b||!controls(w,me,b)||!yard(w,b))return;
  const h=w.D.row('ships',j.hull??D.hull);
  const s=w.add('ship',{watch:b.id,sponsor:me.id,owner:null,npc:'watch',guest:true,side:'watch',align:0,
    name:me.name+' · '+h.name+' '+w.U.next_id,hull:h.id,point:b.point,hp:h.hull,cargo:{},bounty:0,
    mode:'guard',alert:D.default,due:w.now()+DAY});
  w.job('watch_turn',w.now()+D.period*HOUR,{ship:s.id});
  alert(w,me.id,s.name+' · '+D.ready,{screen:'system',q:{point:b.point,base:b.id}});
});
const friendly=(w:World,me:Rec,s:Rec)=>{const p=w.get('player',s.owner);return !!p&&sameSide(w,p,me);};
order('watch_order',(w,me,a)=>{
  const D=w.D.t.watch,s=w.get('ship',a.ship),b=s&&anchor(w,s.watch);
  if(!s?.watch||!b||s.sponsor!==me.id||!controls(w,me,b)||s.battle)refuse(D.off);
  if(a.dismiss){w.drop('ship',s.id);return D.dismiss;}
  if(a.alert){
    if(!D.levels.some((x:any)=>x.id===a.alert))refuse(D.off);s.alert=a.alert;
  }else{
    if(!D.modes.includes(a.mode))refuse(D.off);
    if(a.mode==='escort'){
      const t=w.get('ship',a.target);
      if(!t||t.point!==b.point||t.moving||!friendly(w,me,t))refuse(D.off);
      s.target=t.id;
    }
    if(a.mode==='patrol'){
      const dest=openLinks(w,b.point).find(id=>w.need('point',id).n===Number(a.lane)&&me.known[id]);
      if(!dest)refuse(D.off);s.target=dest;
    }
    s.mode=a.mode;
  }
  return D.new;
});
function ready(w:World,s:Rec){
  const m=w.get('player',s.sponsor),b=anchor(w,s.watch);
  return !!(m&&b&&controls(w,m,b)&&!s.battle&&!s.unpaid&&s.hp>w.D.row('ships',s.hull).hull*w.D.t.watch.levels.find((x:any)=>x.id===s.alert).fallback);
}
function contact(w:World,s:Rec,foe:Rec){
  const D=w.D.t.watch;
  if(!ready(w,s)||!D.levels.find((x:any)=>x.id===s.alert).engage||!D.enemies.includes(foe.side)||!foe.npc||foe.docked||!shootable(w,foe))return;
  startFight(w,{point:s.point,a:[s],b:[foe],why:D.danger});
  alert(w,s.sponsor,D.danger+' '+foe.name,{screen:'system',q:{point:s.point}});
}
onJob('watch_turn',(w,j)=>{
  const s=w.get('ship',j.ship);if(!s?.watch)return;
  const D=w.D.t.watch,b=anchor(w,s.watch),me=w.get('player',s.sponsor);
  if(!s.battle&&(!me||!b||!controls(w,me,b))){w.drop('ship',s.id);if(me)alert(w,me.id,D.lost);return;}
  w.job('watch_turn',w.now()+D.period*HOUR,{ship:s.id});
  if(!me||!b)return;
  if(w.now()>=s.due){
    const wages=D.growth.find((x:any)=>x.hull===s.hull)?.upkeep??D.upkeep;
    s.due+=DAY;s.unpaid=me.credits<wages;
    if(!s.unpaid)spend(w,me,wages,D.paid);else alert(w,me.id,D.idle,{screen:'system',q:{point:b.point}});
  }
  if(s.battle)return;
  let goal=b.point;
  if(ready(w,s)){
    if(s.mode==='patrol'&&s.point===b.point)goal=s.target;
    if(s.mode==='escort'){const t=w.get('ship',s.target);if(t&&friendly(w,me,t)&&!t.moving)goal=t.point;}
    if(s.mode==='scout'){
      const exits=openLinks(w,s.point);
      goal=exits.find(id=>!me.visits?.[id])??(exits.length?w.pick(exits):b.point);
    }
  }
  s.point=path(w,s.point,goal)?.[1]??s.point;
  if(s.point===b.point&&!s.unpaid){
    const max=w.D.row('ships',s.hull).hull;s.hp=Math.min(max,s.hp+D.repair*max);
  }
  if(s.unpaid)return;
  learn(w,me,s.point);
  for(const x of w.where('ship',x=>x.point===s.point&&x.npc&&D.enemies.includes(x.side)))contact(w,s,x);
});
on('npc_arrive',(w,{point,ship})=>{
  for(const s of w.where('ship',s=>s.watch&&s.point===point))contact(w,s,ship);
});
on('battle_start',(w,{battle})=>{
  if(battle.kind!=='space')return;
  for(const s of w.where('ship',s=>s.watch&&s.point===battle.point&&ready(w,s))){
    const b=anchor(w,s.watch);
    const u=battle.units.find((u:any)=>u.side===1&&(s.mode==='escort'?u.ref===s.target:s.mode==='guard'&&u.ref===b?.id));
    if(u&&(!s.target||s.mode!=='escort'||w.get('ship',s.target)&&friendly(w,w.need('player',s.sponsor),w.need('ship',s.target))))enlist(w,battle,s,u.side,true);
  }
});
extraPanels.push(({w,me},point,n,b)=>{
  if(!b||!yard(w,b))return [];
  const D=w.D.t.watch,plan=yardPlan(w,b),panels:Panel[]=[{k:'text',title:D.name,
    lines:[D.tierLabel+' '+plan.grade+' · '+D.berths+' '+plan.limit,D.target,...D.growth.filter((r:any)=>r.grade>plan.grade).map((r:any)=>w.D.row('ships',r.hull).name+' · '+D.tierLabel+' '+r.grade)],
    actions:plan.rows.map((r:any)=>act(D.build+' · '+w.D.row('ships',r.hull).name+' · '+r.cost+' '+D.materials+' · '+Math.ceil(r.hours/(yard(w,b).factor??1))+' '+D.hoursLabel+' · '+cr(r.upkeep)+' '+D.day,'commission_watch',{base:b.id,hull:r.hull}))}];
  const lanes=openLinks(w,point).filter(id=>me.known[id]).map(id=>w.need('point',id));
  for(const s of deployed(w,b.id).filter(x=>x.sponsor===me.id)){
    const send=(label:string,args:any)=>act(label,'watch_order',{ship:s.id,...args});
    panels.push({k:'text',title:s.name+' · '+D[s.mode],lines:[s.unpaid?D.idle:w.need('point',s.point).name,D.alert+' · '+D.levels.find((x:any)=>x.id===s.alert).label],
      actions:[send(D.guard,{mode:'guard'}),send(D.scout,{mode:'scout'}),
      ...lanes.map(l=>send(D.patrol+' · '+l.name,{mode:'patrol',lane:l.n})),
      ...w.where('ship',t=>t.point===point&&!t.moving&&friendly(w,me,t)).map(t=>send(D.escort+' · '+t.name,{mode:'escort',target:t.id})),
      ...D.levels.map((l:any)=>send(l.label,{alert:l.id})),{...send(D.dismiss,{dismiss:true}),confirm:D.dismiss+'?'}]});
  }
  return panels;
});
