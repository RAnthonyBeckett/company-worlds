// The web server. It sends pages, screens and art, and takes orders. It holds no rules of its own.
import { named } from './title.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, createReadStream, statSync, existsSync } from 'node:fs';
import { join as pj } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ROOT } from './data.ts';
import { World, Refuse } from './world.ts';
import { Art } from './art.ts';
import { run, orders } from './people.ts';
import { join, login, openSession, whoIs, closeSession } from './join.ts';
import { frame, build, slots, openingClip, previews } from './screens.ts';
import { startInfo } from './start_info.ts';
import { savePicture, MAX_PICTURE } from './pictures.ts';

const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', mp4: 'video/mp4', webm: 'video/webm', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav' };
export type HostDesk = { state: () => any; act: (name: string, args: any) => Promise<any> | any };

export function serve(w: World, art: Art, o: { host?: HostDesk; hostKey?: string } = {}) {
  const hostKey = o.hostKey ?? randomBytes(9).toString('base64url'), streams = new Set<ServerResponse>(), rate = new Map<string, { n: number; t: number }>();
  const scripts = new Map<string, string>(); let timer: NodeJS.Timeout | null = null;
  w.changed = () => { timer ??= setTimeout(() => { timer = null; for (const s of streams) s.write('data: changed\n\n'); }, 200); };

  const json = (res: ServerResponse, code: number, body: any, head: any = {}) => { const s = JSON.stringify(body); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...head }); res.end(s); };
  const cookie = (req: IncomingMessage) => /(?:^|;\s*)ks=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  const body = (req: IncomingMessage, most = 65536) => new Promise<any>((ok, no) => { let n = 0; const b: Buffer[] = []; req.on('data', d => { n += d.length; if (n > most) { no(new Refuse('That is too much to send at once.')); req.destroy(); } else b.push(d); }); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(b).toString('utf8') || '{}')); } catch { no(new Refuse('That could not be read.')); } }); req.on('error', no); });
  const fits = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  const page = (res: ServerResponse, type: string, text: string | Buffer) => { res.writeHead(200, { 'content-type': TYPES[type], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" }); res.end(text); };

  function sendFile(req: IncomingMessage, res: ServerResponse, path: string) {
    const size = statSync(path).size, type = TYPES[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream', m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    const head: any = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
    if (m && (m[1] || m[2])) { const a = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), b = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; if (a > b || a >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); } res.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 }); return createReadStream(path, { start: a, end: b }).pipe(res); }
    res.writeHead(200, { ...head, 'content-length': size }); createReadStream(path).pipe(res);
  }

  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url ?? '/', 'http://x'), path = decodeURIComponent(u.pathname);
      if (req.method === 'GET' || (req.method === 'HEAD' && path.endsWith('.js'))) {
        if (path === '/' || path === '/host') return page(res, 'html', named(w.D, readFileSync(pj(ROOT, 'web/index.html'), 'utf8')));
        if (path === '/afterglow.css') return page(res, 'css', readFileSync(pj(ROOT, 'web/afterglow.css')));
        if (path === '/system.css') return page(res, 'css', readFileSync(pj(ROOT, 'web/system.css')));
        if (path === '/style.css') return page(res, 'css', readFileSync(pj(ROOT, 'web/style.css')));
        const js = /^\/([a-z_]+)\.js$/.exec(path)?.[1]; // every file in web/ that the page asks for by name
        if (js) { if (!scripts.has(js) && existsSync(pj(ROOT, `web/${js}.ts`))) scripts.set(js, stripTypeScriptTypes(readFileSync(pj(ROOT, `web/${js}.ts`), 'utf8'))); return scripts.has(js) ? page(res, 'js', scripts.get(js)!) : json(res, 404, { error: 'Nothing here.' }); }
        if (path === '/tips.json') return page(res, 'json', readFileSync(pj(ROOT, 'data/tips.json')));
        if (path.startsWith('/art/')) { const f = art.served(path.slice(5)); return f ? sendFile(req, res, f.path) : json(res, 404, { error: 'No such art.' }); }
        if (path.startsWith('/pic/')) { const p = w.get('picture', path.slice(5)); if (!p) return json(res, 404, { error: 'No such picture.' }); res.writeHead(200, { 'content-type': p.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" }); return res.end(Buffer.from(p.data, 'base64')); }
        if (path === '/api/start') return json(res, 200, startInfo(w, art, u.searchParams.get('code') ?? ''));
        if (path === '/api/host') { if (!o.host || !fits(String(req.headers['x-host-key'] ?? ''), hostKey)) return json(res, 403, { error: 'That is not the host key. It is printed in the window where the game was started.' }); return json(res, 200, o.host.state()); }
        const me = whoIs(w, cookie(req));
        if (path === '/api/events') { if (!me) return json(res, 401, { error: 'Sign in first.' }); res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' }); res.write('retry: 2000\n\n'); streams.add(res); req.on('close', () => streams.delete(res)); return; }
        if (path === '/api/state') {
          if (!me) return json(res, 401, { error: 'Sign in first.' }); let q: any = {}; try { q = JSON.parse(u.searchParams.get('q') || '{}') ?? {}; } catch { q = {}; }
          const c = { w, me, q, art }, id = u.searchParams.get('screen') ?? 'home';
          return json(res, 200, { frame: frame(c), screen: build(c, id), clips: u.searchParams.get('open') ? openingClip(c, id) : [] });
        }
      }
      if (req.method === 'POST') {
        // Orders only count when they come from the game's own page.
        const from = req.headers.origin; if (from && new URL(from).host !== req.headers.host) return json(res, 403, { error: 'Orders must come from the game page.' });
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, 415, { error: 'Orders are sent as JSON.' });
        const a = await body(req, path === '/api/picture' && whoIs(w, cookie(req)) ? MAX_PICTURE * 1.4 + 200 : undefined), key = cookie(req) ?? req.socket.remoteAddress ?? '', r = rate.get(key), t = Date.now(); if (r && t - r.t < 5000) { if (++r.n > 80) return json(res, 429, { error: 'Slow down a moment.' }); } else rate.set(key, { n: 1, t }); if (rate.size > 5000) rate.clear();
        const set = (tok: string) => ({ 'set-cookie': `ks=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${90 * 86400}` });
        if (path === '/api/host') { if (!o.host || !fits(String(req.headers['x-host-key'] ?? ''), hostKey)) return json(res, 403, { error: 'That is not the host key.' }); return json(res, 200, { msg: await o.host.act(String(a.name), a.args ?? {}) }); }
        if (path === '/api/join') { const me = join(w, a); return json(res, 200, { ok: true }, set(openSession(w, me))); }
        if (path === '/api/login') { const me = login(w, a.name, a.password); return json(res, 200, { ok: true }, set(openSession(w, me))); }
        if (path === '/api/logout') { const c = cookie(req); if (c) closeSession(w, c); return json(res, 200, { ok: true }, { 'set-cookie': 'ks=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict' }); }
        const me = whoIs(w, cookie(req)); if (!me) return json(res, 401, { error: 'Sign in first.' });
        if (path === '/api/order') { if (w.U.paused_at) throw new Refuse('The host has paused the universe.'); const out = run(w, me.id, String(a.name), a.args); return json(res, 200, { ...out, clip: out.clip ? slots({ w, me: w.get('player', me.id)!, q: {}, art }, out.clip) : [] }); }
        if (path === '/api/picture') return json(res, 200, { msg: savePicture(w, me, a) });
        if (path === '/api/preview') { const f = previews.get(String(a.name)); return json(res, 200, { lines: f ? f({ w, me, q: {}, art }, a.args ?? {}) : [] }); }
      }
      json(res, 404, { error: 'Nothing here.' });
    } catch (e: any) {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof Refuse) return json(res, 400, { error: e.message });
      console.error(e); json(res, 500, { error: 'Something broke on the host. It has been written in the host window; nothing was changed.' });
    }
  });
  const beat = setInterval(() => { for (const s of streams) s.write(': still here\n\n'); }, 25000); beat.unref();
  server.on('close', () => { clearInterval(beat); if (timer) clearTimeout(timer); w.changed = null; });
  return { server, hostKey, stop: () => new Promise<void>(ok => { for (const s of streams) s.end(); server.close(() => ok()); server.closeAllConnections(); }), orderCount: orders.size };
}
