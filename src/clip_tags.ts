import type {World,Rec} from './world.ts';
export function dockTags(w:World,p?:Rec) {
  if(!p) return null;
  return {shows:'dock',location:w.get('planet',p.id)?'planet':p.junkyard?'junkyard':p.npc?p.kind:'player'};
}
export const mineTags=(b:Rec)=>({shows:'mine',location:b.kind==='giant'?'giant':b.cls==='ice'?'ice':'belt'});
export function arrivalTags(w:World,s:Rec) {
  const location=s.battle?'trouble':w.get('planet',s.docked)?'planet':
    w.find('station',p=>p.point===s.point)?'station':
    w.find('planet',p=>p.point===s.point)?'planet':'deep';
  return {event:'jump',phase:'arrival',location};
}
