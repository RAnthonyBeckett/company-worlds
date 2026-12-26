import { screen, act, go, jumps, cr, type Ctx, type Panel } from './screens.ts';
import { shipOf, company, whereIs } from './people.ts';
import { visible } from './map.ts';
import { plan, surveyStop } from './ship.ts';
import { MIN, HOUR, DAY, type Rec } from './world.ts';

function entries({w,me}:Ctx) {
  const visits = new Map<string,any>(Object.entries(me.visits ?? {}));
  // Older charts mix route tips and visits. Never assign a date to a tip.
  const legacy = me.oldCharts ?? (me.visits ? [] : Object.keys(me.known));
  for (const id of legacy) if (visible(w,id) && !visits.has(id)) visits.set(id,surveyStop(w,me,id,null));
  for (const [key,v] of Object.entries(me.ports ?? {}) as [string,any][]) {
    const place=w.get('station',key) ?? w.get('planet',key), id=v.point ?? place?.point;
    if (!visible(w,id)) continue;
    if(!visits.has(id)) visits.set(id,surveyStop(w,me,id,null));
    const visit=visits.get(id);
    if (!me.visits?.[id]) visit.t=Math.max(visit.t ?? 0,v.t);
  }
  for(const [id,v] of Object.entries(company(w,me)?.reports??{}) as [string,any][]){
    if(visible(w,id)&&(!visits.get(id)?.t||visits.get(id).t<v.t))visits.set(id,v);
  }
  return visits;
}

function entry(c:Ctx, pt:Rec, visit:any, detail=false) {
  const {w,me,q}=c, L=w.D.t.logbook, s=shipOf(w,me), here=whereIs(w,me);
  const age=(t:number)=>{
    if(!t) return L.old;
    const dt=w.now()-t, i=dt>=DAY?2:dt>=HOUR?1:0;
    return dt<MIN?L.now:Math.floor(dt/[MIN,HOUR,DAY][i])+' '+L.ago[i];
  };
  let n=Infinity;
  if(pt.id===here) n=0;
  else if(s) try { n=plan(w,me,pt.id).length-1; } catch { /* marked to avoid */ }
  const needle=detail?'':String(q.find??'').trim().toLowerCase();
  const match=(t:string)=>t.toLowerCase().includes(needle);
  const side=detail?'':q.side, trading=side==='buy'||side==='sell';
  const rows:any[]=[];
  for(const p of visit.places){
    const quote=me.ports?.[p.id], prices=Object.entries(quote?.prices??{}) as [string,any][];
    const good=(id:string)=>w.D.t.goods.byId.get(id)?.name??id;
    const loc=match(pt.name)||match(p.name);
    const list=(k:string)=>prices.filter(([id,v])=>v[k]!=null && (loc||match(good(id))||match(id)))
      .map(([id,v])=>good(id)+' '+cr(Math.round(v[k]))).join(', ');
    const sells=list('buy'), wants=list('sell');
    if(trading ? !(side==='buy'?sells:wants) : !loc&&!sells&&!wants) continue;
    rows.push([L[p.kind]+' · '+p.name+(p.empty?' — '+w.D.t.navigation.empty:''),quote?age(quote.t):L.unknown,sells||'–',wants||'–']);
  }
  const rock=visit.rock.map((b:any)=>b.name+' · '+b.goods.map((g:string)=>w.D.t.goods.byId.get(g)?.name??g).join(', ')).join(', ');
  const wrecks=visit.wrecks.join(', ');
  if(!rows.length && (trading || !(match(pt.name)||match(rock)||match(wrecks)))) return;
  const distance=n===0?L.here:Number.isFinite(n)?jumps(n):L.noRoute;
  const panels:Panel[]=[{k:'text',title:[visit.copied?w.D.t.prize.copy+' · '+pt.name:pt.name,distance,age(visit.t)].join(' · '),lines:[
    L.rock+' — '+(rock||L.none),L.wreck+' — '+(wrecks||L.none)],
    actions:[go(w.D.t.system.title,'system',{point:pt.id}),...(!detail?[go(L.show,'logbook',{sel:pt.n})]:[go(L.all,'logbook')]),
      ...(s && !s.trip && n>0 && Number.isFinite(n)?[act(L.go,'travel',{to:pt.n})]:[])]}];
  if(rows.length) panels.push({k:'table',title:L.heading,head:[L.place,L.seen,L.buy,L.sell],rows});
  return {n,t:visit.t??0,panels};
}

export function stopPage(c:Ctx,pt:Rec) {
  if(c.me.seat!=='ship') return [];
  const v=entries(c).get(pt.id);
  return v ? entry(c,pt,v,true)!.panels : [];
}
screen('logbook', c=>{
  const {w,q}=c, L=w.D.t.logbook;
  const notes=c.me.fieldNotes?.map((x:any)=>[{at:x.t},x.place,w.D.row('events',x.id).name,x.line])??[];
  const pages=[];
  for(const [id,v] of entries(c)){
    const pt=w.get('point',id);
    if(!pt || pt.hidden || (q.sel && pt.n!==Number(q.sel))) continue;
    const e=entry(c,pt,v,!!q.sel);
    if(e) pages.push(e);
  }
  pages.sort((a,b)=>q.sort==='recent'?b.t-a.t:a.n-b.n||b.t-a.t);
  return {panels:[{k:'lookup',words:L,query:q},...(notes.length?[{k:'table',title:w.D.t.events.wildlife.book,head:[L.seen,L.place,'',''],rows:notes}]:[]),...pages.flatMap(p=>p.panels),...(!pages.length?[{k:'text',lines:[L.empty]}]:[])]};
});
