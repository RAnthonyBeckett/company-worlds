import {on,refuse} from './world.ts';
import {order,company,alertCompany,shipOf,protectedNow} from './people.ts';
import {mine,mustBeFree,takeCargo} from './ship.ts';
import {visible} from './map.ts';
import {anchor,extraPanels,refresh} from './system.ts';
import {act,go} from './screens.ts';
import {shootable} from './fight.ts';

on('looted',(w,{player:me,from})=>{
  const co=company(w,me),other=w.get('player',from.owner),rival=company(w,other);
  if(me.role!=='pirate'||!co||!other||!rival||co===rival||protectedNow(w,other))return;
  const files=co.reports??={};let added=0;
  for(const [id,x] of Object.entries(other.visits??{}) as [string,any][]){
    if(!visible(w,id)||!x.t||files[id]?.t>=x.t)continue;
    const {t,places,rock,wrecks,board}=x;
    files[id]=structuredClone({t,places,rock,wrecks,board,copied:true});added++;
  }
  if(added)alertCompany(w,co.id,w.D.t.prize.intel,{screen:'logbook'});
});
order('prize',(w,me,a)=>{
  const co=company(w,me),s=mine(w,me),p=anchor(w,s.docked),D=w.D.t.prize;
  mustBeFree(w,s);
  if(!co||!p||!p.stock||p.point!==s.point||p.company!==co.id)refuse(D.dock);
  if(a.item){
    const g=w.get('gear_item',a.item);
    if(!g||g.locker!==co.id||g.place!==p.id||g.owner)refuse(D.no);
    g.owner=me.id;g.locker=null;g.place=null;return D.done;
  }
  if(me.role!=='pirate')refuse(D.no);
  refresh(w,p);let count=0;
  for(const g of Object.keys(s.stolen)){
    const q=Math.min(s.stolen[g],s.cargo[g]??0);if(!q)continue;
    takeCargo(s,g,q);delete s.stolen[g];p.stock[g]=(p.stock[g]??0)+q;count+=q;
  }
  for(const g of w.where('gear_item',x=>x.owner===me.id&&!x.ship&&x.from==='stolen')){
    g.owner=null;g.locker=co.id;g.place=p.id;count++;
  }
  if(!count)refuse(D.none);
  return D.done;
});
extraPanels.push(({w,me},point,n)=>{
  const s=shipOf(w,me),co=company(w,me),D=w.D.t.prize;
  if(!s||!co||s.moving||s.point!==point)return [];
  const p=anchor(w,s.docked),actions:any[]=[],pirate=me.role==='pirate';
  const x=w.get('ship',n?.id),other=w.get('player',x?.owner);
  if(pirate&&other&&company(w,other)&&company(w,other)!==co&&!protectedNow(w,other)&&shootable(w,x!))
    actions.push(act(D.strike,'attack',{ship:x!.id},{kind:'danger',confirm:D.warning}));
  if(p?.company===co.id){
    if(pirate)actions.push(act(D.turn,'prize'));
    for(const i of w.where('gear_item',g=>g.locker===co.id&&g.place===p.id))
      actions.push(act(D.claim+' · '+w.D.row('gear',i.row).name,'prize',{item:i.id}));
  }
  return pirate||actions.length?[{k:'text',title:D.name,lines:pirate?[D.help]:[],actions}]:[];
});
