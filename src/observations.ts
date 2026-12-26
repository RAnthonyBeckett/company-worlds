import type {World,Rec} from './world.ts';
import {openLinks,placesAt} from './map.ts';

// Plain observations only. Keep no references to mutable live records.
export function observe(w:World,point:string){
  const pt=w.need('point',point), D=w.D.t.system, T=w.D.t.bodies;
  const holder=(x:any)=>w.get('company',x?.company)?.name??w.get('player',x?.owner??x?.player??x?.sponsor)?.name
    ??(x?.npc||x?.status==='npc'?D.holders[x.gov??x.kind]??D.public:D.empty);
  const nodes:any[]=[], places=placesAt(w,point);
  const add=(id:string,kind:string,name:string,owner:string,more:any={})=>{
    nodes.push({id,kind,name,owner,...more,works:w.where('installation',i=>i.point===point&&i.site===id)
      .map(i=>({row:i.row,source:i.source??(i.row==='haul'?w.find('installation',m=>m.row==='mine'&&m.base===i.base)?.site:undefined),name:w.D.row('system',i.row).name,until:i.ready?null:i.ends,route:i.route}))});
  };
  add(point,pt.star?'star':'deep',T.stars.find((x:any)=>x.id===pt.star)?.name??D.home,D.public);
  for(const p of places){
    const world=!!w.get('planet',p.id), type=world?w.D.row('planet_types',p.type):null;
    const ore=type?Object.keys(type.out).filter(x=>x!=='food').sort((a,b)=>type.out[b]-type.out[a])[0]:null;
    add(p.id,world?'planet':'station',p.name,holder(p),{detail:type?.name??D.holders[p.kind]??D.kinds.station,ore,rich:ore&&type.out[ore]>=D.rich,free:p.status==='free'});
  }
  for(const b of pt.bodies){
    const claim=places.find(x=>x.claims?.some((c:any)=>c.id===b.id));
    const ore=Object.keys([...T.asteroids,...T.giants].find(x=>x.id===b.cls)?.yield??{})[0]??D.default_ore;
    add(b.id,b.kind,b.name,holder(claim),{ore,rich:b.rich>=D.rich,parentId:b.of,parent:places.find(p=>p.id===b.of)?.name});
  }
  for(const b of w.where('buoy',b=>b.point===point&&!b.secret)) add(b.id,'buoy',D.buoy,holder(b));
  for(const id of openLinks(w,point)){
    const n=w.need('point',id).n;
    add('lane'+n,'lane',D.lane+' '+n,D.public,{hub:openLinks(w,id).length>=D.hub_links});
  }
  for(const s of w.where('ship',s=>s.point===point&&!s.moving))
    add(s.id,'ship',s.name,holder(s.owner||s.sponsor?s:{npc:true,kind:s.side}),{detail:w.D.row('ships',s.hull).name});
  return nodes;
}
