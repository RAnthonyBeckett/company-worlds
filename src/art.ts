// Clip and picture slots. The card, the check and the shot list all read the same row of data/clips.json.
import { readdirSync, statSync, readFileSync, openSync, readSync, closeSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Data, type Row } from './data.ts';

const EXT = ['mp4', 'webm', 'png', 'jpg', 'jpeg', 'webp', 'mp3', 'ogg', 'wav'];
const TAGS = ['location', 'shows', 'event', 'result', 'phase', 'screen', 'seat', 'state', 'planet_type', 'ship_class', 'station_type', 'stage', 'signal', 'layer', 'avatar', 'skin', 'part', 'cue'];
export type Found = { path: string; web: string; size: number; mtime: number };
export type Media = { width?: number; height?: number; seconds?: number; format: string; codec?: string };

export class Art {
  D: Data; dir: string; files = new Map<string, Found>(); private scanned = 0; private recent = new Map<string, string[]>(); private checks = new Map<string, Media | null>();
  constructor(D: Data, dir: string) { this.D = D; this.dir = dir; }

  /** Looks at the folder again, at most once a second. Only names that belong to a slot are ever served. */
  scan(force = false) {
    if (!force && Date.now() - this.scanned < 1000) return; this.scanned = Date.now();
    const on = new Map<string, Found>(), folders = new Set(this.D.rows('clips').map(r => r.file.split('/').slice(0, -1).join('/')));
    for (const f of folders) {
      const d = join(this.dir, f); if (!existsSync(d)) continue;
      for (const n of readdirSync(d)) { const m = /^(.+)\.([a-z0-9]+)$/i.exec(n); if (!m || !EXT.includes(m[2].toLowerCase())) continue; const p = join(d, n), s = statSync(p); if (s.isFile() && s.size) on.set(`${f}/${m[1]}`.toLowerCase() + '.' + m[2].toLowerCase(), { path: p, web: `${f}/${n}`, size: s.size, mtime: s.mtimeMs }); }
    }
    this.files = on;
  }
  file(r: Row): Found | undefined {
    this.scan(); const want = r.file.toLowerCase(); if (this.files.has(want)) return this.files.get(want);
    const base = want.replace(/\.[a-z0-9]+$/, ''); for (const e of EXT) { const f = this.files.get(base + '.' + e); if (f) return f; }
  }
  served(web: string): Found | undefined { this.scan(); for (const f of this.files.values()) if (f.web === web) return f; }

  /** What the browser needs to show one slot: the file if it is there, or everything the card says. */
  slot(r: Row): any {
    const f = this.file(r), still = !f && r.fallback ? this.file(this.D.row('clips', r.fallback)) : undefined;
    return { id: r.id, kind: r.kind, name: r.name, brief: r.brief, size: r.width ? `${r.width} × ${r.height}` : '', width: r.width, height: r.height, length: r.kind === 'clip' || r.kind === 'sound' ? `${r.seconds_min}–${r.seconds_max} s` : 'still', format: r.format, loop: !!r.loop, file: r.file.split('/').pop(), folder: 'art/' + r.file.split('/').slice(0, -1).join('/') + '/', start: r.start ?? null, end: r.end ?? null, signal: r.signal ?? null, url: f ? '/art/' + encodeURI(f.web) + `?v=${Math.round(f.mtime)}` : null, still: still ? '/art/' + encodeURI(still.web) + `?v=${Math.round(still.mtime)}` : null };
  }
  byId(id: string) { return this.slot(this.D.row('clips', id)); }

  /** Best match by tags. Never repeats the last three for a viewer if there is anything else that fits. */
  choose(tags: Record<string, any>, kind = 'clip', viewer = ''): any {
    let best: Row[] = [], top = 0;
    for (const r of this.D.rows('clips')) {
      if (r.kind !== kind) continue; let score = 0, bad = false;
      for (const k of TAGS) { if (r[k] === undefined || r[k] === null) continue; if (tags[k] === undefined || tags[k] === null) { score -= 0.25; continue; } const ok = Array.isArray(r[k]) ? r[k].includes(tags[k]) : r[k] === tags[k]; if (ok) score += 2; else { bad = true; break; } }
      if (bad || score <= 0) continue; if (score > top) { top = score; best = [r]; } else if (score === top) best.push(r);
    }
    if (!best.length) return null;
    const filled = best.filter(r => this.file(r)); if (filled.length) best = filled;
    const last = this.recent.get(viewer) ?? [], fresh = best.filter(r => !last.includes(r.id)), pool = fresh.length ? fresh : best, r = pool[Math.floor(Math.random() * pool.length)];
    if (viewer) { this.recent.set(viewer, [r.id, ...last].slice(0, 3)); if (this.recent.size > 5000) this.recent.clear(); }
    return this.slot(r);
  }
  picture(tags: Record<string, any>) { return this.choose(tags, 'picture'); }

  /** What is off about each file, in plain words. A file with a note still plays if the browser can play it. */
  check(r: Row): { filled: boolean; notes: string[]; media?: Media } {
    const f = this.file(r); if (!f) return { filled: false, notes: [] };
    const k = f.path + f.mtime; if (!this.checks.has(k)) { let m: Media | null = null; try { m = probe(f.path); } catch { m = null; } this.checks.set(k, m); }
    const m = this.checks.get(k)!, notes: string[] = []; if (!m) return { filled: true, notes: ['This file could not be read. It may be damaged.'] };
    if (r.width && m.width && (m.width !== r.width || m.height !== r.height)) notes.push(`Size is ${m.width} × ${m.height}, wanted ${r.width} × ${r.height}.`);
    if (r.seconds_max && m.seconds !== undefined) { const len = r.end ? r.end - (r.start ?? 0) : m.seconds; if (len < r.seconds_min - 0.05 || len > r.seconds_max + 0.05) notes.push(`Length is ${len.toFixed(1)} s, wanted ${r.seconds_min}–${r.seconds_max} s.`); if (r.end && r.end > m.seconds + 0.05) notes.push('The slice ends after the file does.'); }
    const want = r.format.toUpperCase(); if (!want.includes(m.format)) notes.push(`Format is ${m.format}, wanted ${r.format}.`); else if (m.format === 'MP4' && m.codec && m.codec !== 'avc1') notes.push(`Video codec is ${m.codec}, wanted H.264.`);
    return { filled: true, notes, media: m };
  }
  list() { this.scan(true); return this.D.rows('clips').map(r => ({ r, ...this.check(r) })); }

  /** The render list: every slot, what it needs, and whether it is filled. */
  writeShotList(): string {
    mkdirSync(this.dir, { recursive: true }); const rows = this.list(), done = rows.filter(x => x.filled).length;
    for (const x of rows) mkdirSync(join(this.dir, x.r.file, '..'), { recursive: true });
    const md = [`# ${this.D.t.game.title}: shot list`, '', `${done} of ${rows.length} slots filled. Written by the game; do not edit, it is replaced at every start.`, '', '| Filled | Slot | Shows | Size | Length | Format | Loops | File | Notes |', '|---|---|---|---|---|---|---|---|---|',
      ...rows.map(x => { const s = this.slot(x.r); return `| ${x.filled ? 'yes' : 'no'} | ${s.name} | ${s.brief} | ${s.size} | ${s.length} | ${s.format} | ${s.loop ? 'yes' : 'no'} | ${s.folder}${s.file} | ${x.notes.join(' ')} |`; })].join('\n') + '\n';
    const p = join(this.dir, 'SHOT_LIST.md'); writeFileSync(p, md); return p;
  }
}

/** Reads size, length and format from the file's own header, with no outside tools. */
export function probe(path: string): Media {
  const size = statSync(path).size, fd = openSync(path, 'r');
  const at = (pos: number, n: number) => { const b = Buffer.alloc(Math.min(n, Math.max(0, size - pos))); readSync(fd, b, 0, b.length, pos); return b; };
  try {
    const h = at(0, 32);
    if (h.subarray(1, 4).toString() === 'PNG') return { format: 'PNG', width: h.readUInt32BE(16), height: h.readUInt32BE(20) };
    if (h[0] === 0xFF && h[1] === 0xD8) { const b = readFileSync(path); for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xFF) { i++; continue; } const m = b[i + 1]; if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) return { format: 'JPG', height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }; if (m === 0xFF || (m >= 0xD0 && m <= 0xD9)) { i += m === 0xFF ? 1 : 2; continue; } i += 2 + b.readUInt16BE(i + 2); } return { format: 'JPG' }; }
    if (h.subarray(4, 8).toString() === 'ftyp') return mp4(at, size);
    if (h.readUInt32BE(0) === 0x1A45DFA3) return { format: 'WEBM' };
    if (h.subarray(0, 4).toString() === 'OggS') return { format: 'OGG' };
    if (h.subarray(0, 3).toString() === 'ID3' || (h[0] === 0xFF && (h[1] & 0xE0) === 0xE0)) return { format: 'MP3' };
    if (h.subarray(0, 4).toString() === 'RIFF') return { format: h.subarray(8, 12).toString() === 'WEBP' ? 'WEBP' : 'WAV' };
    throw new Error('unknown');
  } finally { closeSync(fd); }
}
function mp4(at: (p: number, n: number) => Buffer, size: number): Media {
  const out: Media = { format: 'MP4' };
  const walk = (from: number, to: number) => {
    for (let p = from; p + 8 <= to;) {
      const h = at(p, 16); let n = h.readUInt32BE(0), head = 8; const t = h.subarray(4, 8).toString('latin1'); if (n === 1) { n = Number(h.readBigUInt64BE(8)); head = 16; } if (n === 0) n = to - p; if (n < head) return;
      if (['moov', 'trak', 'mdia', 'minf', 'stbl'].includes(t)) walk(p + head, Math.min(to, p + n));
      else if (t === 'mvhd') { const b = at(p + head, 32), v = b[0]; out.seconds = v ? Number(b.readBigUInt64BE(24)) / b.readUInt32BE(20) : b.readUInt32BE(16) / b.readUInt32BE(12); }
      else if (t === 'tkhd') { const b = at(p + head, n - head), w = b.readUInt32BE(b.length - 8) >>> 16, hh = b.readUInt32BE(b.length - 4) >>> 16; if (w && hh) { out.width = w; out.height = hh; } }
      else if (t === 'stsd') { const c = at(p + head + 12, 4).toString('latin1'); if (['avc1', 'avc3', 'hvc1', 'hev1', 'vp09', 'av01'].includes(c)) out.codec = c === 'avc3' ? 'avc1' : c; }
      p += n;
    }
  };
  walk(0, size); return out;
}
