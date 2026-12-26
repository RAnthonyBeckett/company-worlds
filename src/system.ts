import {World, HOUR, on, onJob, refuse, type Rec} from './world.ts';
import {act,go,screen,when,until,type Panel,type Ctx} from './screens.ts';
import {order,company,shipOf,whereIs,alert} from './people.ts';
import {placesAt,visible} from './map.ts';
import {observe} from './observations.ts';
import {canDock} from './ship.ts';
import {settle} from './planet.ts';
import {settleStation} from './station.ts';

export function controls(w:World,me:Rec,p?:Rec){
  return !!p && (p.owner===me.id||p.sponsor===me.id||p.player===me.id||!!p.company&&p.company===company(w,me)?.id);
}
export function bases(w:World,me:Rec,point:string){
  return [...placesAt(w,point),...w.where('buoy',b=>!b.secret&&b.point===point)]
    .filter(p=>controls(w,me,p)&&p.status!=='ruin');
}
export function local(w:World,me:Rec,point:string){
  return visible(w,point)&&((whereIs(w,me)===point&&!shipOf(w,me)?.moving&&!!(me.ship||me.planet||me.station))||bases(w,me,point).length>0);
}
export const anchor=(w:World,id:string)=>w.get('station',id)??w.get('planet',id)??w.get('buoy',id);
export function storeBill(w:World,p:Rec,cost:number,pay=false){
  const bill=w.D.bill(cost);
  for(const [g,n] of Object.entries(bill)) if((p.stock?.[g]??0)<n) return w.D.t.system.short+' '+w.D.good(g).name+' · '+n;
  if(pay) for(const [g,n] of Object.entries(bill)) p.stock[g]-=n;
}
export function refresh(w:World,p:Rec){
  if(p.modules) settleStation(w,p);else if(p.settled_at) settle(w,p);
}
const works=(w:World,p:Rec)=>w.where('installation',i=>i.base===p.id);
function check(w:World,me:Rec,b:Rec|undefined,r:Rec,n:any){
  const D=w.D.t.system;
  if(!b?.stock) return D.base;
  if(!r.sites.includes(n.kind)) return D.siteHelp[r.id]??D.wrong;
  const p=anchor(w,n.id);
  if(p&&!p.stock)return D.noStore;
  if(p&&!controls(w,me,p)) return D.other;
  if(!p&&n.ore&&w.find('planet',x=>x.claims?.some((z:any)=>z.id===n.id)&&!controls(w,me,x))) return D.other;
  if(n.kind==='moon'&&!w.find('planet',x=>x.point===b.point&&x.id===n.parentId&&controls(w,me,x))) return D.other;
  const list=works(w,b);
  for(const id of r.needs??[]) if(!list.some(i=>i.row===id&&i.ready)) return D.need+' · '+w.D.row('system',id).name;
  if(w.find('installation',i=>i.point===b.point&&i.row===r.id&&i.site===n.id)||
    list.some(i=>i.row===r.id&&!['turret','sensor'].includes(i.row))) return D.busy;
  return storeBill(w,b,r.cost);
}
const boosted=(n:any)=>!!(n.rich||n.hub||n.kind==='station');
order('site_build',(w,me,a)=>{
  const D=w.D.t.system, b=bases(w,me,a.point).find(p=>p.id===a.base)??refuse(D.base);
  const n=observe(w,b.point).find(x=>x.id===a.site)??refuse(D.wrong);
  const r=D.byId.get(a.row)??refuse(D.wrong);
  refresh(w,b);const no=check(w,me,b,r,n);if(no) refuse(no);
  storeBill(w,b,r.cost,true);
  const mine=works(w,b).find(i=>i.row==='mine');
  const ends=w.now()+r.hours*HOUR;
  const i=w.add('installation',{point:b.point,base:b.id,site:n.id,row:r.id,ends,ore:n.ore,
    source:r.id==='haul'?mine!.site:undefined,factor:boosted(n)?D.bonus_factor:1,name:n.name,route:r.id==='haul'?mine!.name+' → '+n.name:undefined});
  w.job('site',ends,{installation:i.id,title:r.name+' · '+n.name,player:me.id});
  return {open:'system',q:{point:b.point,base:b.id,site:n.id},msg:D.under+' · '+r.name};
});
onJob('site',(w,j)=>{
  const i=w.get('installation',j.installation);if(!i)return;
  const b=anchor(w,i.base),D=w.D.t.system;
  if(!b||b.status==='ruin')return w.drop('installation',i.id);
  i.ready=true;
  alert(w,j.player,w.D.row('system',i.row).name+' '+D.ready,{screen:'system',q:{point:b.point}});
  if(i.row==='haul')w.job('haul_shift',w.now()+D.shift_hours*HOUR,{installation:i.id});
});
onJob('haul_shift',(w,j)=>{
  const i=w.get('installation',j.installation);if(!i)return;
  const b=anchor(w,i.base),dest=anchor(w,i.site),D=w.D.t.system;
  if(!b||!dest?.stock||b.status==='ruin'||dest.status==='ruin')return;
  const mine=works(w,b).find(x=>x.row==='mine'&&x.ready);
  const owner=w.get('player',b.owner??b.sponsor??b.player);
  if(mine&&(b.id===dest.id||owner&&controls(w,owner,dest))){
    refresh(w,dest);
    const g=mine.ore;
    dest.stock[g]=(dest.stock[g]??0)+Math.floor(D.load*mine.factor*i.factor);
  }
  w.job('haul_shift',w.now()+D.shift_hours*HOUR,{installation:i.id});
});
on('arrive',(w,{ship,point})=>{
  const from=w.get('point',ship.fromPoint);if(!from||from.hidden)return;
  for(const i of w.where('installation',x=>x.ready&&x.point===point&&x.row==='sensor'&&x.site==='lane'+from.n)){
    const b=anchor(w,i.base),who=b?.owner??b?.sponsor??b?.player;
    if(who&&who!==ship.owner)alert(w,who,[w.D.t.system.watch,ship.name,i.factor>1?w.D.row('ships',ship.hull).name:''].filter(Boolean).join(' · '),{screen:'system',q:{point}});
  }
});
on('place_lost',(w,{place})=>{
  const lost=new Set(w.where('installation',x=>x.base===place.id||x.site===place.id).map(x=>x.id));
  for(const x of w.where('installation',x=>x.source===place.id))lost.add(x.id);
  for(const id of lost)w.drop('installation',id);
  for(const j of w.where('job',j=>lost.has(j.installation)||j.kind==='launch_watch'&&j.base===place.id))w.drop('job',j.id);
  for(const g of w.where('gear_item',g=>g.locker&&g.place===place.id))w.drop('gear_item',g.id);
});
export const extraPanels:((c:Ctx,point:string,n:any,b?:Rec)=>Panel[])[]=[];
screen('system',c=>{
  const {w,me,q}=c,D=w.D.t.system,point=q.point??whereIs(w,me),own=me.visits?.[point],copy=company(w,me)?.reports?.[point],v=copy?.t>(own?.t??0)?copy:own;
  const live=local(w,me,point);
  if(!visible(w,point)||!live&&!v)return {panels:[{k:'text',lines:[D.unknown]}]};
  const raw=live?observe(w,point):v.board??v.places.map((x:any)=>({...x,works:[],owner:D.last}));
  const nodes=raw.map((x:any)=>({...x,owner:x.kind==='ship'&&Object.hasOwn(D.holders,x.owner)?D.holders[x.owner]:x.owner,
    detail:x.kind==='station'&&Object.hasOwn(D.holders,x.detail)?D.holders[x.detail]:x.detail}));
  const bb=live?bases(w,me,point):[],b=bb.find(x=>x.id===q.base)??bb[0];
  const r=live?D.byId.get(q.row):null,n=nodes.find((x:any)=>x.id===q.site)??nodes[0];
  const link=(more:any)=>({point,base:b?.id,...more});
  const panels:Panel[]=[{k:'stats',items:[[live?D.live:v?.copied?w.D.t.prize.copy:D.last,live?D.title:v.t?when(v.t):D.unknown]],
    actions:bb.length>1?bb.map(x=>go((x===b?'✓ ':'')+(x.name??D.buoy),'system',link({base:x.id}))):[]}];
  if(b) panels.push({k:'text',title:b.name??D.buoy,lines:r?[r.tip]:[],actions:[
    go(D.inspect,'system',link({})),...D.rows.map((x:any)=>go((r===x?'✓ ':'')+x.name+' · '+x.cost,'system',link({row:x.id})))]});
  if(n){
    const actions:any[]=[];
    if(r&&b&&!check(w,me,b,r,n))actions.push(act(D.place+' '+r.name+' · '+r.cost,'site_build',link({site:n.id,row:r.id}),{kind:'primary'}));
    if(live&&!r){
      const target=me.planet===n.id?'industry':me.station===n.id?'modules':me.ship===n.id?'ship':me.ship?(n.kind==='ship'?'raid':'scan'):null;
      const dock=w.get('station',n.id)??w.get('planet',n.id),s=shipOf(w,me);
      if(dock&&canDock(dock)&&s?.point===point&&!s.moving&&s.docked!==n.id)actions.push(act(D.dock,'dock',{at:n.id}));
      if(target)actions.push(go(w.D.row('screens',target).name,target));
    }
    panels.push({k:'stats',title:n.name,items:[[D.heldBy,n.owner],[D.type,n.detail??D.kinds[n.kind]],
      ...(n.parent?[[D.parent,n.parent]]:[]),...(n.ore?[[D.ore,w.D.good(n.ore).name]]:[]),
      ...(r?[[D.fit,check(w,me,b,r,n)??(boosted(n)?D.bonus:D.normal)]]:[]),
      ...n.works.map((x:any)=>[x.name,x.until?until(x.until):x.route??'✓'])],actions});
  }
  panels.push({k:'system',live,title:D.title,legend:D.legend,nodes:nodes.map((x:any)=>{
    const no=r?check(w,me,b,r,x):null,state=!r?'':no?'no':boosted(x)?'bonus':'normal';
    return {...x,type:D.kinds[x.kind],selected:n===x,state,reason:no?D.no+' · '+no:D[state],q:link({site:x.id,row:r?.id})};
  })});
  if(live&&!r)for(const f of extraPanels)panels.push(...f(c,point,n,b));
  return {title:w.need('point',point).name+' · '+D.title,panels};
});
