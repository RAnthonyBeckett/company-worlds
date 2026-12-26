import { type World, type Rec } from './world.ts';
import { whereIs,shipOf } from './people.ts';
import { plan,shipStats,heavyLaunch,canDock } from './ship.ts';
import { distances,visible } from './map.ts';
import { act,jumps } from './screens.ts';

function route(w:World,k:Rec) {
  const d=k.data??k, id=d.place??d.works, project=w.get('project',id);
  const port=w.get('station',project?.place_station??id)??w.get('planet',id);
  const point=port?.point??d.point??d.works_point??(k.type==='bounty'?w.get('ship',k.target)?.point:null);
  const stops=k.type==='escort'?(k.met?[k.to]:[k.from,k.to]):point?[point]:[];
  return {port,stops};
}
export function cost(w:World,me:Rec,k:Rec) {
  const {stops}=route(w,k), s=shipOf(w,me), T=w.D.t.job_routes;
  if(!stops.length) return me.seat!=='ship' || k.card ? T.local:T.unknown;
  let from=whereIs(w,me), total=0;
  for(const to of stops){
    if(!visible(w,to)) return T.unknown;
    if(to===from) continue;
    try {total+=s?plan(w,me,to,'fastest',from).length-1:distances(w,from).get(to)??Infinity;}
    catch{return T.none;}
    from=to;
  }
  if(!Number.isFinite(total)) return T.none;
  if(!total) return T.local;
  return jumps(total)+' · '+(s?(total*shipStats(w,s).fuel+heavyLaunch(w,s))+' '+T.fuel:T.noShip);
}
export function course(w:World,me:Rec,k:Rec) {
  const {port,stops}=route(w,k), s=shipOf(w,me), T=w.D.t.job_routes;
  if(!s || s.trip || !stops.length || stops.some(id=>!visible(w,id))) return [];
  const target=stops.at(-1), dock=port && canDock(port)?port.id:undefined;
  if(target===s.point && stops.every(id=>id===target)) return dock && s.docked!==dock?[act(T.dock,'dock',{at:dock})]:[];
  return [act(T.go,'travel',{to:w.need('point',target).n,dock,stops:stops.slice(0,-1)})];
}
