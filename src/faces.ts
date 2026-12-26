import {type World,type Rec} from './world.ts';
// Stable per contact without consuming the simulation's traffic random stream.
export function caller(w:World,id:string,kind:string){
  const D=w.D.t.faces;
  let h=0;for(const c of id)h=(Math.imul(h,31)+c.charCodeAt(0))>>>0;
  h=Math.imul(h^(h>>>16),2654435761)>>>0;
  if(h/2**32<D.regular_share)return {...D.regulars[kind],regular:true,kind};
  const pool=w.D.t.roles.avatars.filter((x:any)=>!x.npcOnly);
  return {kind,name:D.strangers[kind],avatar:pool[h%pool.length].id,regular:false};
}
export const kindOfShip=(s:Rec)=>s.side==='republic'?'inspection':['wanted','dark'].includes(s.side)?'hail':'trade';
export function meet(w:World,me:Rec,c:Rec){
  const D=w.D.t.faces,f=c.face=caller(w,c.id,c.row),memory=f.regular&&me.encounters?.[f.avatar];
  c.line=D.lines[c.row][memory]??D.lines[c.row].first;
  c.rate=D.rates[memory]??1;
}
export function rememberReply(me:Rec,c:Rec,reply:string){
  if(c.face?.regular)(me.encounters??={})[c.face.avatar]=reply;
}
export function replies(w:World,c:Rec){
  const choices=w.D.row('events',c.row).choices;
  if(!c.rate||c.rate===1)return choices;
  return choices.map((x:any)=>{
    if(x.fx?.toll)return {...x,fx:{...x.fx,toll:x.fx.toll*c.rate,minimum:Math.round(w.D.t.faces.toll*c.rate)}};
    if(x.id!=='bribe')return x;
    const credits=Math.round(x.need.credits*c.rate);
    return {...x,need:{credits},odds:x.odds.map((o:any)=>({...o,fx:{...o.fx,credits:-credits}}))};
  });
}
