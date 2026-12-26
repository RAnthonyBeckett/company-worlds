type NodeInfo=Record<string,any>;
const polar=(r:number,a:number)=>({x:Math.round(r*Math.cos(a)),y:Math.round(r*Math.sin(a)*.86)});
const angle=(id:string)=>[...id].reduce((a,c)=>(a*31+c.charCodeAt(0))%997,0)*Math.PI*2/997;
export function plot(nodes:NodeInfo[]){
  const seen=new Map<string,any>(),placed:any[]=[];
  const groups=['star','deep','planet','giant','moon','belt','lane','station','buoy','ship'];
  for(const kind of groups){
    const group=nodes.filter(n=>n.kind===kind);
    group.forEach((n,i)=>{
      const parent=seen.get(n.parentId)??placed.find(x=>x.name===n.parent);
      const radius=kind==='lane'?362:kind==='belt'?285-i%3*13:kind==='station'?196:kind==='buoy'?314:
        kind==='planet'?90+i*Math.min(46,170/Math.max(1,group.length-1)):kind==='giant'?258:kind==='ship'?320:kind==='moon'?64:0;
      const start=kind==='lane'?i*Math.PI*2/group.length-.5:angle(n.id)+i*2.4;
      let x=0,y=0,best=-1;
      for(let t=0;t<72;t++){
        const offset=polar(radius,start+t*.43633);
        const a=offset.x+(parent?.x??0),b=offset.y+(parent?.y??0);
        const space=Math.min(420-Math.abs(a),362-Math.abs(b),...placed.map(k=>Math.hypot(a-k.x,(b-k.y)*.9)));
        if(space>best){best=space;x=a;y=b;}
        if(space>=62)break;
      }
      const item={...n,x,y,radius,parentX:parent?.x??0,parentY:parent?.y??0};
      seen.set(n.id,item);placed.push(item);
    });
  }
  return placed;
}
export function drawSystem(p:any,h:any,sv:any,choose:any){
  const nodes=plot(p.nodes),lines:any[]=[],marks:any[]=[],list:any[]=[];
  const circle=(r:number,cls:string)=>sv('circle',{r,class:cls});
  const gradient=(id:string,start:string,end:string)=>sv('radialGradient',{id,cx:'.3',cy:'.22',r:'.8'},
    sv('stop',{offset:0,'stop-color':start}),sv('stop',{offset:1,'stop-color':end}));
  const defs=sv('defs',{},gradient('sunCore','#fffce1','#ff8c12'),gradient('litBody','#ffe2ae','#4a2415'));
  for(const [i,n] of nodes.entries()){
    const {x,y,kind,radius:r}=n;
    const label=[n.type,n.name,n.owner,n.reason,...n.works.map((t:any)=>t.name)].filter(Boolean).join(' · ');
    if(['planet','giant','moon','belt'].includes(kind))lines.push(sv('ellipse',{cx:n.parentX,cy:n.parentY,rx:r,ry:r*.86,class:'trackLine '+kind}));
    if(kind==='lane')lines.push(sv('line',{x1:x*.86,y1:y*.86,x2:x,y2:y,class:'approach'}));
    for(const t of n.works){
      const source=nodes.find(m=>m.id===t.source);
      if(!source||t.row!=='haul'||t.until)continue;
      const d=source.id===n.id?'M'+x+' '+y+'a36 22 0 1 1 1 0Z':'M'+source.x+' '+source.y+'L'+x+' '+y+'Z';
      lines.push(sv('path',{d,class:'freight'}));
      if(p.live)marks.push(sv('path',{class:'runner',d:'M-6 -4L7 0 -6 4Z'},sv('animateMotion',{path:d,dur:'9s',repeatCount:'indefinite',rotate:'auto'})));
    }
    const shapes:any={lane:'M0 -16L13 10 0 4 -13 10Z',ship:'M0 -14L10 11 0 6 -10 11Z',station:'M-14 -10H14V10H-14ZM-5 -16H5V16H-5Z',buoy:'M0 -12L8 0 0 12 -8 0Z',belt:'M-14 -7h9v9h-9ZM-2 3h9v8h-9ZM6 -11h8v9H6Z'};
    const icon=shapes[kind]?sv('path',{d:shapes[kind],class:'beacon',transform:kind==='lane'?'rotate('+(Math.atan2(y,x)*180/Math.PI-90)+')':''}):
      circle(({star:25,moon:8,giant:18,planet:14} as any)[kind]??10,kind==='star'?'sunCore':'litBody');
    const activate=()=>choose(n.q),key='site.'+n.id;
    const tags=n.works.map((t:any)=>t.until?'…':t.name[0]).join('');
    const glyph=({normal:'✓',no:'×',bonus:'★'} as any)[n.state];
    marks.push(sv('g',{class:'contact '+n.state+(n.selected?' picked':''),transform:'translate('+x+' '+y+')',role:'button',tabindex:0,'aria-label':label,'aria-pressed':String(n.selected),'data-key':key,
      onclick:activate,onkeydown:(e:KeyboardEvent)=>{if(['Enter',' '].includes(e.key)){e.preventDefault();activate();}}},
      sv('title',{},label),circle(23,'hotspot'),icon,
      sv('text',{y:kind==='star'?42:33,class:'siteTag'},String(i+1)+(tags?' / '+tags:'')),
      glyph?sv('text',{x:21,y:-12,class:'fitMark'},glyph):null));
    list.push(h('li',{},h('button',{'data-key':'list.'+key,onclick:activate,'aria-pressed':String(n.selected)},(i+1)+'  '+label)));
  }
  return h('div',{class:'scopeBoard'},
    sv('svg',{viewBox:'-420 -362 840 724',role:'group','aria-label':p.title},defs,
      sv('ellipse',{rx:363,ry:312,class:'rim'}),
      sv('path',{class:'fiducial',d:'M-410 0h75M335 0h75M0 -358v73M0 285v73M-45 0h90M0 -45v90'}),
      sv('ellipse',{rx:368,ry:316,class:'trackLine'}),lines,marks),
    h('p',{class:'chartLegend'},p.legend),h('ul',{class:'siteList'},list));
}
