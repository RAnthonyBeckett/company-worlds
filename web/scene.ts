// What moves behind and over the screens: the sky, sparks, cracks and short messages. It knows nothing about the rules.
type RGB = [number, number, number];
type Look = { sea: RGB; low: RGB; high: RGB; cap: RGB; air: RGB; level: number; cloud: number };
/** How each kind of world is drawn. level: how much of it lies under "sea" (0 to 1); cloud: how thick the cloud is. */
export const LOOKS: Record<string, Look> = {
  earthlike: { sea: [.02, .13, .30], low: [.09, .28, .08], high: [.42, .36, .20], cap: [.92, .95, 1], air: [.30, .60, 1], level: .535, cloud: .9 },
  ocean: { sea: [.02, .16, .34], low: [.11, .25, .11], high: [.42, .36, .24], cap: [.90, .95, 1], air: [.25, .55, 1], level: .63, cloud: 1 },
  desert: { sea: [.42, .24, .10], low: [.62, .38, .17], high: [.80, .60, .36], cap: [.85, .70, .50], air: [1, .62, .30], level: .40, cloud: .08 },
  lava: { sea: [1.5, .32, .03], low: [.09, .06, .06], high: [.20, .14, .12], cap: [.12, .08, .08], air: [1, .35, .12], level: .43, cloud: .15 },
  ice: { sea: [.30, .50, .62], low: [.62, .76, .86], high: [.92, .97, 1], cap: [1, 1, 1], air: [.55, .80, 1], level: .45, cloud: .45 },
  iron: { sea: [.16, .08, .06], low: [.34, .17, .11], high: [.56, .36, .26], cap: [.42, .34, .32], air: [.90, .42, .28], level: .46, cloud: 0 },
  rocky: { sea: [.13, .12, .12], low: [.27, .25, .23], high: [.52, .49, .45], cap: [.60, .60, .62], air: [.50, .58, .72], level: .45, cloud: .05 },
  super: { sea: [.03, .19, .22], low: [.17, .23, .11], high: [.42, .32, .30], cap: [.80, .86, .90], air: [.38, .86, .82], level: .50, cloud: 1.15 },
};
export type Place = { planet?: string | null; view?: 'whole' | 'below' | 'far'; moving?: boolean };

const FS = `precision highp float;uniform vec2 R,M,O;uniform float T,F,D,S,Z,SEA,CL,ON;uniform vec3 C0,C1,C2,C3,AT;
float h(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}
float f3(vec3 p){float a=.55,s=0.;for(int i=0;i<3;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}
vec3 stars(vec2 u){vec3 c=vec3(0);for(int k=0;k<2;k++){float s=k==0?90.:170.;vec2 w=u+vec2(D*(k==0?1.:.45),0.);vec2 g=floor(w*s),f=fract(w*s)-.5;float r=h(vec3(g,float(k)+3.));if(r>.965){float tw=.7+.3*sin(T*1.3+r*900.);c+=mix(vec3(.7,.85,1),vec3(1,.85,.65),fract(r*77.))*tw*smoothstep(.22,.0,length(f))*(r-.95)*18.;}}
 vec2 v=u+vec2(D*.2,0.);c+=vec3(.05,.10,.22)*pow(f3(vec3(v*2.2,1.)),2.6)*1.6+vec3(.16,.04,.16)*pow(f3(vec3(v*1.6+4.,2.)),4.)*1.6;return c;}
void main(){vec2 u=(gl_FragCoord.xy-.5*R)/R.y;vec3 c=vec3(0);vec2 p=(u-O+M*.022)/S;float r=length(p);if(ON<.5||r>.985)c=stars(u+M*.012);vec3 L=normalize(vec3(-.65,.42,.55));
 if(ON>.5){if(r<1.){vec3 N0=vec3(p,sqrt(1.-r*r));float t=T*.035/Z,ca=cos(t),sa=sin(t);vec3 N1=vec3(N0.x,N0.y*.94-N0.z*.34,N0.y*.34+N0.z*.94);vec3 P=vec3(N1.x*ca+N1.z*sa,N1.y,-N1.x*sa+N1.z*ca);
  float e=fb(P*2.1*Z+vec3(3.)),d2=fb(P*7.*Z+e*2.);float land=smoothstep(SEA-.012,SEA+.012,e);float hgt=clamp((e-SEA)*4.+d2*.35-.1,0.,1.);
  vec3 sea=mix(C0*.55,C0,smoothstep(SEA-.2,SEA,e)),ln=mix(C1,C2,hgt);ln*=.75+.5*d2;vec3 s=mix(sea,ln,land);s=mix(s,C3,smoothstep(.74,.88,abs(P.y)+d2*.18)*step(Z,1.5));
  float cl=0.;if(CL>.01){float ta=T*.012;vec3 Q=vec3(P.x*cos(ta)+P.z*sin(ta),P.y,-P.x*sin(ta)+P.z*cos(ta))*Z;cl=min(1.,smoothstep(.5,.75,fb(Q*vec3(2.6,4.2,2.6)+f3(Q*3.)*1.4))*CL);}
  float df=dot(N0,L),day=smoothstep(-.12,.55,df);vec3 H=normalize(L+vec3(0,0,1));float sp=pow(max(dot(N0,H),0.),42.)*(1.-land)*(1.-cl);
  vec3 col=s*day*1.25+vec3(1.,.95,.85)*sp*.5;col=mix(col,vec3(.95,.98,1.)*day*1.15,cl*.85);
  float ct=smoothstep(.78,.86,n(P*105.*Z))*land*smoothstep(.1,.3,f3(P*5.*Z+9.)-.32)*smoothstep(.08,-.18,df);col+=vec3(1.,.74,.38)*ct*2.4;
  float fr=pow(1.-N0.z,2.6);col+=AT*fr*(.18+1.35*smoothstep(-.35,.6,df));c=mix(c,col,smoothstep(1.,.992,r));}
 float g=max(r-1.,0.)*S/.4;c+=AT*exp(-g*11.)*smoothstep(.992,1.,r)*(.12+.85*smoothstep(-.6,.7,dot(normalize(vec3(p,.0)),L)));}
 c+=vec3(1.,.55,.3)*F*(.18+.8*exp(-length(u)*3.));c=1.-exp(-1.35*c);gl_FragColor=vec4(pow(c,vec3(.92)),1.);}`;
const NAMES = ['R', 'M', 'O', 'T', 'F', 'D', 'S', 'Z', 'SEA', 'CL', 'ON', 'C0', 'C1', 'C2', 'C3', 'AT'];

const B = document.body, made = (tag: string, id: string) => { const e = document.createElement(tag); e.id = id; e.setAttribute('aria-hidden', 'true'); return e; };
const sky = made('canvas', 'sky') as HTMLCanvasElement, fx = made('canvas', 'fx') as HTMLCanvasElement, edge = made('div', 'edge'), words = made('div', 'say');
const crackBox = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); crackBox.id = 'crack'; crackBox.setAttribute('aria-hidden', 'true'); crackBox.setAttribute('viewBox', '0 0 1600 900'); crackBox.setAttribute('preserveAspectRatio', 'none');
words.removeAttribute('aria-hidden'); words.setAttribute('role', 'status'); B.prepend(sky); B.append(edge, crackBox, fx, words);
const pen = fx.getContext('2d');
let gl: WebGLRenderingContext | null = null, U: Record<string, WebGLUniformLocation | null> = {}, place: Place = {}, calm = false, sharp = 1, glow = 0, time = 40, drift = 0, speed = .004, last = 0, wake = 0, mx = 0, my = 0, tx = 0, ty = 0, slow = 0, quick = 0;
let bits: { x: number; y: number; vx: number; vy: number; l: number; d: number; c: string; s: number }[] = [];

function start() {
  gl = sky.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' }) as WebGLRenderingContext | null;
  const bad = () => { gl = null; B.classList.add('no-sky'); }; if (!gl) return bad(); const g = gl, prog = g.createProgram()!;
  for (const [t, s] of [[g.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'], [g.FRAGMENT_SHADER, FS]] as [number, string][]) { const x = g.createShader(t)!; g.shaderSource(x, s); g.compileShader(x); g.attachShader(prog, x); }
  g.linkProgram(prog); if (!g.getProgramParameter(prog, g.LINK_STATUS)) return bad();
  g.useProgram(prog); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.bindAttribLocation(prog, 0, 'a'); g.vertexAttribPointer(g.getAttribLocation(prog, 'a'), 2, g.FLOAT, false, 0, 0);
  U = Object.fromEntries(NAMES.map(k => [k, g.getUniformLocation(prog, k)])); B.classList.remove('no-sky');
}
function size() { const k = Math.min(1, 1280 / innerWidth) * sharp; sky.width = Math.max(2, innerWidth * k); sky.height = Math.max(2, innerHeight * k); if (fx.width !== innerWidth || fx.height !== innerHeight) { fx.width = innerWidth; fx.height = innerHeight; } go(); }
function paint() {
  if (!gl) return; const g = gl, w = place.planet ? LOOKS[place.planet] ?? LOOKS.rocky : null, wide = innerWidth / innerHeight, below = place.view === 'below', far = place.view === 'far';
  g.viewport(0, 0, sky.width, sky.height); g.uniform2f(U.R, sky.width, sky.height); g.uniform2f(U.M, calm ? 0 : mx, calm ? 0 : my); g.uniform1f(U.T, time); g.uniform1f(U.F, glow); g.uniform1f(U.D, drift); g.uniform1f(U.ON, w ? 1 : 0);
  // The whole world sits right of the middle, where the panels leave room; from a station only its edge shows, below.
  if (below) g.uniform2f(U.O, wide * .16, -1.62); else if (far) g.uniform2f(U.O, wide * .5 - .42, .1); else g.uniform2f(U.O, Math.max(.1, wide * .5 - .56), -.02);
  g.uniform1f(U.S, below ? 1.6 : far ? .15 : .43); g.uniform1f(U.Z, below ? 2.6 : 1);
  const l = w ?? LOOKS.rocky; g.uniform3fv(U.C0, l.sea); g.uniform3fv(U.C1, l.low); g.uniform3fv(U.C2, l.high); g.uniform3fv(U.C3, l.cap); g.uniform3fv(U.AT, l.air); g.uniform1f(U.SEA, l.level); g.uniform1f(U.CL, l.cloud); g.drawArrays(g.TRIANGLES, 0, 3);
}
function frame(t: number) {
  wake = 0; const gap = t - last, dt = Math.min(.05, gap / 1e3); last = t; if (!calm) { time += dt; speed += ((place.moving ? .05 : .004) - speed) * .02; drift += dt * speed; } glow *= .93; if (glow < .01) glow = 0; mx += (tx - mx) * .05; my += (ty - my) * .05; paint();
  // A slow machine gets a softer sky, not a slower screen.
  if (gap < 200) { if (gap > 21) { slow++; quick = 0; } else if (++quick > 90) slow = quick = 0; if (slow > 45 && sharp > .3) { sharp *= .75; slow = 0; size(); if (sharp < .6) B.classList.add('lite'); } }
  if (pen) { pen.clearRect(0, 0, fx.width, fx.height); pen.globalCompositeOperation = 'lighter'; bits = bits.filter(p => (p.l -= p.d) > 0); for (const p of bits) { p.x += p.vx; p.y += p.vy; p.vx *= .97; p.vy *= .97; pen.strokeStyle = `rgba(${p.c},${p.l})`; pen.lineWidth = p.s * p.l; pen.beginPath(); pen.moveTo(p.x, p.y); pen.lineTo(p.x - p.vx * 3, p.y - p.vy * 3); pen.stroke(); } }
  if (!calm || glow || bits.length) go();
}
/** Asks for the next picture. Nothing is drawn while the tab is hidden, and in calm only when something changes. */
function go() { if (!wake && !document.hidden) wake = requestAnimationFrame(frame); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(wake); wake = 0; bits = []; } else { last = performance.now(); go(); } });
sky.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; B.classList.add('no-sky'); }); sky.addEventListener('webglcontextrestored', () => { start(); go(); });
addEventListener('resize', size); addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { tx = e.clientX / innerWidth * 2 - 1; ty = 1 - e.clientY / innerHeight * 2; } });
start(); size();

/** Where the player is. planet is a row id in planet_types.json, or null for open space. */
export function look(p: Place) { if (p.planet !== place.planet || p.view !== place.view || p.moving !== place.moving) { place = p; go(); } }
export function setCalm(on: boolean) { calm = on; B.classList.toggle('calm', on); if (on) { bits = []; glow = 0; } go(); }
export const isCalm = () => calm;
let sayT = 0;
/** A short message in the middle of the screen. */
export function say(text: string) { words.textContent = text; words.classList.toggle('long', text.length > 34); words.classList.add('on'); clearTimeout(sayT); sayT = window.setTimeout(() => words.classList.remove('on'), Math.max(2200, text.length * 70)); }
/** Sparks. x and y in screen pixels, rgb as '255,170,80'. */
export function burst(x: number, y: number, count: number, rgb: string, pace = 8) { if (calm || document.hidden) return; for (let i = 0; i < count && bits.length < 900; i++) { const a = Math.random() * 6.283, v = pace * (.15 + Math.random() ** 2); bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, d: .008 + Math.random() * .022, c: rgb, s: 1 + Math.random() * 3 }); } go(); }
export function flash() { if (!calm) { glow = 1.1; go(); } }
let hitT = 0;
export function shake() { if (calm) return; B.classList.remove('hit'); void B.offsetWidth; B.classList.add('hit'); clearTimeout(hitT); hitT = window.setTimeout(() => B.classList.remove('hit'), 700); }
let redT = 0;
/** The red light. With seconds it goes off by itself. */
export function red(on: boolean, seconds = 0) { clearTimeout(redT); B.classList.toggle('red', on); if (on && seconds) redT = window.setTimeout(() => B.classList.remove('red'), seconds * 1000); }
export function crack() {
  if (calm) return; let s = ''; const x = 500 + Math.random() * 700, y = 250 + Math.random() * 300;
  for (let i = 0; i < 13; i++) { let a = i / 13 * 6.283 + Math.random() * .3, px = x, py = y, d = `M${x | 0} ${y | 0}`; for (let k = 0; k < 5; k++) { a += (Math.random() - .5) * .6; px += Math.cos(a) * (30 + Math.random() * 70); py += Math.sin(a) * (30 + Math.random() * 60); d += `L${px | 0} ${py | 0}`; } s += `<path d="${d}" fill="none" stroke="rgba(220,240,255,.75)" stroke-width="${(.8 + Math.random() * 1.8).toFixed(1)}"/>`; }
  crackBox.innerHTML = s; crackBox.classList.add('on'); window.setTimeout(() => crackBox.classList.remove('on'), 900);
}
/** Something got through. */
export function hit() { const x = innerWidth * (.4 + Math.random() * .2), y = innerHeight * (.4 + Math.random() * .16); flash(); shake(); crack(); burst(x, y, 260, '255,170,80', 17); burst(x, y, 120, '255,240,210', 9); window.setTimeout(() => burst(x + 70, y - 40, 130, '255,120,60', 12), 260); }
export function flare() { if (calm) return; B.classList.add('lvl'); for (let i = 0; i < 5; i++) window.setTimeout(() => burst(innerWidth * (.2 + .15 * i), innerHeight * .3, 70, '140,255,190', 10), i * 110); window.setTimeout(() => B.classList.remove('lvl'), 1500); }
