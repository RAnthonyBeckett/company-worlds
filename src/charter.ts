import {World,refuse,type Rec} from './world.ts';
import {level,company,order,shipOf,spend,whereIs} from './people.ts';
import {act,go,cr,homePanels,type Panel} from './screens.ts';
import {extraPanels,bases,controls,refresh,storeBill,local} from './system.ts';
import {mustBeFree,takeCargo} from './ship.ts';
import {colonize} from './planet.ts';
import {makeStation,buoyAt} from './station.ts';

const worlds=(w:World,id:string)=>w.where('planet',p=>p.point===id&&p.status!=='ruin');
const main=(w:World,id:string)=>w.find('station',p=>p.point===id&&!p.satellite_of);
const stop=(w:World,id:string)=>main(w,id)??buoyAt(w,id);
export function heldSystem(w:World,me:Rec,id:string){
  return controls(w,me,stop(w,id))&&worlds(w,id).every(p=>controls(w,me,p));
}
export function price(w:World,me:Rec,kind:string){
  const D=w.D.t.charter;
  const units=Math.ceil(D[kind]*(kind==='supply'||me.seat==='ship'?1:D.discount));
  const bill=w.D.bill(units);
  const fee=Math.ceil(Object.entries(bill).reduce((n,[g,v])=>n+w.D.good(g).price*v,0)*D.freight);
  return {units,bill,fee};
}
function reason(w:World,me:Rec,point:string,kind:string,p?:Rec){
  const D=w.D.t.charter,home=stop(w,point);
  if(!local(w,me,point)||w.need('point',point).kind!=='system'||point===w.U.earth)return D.off;
  if(level(w,me)<D.minimumLevel[me.role])return D.opening+' '+D.minimumLevel[me.role];
  if(home&&!controls(w,me,home))return D.taken;
  if(kind==='station'){
    if(main(w,point)||worlds(w,point).some(x=>x.status!=='free'&&!controls(w,me,x)||w.find('invite_code',i=>!i.used&&i.place===x.id)))return D.taken;
  }else{
    if(!p||p.point!==point||p.status!=='free'||w.find('invite_code',i=>!i.used&&i.place===p.id))return D.taken;
    if(!home&&worlds(w,point).some(x=>controls(w,me,x)))return D.need;
  }
}
order('charter',(w,me,a)=>{
  const D=w.D.t.charter,kind=a.kind;
  if(!['station','settlement','supply'].includes(kind))refuse(D.off);
  const away=!!a.expedition;
  if(away&&level(w,me)<D.minimumLevel[me.role])refuse(D.opening+' '+D.minimumLevel[me.role]);
  if(away&&(me.seat==='ship'||kind!=='station'||!a.delivered||!bases(w,me,whereIs(w,me)).length))refuse(D.off);
  const point=away?w.find('point',x=>!x.hidden&&x.kind==='system'&&x.id!==w.U.earth&&!stop(w,x.id)&&worlds(w,x.id).length&&worlds(w,x.id).every(p=>p.status==='free'&&!w.find('invite_code',i=>!i.used&&i.place===p.id)))?.id:a.point;
  if(!point)refuse(D.remoteFail);
  const b=bases(w,me,point).find(x=>x.id===a.base),p=w.get('planet',a.site);
  const s=shipOf(w,me);
  if(!away&&kind!=='supply'){const no=reason(w,me,point,kind,p);if(no)refuse(no);}
  const {bill,fee,units}=price(w,me,kind);
  if(kind==='supply'){
    if(!b||!b.stock)refuse(D.off);
    refresh(w,b);spend(w,me,fee,D.order);
    for(const [g,n] of Object.entries(bill))b.stock[g]=(b.stock[g]??0)+n;
    return D.hire;
  }
  if(s&&s.point===point)mustBeFree(w,s);
  if(a.delivered)spend(w,me,fee,D.hire);
  else if(b?.stock){refresh(w,b);const no=storeBill(w,b,units,true);if(no)refuse(no);}
  else {
    if(!s||s.point!==point)refuse(D.off);
    for(const [g,n] of Object.entries(bill)){
      if((s.cargo[g]??0)<n)refuse(w.D.t.system.short+' '+w.D.good(g).name);
      takeCargo(s,g,n);
    }
  }
  const cid=company(w,me)?.id??null;
  let built;
  if(kind==='station'){
    const below=worlds(w,point).find(x=>controls(w,me,x))??worlds(w,point)[0];
    built=makeStation(w,{point,name:w.need('point',point).name+' '+D.name,orbits:below?.id??null,company:cid,owner:null,sponsor:me.id,origin:'founded_by_player'});
    built.stock=w.D.bill(Math.floor(units*D.stationStock));
  }else{
    built=colonize(w,p!,{status:'caretaker',company:cid,gov:'independent',origin:'founded_by_player'});
    built.sponsor=me.id;built.caretaker=main(w,point)?.id??null;
  }
  me.known[point]=1;
  return {open:'system',q:{point,site:built.id,base:built.id},msg:kind==='station'?D.newStation:D.newWorld};
});
extraPanels.push(({w,me},point,n,b)=>{
  const D=w.D.t.charter,all=worlds(w,point),actions:any[]=[],lines:string[]=[];
  const offer=(kind:string,label:string)=>{
    const no=reason(w,me,point,kind,w.get('planet',n?.id));
    if(no){if(!lines.includes(no)&&no!==D.off)lines.push(no);return;}
    const {units,fee}=price(w,me,kind),args={point,kind,site:n?.id,base:b?.id};
    actions.push(act(label+' · '+units+' '+D.material,'charter',args),
      act(label+' · '+D.hire+' '+cr(fee),'charter',{...args,delivered:true}));
  };
  if(n?.free){offer('settlement',D.claim);lines.push(D.contract);}
  else if(all.some(x=>x.status==='free'))lines.push(D.land);
  if(!main(w,point))offer('station',D.start);
  if(b?.stock){
    lines.push(D.supplyLine+' · '+Object.keys(w.D.bill(1)).map(g=>w.D.good(g).name+' '+Math.floor(b.stock[g]??0)).join(' · '));
    actions.push(act(D.order+' · '+cr(price(w,me,'supply').fee),'charter',{point,kind:'supply',base:b.id}));
  }
  if(me.ship)actions.push(go(D.raid,'raid'));
  if(me.seat!=='ship'&&whereIs(w,me)===point)actions.push(act(D.remote+' · '+cr(price(w,me,'station').fee),'charter',{expedition:true,kind:'station',delivered:true}));
  return [{k:'text',title:(heldSystem(w,me,point)?D.full:D.part)+' · '+all.filter(x=>controls(w,me,x)).length+'/'+all.length,lines,actions}];
});
homePanels.push(({w,me})=>{
  const ids=new Set([...w.all('station'),...w.all('planet')].filter(x=>controls(w,me,x)&&x.point!==whereIs(w,me)).map(x=>x.point));
  return ids.size?[{k:'text',title:w.D.t.charter.part,lines:[],actions:[...ids].map(point=>go(w.need('point',point).name,'system',{point}))}]:[];
});
