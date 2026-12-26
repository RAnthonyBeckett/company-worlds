import {order} from './people.ts';
import {screen,skinFor,act,hudButtons,type Panel} from './screens.ts';
import {refuse} from './world.ts';

const luminance=(v:string)=>[.2126,.7152,.0722].reduce((n,k,i)=>{
  const s=parseInt(v.slice(1+2*i,3+2*i),16)/255;
  return n+k*(s<=.04045?s/12.92:((s+.055)/1.055)**2.4);
},0);
function faint(p:any,D:any){
  return ['panel','bg'].some(bg=>['ink','dim','accent'].some(k=>{
    const a=luminance(p[bg]),b=luminance(p[k]);
    return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)<D.ratio;
  }));
}
order('hud_reset',(w,me)=>{delete me.hud;return {open:'hud',msg:w.D.t.hud.defaultName};});
order('hud_colour',(w,me,a)=>{
  const D=w.D.t.hud,h=me.hud??={};
  if(a.auto){delete h.colours;h.follow=true;}
  else if(a.preset==='afterglow'){delete h.colours;delete h.follow;}
  else{
    const p=a.preset?w.D.t.skins.byId.get(a.preset==='navy'?'dark':a.preset)?.colours:a;
    const keys=Object.keys(skinFor(w,me).colours);
    if(!p||!keys.every(k=>typeof p[k]==='string'&&/^#[a-f0-9]{6}$/i.test(p[k])))refuse(D.bad);
    delete h.follow;
    h.colours=Object.fromEntries(keys.map(k=>[k,p[k]]));
  }
  return h.colours&&faint(h.colours,D)?D.contrast:D.done;
});
order('hud_layout',(w,me,a)=>{
  const D=w.D.t.hud;
  if(![a.left,a.right].every(x=>Number.isFinite(x)&&x>=D.min&&x<=D.max))refuse(D.bad);
  (me.hud??={}).layout={left:a.left,right:a.right,swap:!!a.swap};return D.done;
});
order('hud_move',(w,me,a)=>{
  const D=w.D.t.hud,part=a.part,h=me.hud??={};
  if(!['menu','quick'].includes(part)||!['up','down','hide','show'].includes(a.move))refuse(D.bad);
  const all=hudButtons({w,me} as any,part,true),ids=all.map(x=>x.id),i=ids.indexOf(a.id);
  if(i<0)refuse(D.bad);
  const hidden=new Set(all.filter(x=>x.hidden).map(x=>x.id));
  if(a.move==='hide')hidden.add(a.id);else if(a.move==='show')hidden.delete(a.id);
  else {const j=i+(a.move==='up'?-1:1);if(ids[j])[ids[i],ids[j]]=[ids[j],ids[i]];}
  h[part]=ids;h[part+'Hidden']=[...hidden];return D.done;
});
screen('hud',c=>{
  const {w,me}=c,D=w.D.t.hud,h=me.hud??{},p=h.colours??(h.follow?skinFor(w,me).colours:D.afterglow);
  const panels:Panel[]=[{k:'text',lines:faint(p,D)?[D.contrast]:[],actions:[
    act(D.reset,'hud_reset',{}, {kind:'hudReset'}),act(D.defaultName,'hud_colour',{preset:'afterglow'}),act(D.auto,'hud_colour',{auto:true}),
    ...w.D.rows('skins').map(x=>act(x.name,'hud_colour',{preset:x.id==='dark'?'navy':x.id}))]},
    {k:'form',order:'hud_colour',title:D.custom,fields:Object.keys(p).map(id=>({id,type:'color',label:D.labels[id],value:p[id]})),submit:D.save},
    {k:'form',order:'hud_layout',title:D.layout,fields:[{id:'swap',type:'check',label:D.swap,value:h.layout?.swap},
      ...['left','right'].map((id,i)=>({id,type:'number',label:D[id],min:D.min,max:D.max,step:.1,value:h.layout?.[id]??[13.6,16.5][i]}))],submit:D.save}];
  for(const part of ['menu','quick'])panels.push({k:'table',title:D[part],head:[D[part],''],rows:hudButtons(c,part,true).map(x=>[x.name,
    [x.hidden?'show':'hide','up','down'].map(move=>act(D[move],'hud_move',{id:x.id,part,move}))])});
  return {panels};
});
