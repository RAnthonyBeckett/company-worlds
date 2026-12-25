// Sound effects and the casino's music. Everything stays silent until the player turns sound on.
type Any = any;
let ctx: AudioContext | null = null, now: { url: string; src: AudioBufferSourceNode; gain: GainNode } | null = null, want = '', level = 0.4;
const files = new Map<string, Promise<AudioBuffer>>();
const file = (url: string) => { let f = files.get(url); if (!f) files.set(url, f = fetch(url).then(r => r.arrayBuffer()).then(b => ctx!.decodeAudioData(b))); f.catch(() => files.delete(url)); return f; };
/** The browser only lets a page make noise after a click, so this may be called again and again until it works. */
const awake = () => { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; };
export function effect(url: string | undefined, volume = 0.5) { if (!url) return; const c = awake(); file(url).then(b => { const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = volume; s.connect(g).connect(c.destination); s.start(); }).catch(() => {}); }
/** One tune at a time, fading over. Null is silence. */
export function tune(url: string | null, volume = 40) {
  level = Math.max(0, Math.min(100, volume)) / 100 * 0.6; const next = level ? url ?? '' : ''; if (next === want) { if (now && ctx) now.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.2); return; } want = next; const old = now; now = null;
  if (old && ctx) { old.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.35); old.src.stop(ctx.currentTime + 2); } if (!next) return; const c = awake();
  file(next).then(b => { if (want !== next) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.value = 0; g.gain.setTargetAtTime(level, c.currentTime, 0.8); s.connect(g).connect(c.destination); s.start(); now = { url: next, src: s, gain: g }; }).catch(() => { if (want === next) want = ''; });
}
document.addEventListener('pointerdown', () => { if (ctx) awake(); }); document.addEventListener('visibilitychange', () => { if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {}); });
export const playing = (): Any => ({ tune: want, state: ctx?.state ?? 'none', on: !!now });
