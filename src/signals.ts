import {on,refuse} from './world.ts';
import {extraPanels} from './system.ts';
import {act,above} from './screens.ts';
import {order,shipOf,alert,clearAlert} from './people.ts';
import {slow} from './comms.ts';
import {ownPicture} from './pictures.ts';
import {caller,kindOfShip} from './faces.ts';

extraPanels.push(({w,me,art},point,n)=>{
  const t=w.get('ship',n?.id),s=shipOf(w,me),D=w.D.t.faces;
  if(!t||!s||s.moving||s.point!==point||t.id===s.id)return [];
  const other=w.get('player',t.owner);
  if(!other){
    const f=t.face??caller(w,t.id,kindOfShip(t));
    return [{k:'signal',face:art.picture({avatar:f.avatar}),name:f.name,lines:[D.lines[f.kind].first]}];
  }
  return [{k:'signal',name:other.name,face:ownPicture(w,other)??art.picture({avatar:other.avatar}),lines:[D.hail],
    actions:D.messages.map((line:string,i:number)=>act(line,'signal',{ship:t.id,i}))}];
});
order('signal',(w,me,a)=>{
  const s=shipOf(w,me),t=w.get('ship',a.ship),o=w.get('player',t?.owner),D=w.D.t.faces;
  if(!s||s.moving||!t||!o||t.moving||s.point!==t.point||me===o||!Number.isInteger(a.i)||!D.messages[a.i])refuse(D.missing);
  slow(w,me);
  if(!o.muted?.includes(me.id)){
    o.signal={by:me.id,i:a.i};o.soundNotice={key:'hail',n:(o.soundNotice?.n??0)+1};
    alert(w,o.id,me.name+' · '+D.messages[a.i],{screen:'home',key:'signal'});
  }
  return D.sent;
});
order('clear_signal',(w,me)=>{me.signal=null;clearAlert(me,'signal');});
on('battle_start',(w,{battle:b})=>{
  for(const u of b.units){
    const me=w.get('player',u.owner);if(!me)continue;
    const x=b.units.find((v:any)=>v.side!==u.side&&w.get('ship',v.ref)?.npc);
    const foe=x&&w.get('ship',x.ref);if(!foe)continue;
    foe.face??=me.onLine??caller(w,foe.id,kindOfShip(foe));
    (b.callers??={})[me.id]=foe.face;
    me.soundNotice={key:foe.face.regular?'regular':'hail',n:(me.soundNotice?.n??0)+1};
    if(foe.face.regular&&!me.onLine&&u.side===0)(me.encounters??={})[foe.face.avatar]='fight';
  }
});
above.push(({w,me,art},id)=>{
  const D=w.D.t.faces,f=w.get('battle',me.battle)?.callers?.[me.id];
  if(id==='battle'&&f)return [{k:'signal',name:f.name,face:art.picture({avatar:f.avatar}),regular:f.regular,lines:[D.attack]}];
  const other=w.get('player',me.signal?.by);
  if(!other||me.muted?.includes(other.id)||id==='event'||id==='battle')return [];
  return [{k:'signal',name:other.name,face:ownPicture(w,other)??art.picture({avatar:other.avatar}),
    lines:[D.messages[me.signal.i]],actions:[act(D.clear,'clear_signal'),act(D.mute,'mute',{id:other.id})]}];
});
