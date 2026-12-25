// Start here: node src/main.ts
import { existsSync, readFileSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { Data, ROOT } from './data.ts';
import { World } from './world.ts';
import { createUniverse } from './universe.ts';
import { Art } from './art.ts';
import { serve } from './http.ts';
import { hostDesk, keepBackups } from './host.ts';
import { upgrade } from './upgrade.ts';
import { nameGuide } from './title.ts';
import './game.ts';

const where = (p: string) => (isAbsolute(p) ? p : join(ROOT, p));
const args = Object.fromEntries(process.argv.slice(2).map(a => /^--([\w-]+)(?:=(.*))?$/.exec(a)).filter(Boolean).map(m => [m![1], m![2] ?? true]));
const read = (f: string) => { const p = where(f); if (!existsSync(p)) return {}; try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e: any) { console.error(`${f} is not valid JSON: ${e.message}`); process.exit(1); } };
const S = args.settings ? { ...read('settings.json'), ...read(String(args.settings)) } : { ...read('settings.json'), ...read('settings.local.json') };
if (args.port) S.port = Number(args.port);

let D: Data; try { D = new Data(join(ROOT, 'data'), S.numbers ?? {}); } catch (e: any) { console.error(e.message); process.exit(1); }
const w = new World(D, where(S.save_file));
if (!w.exists) { console.log(`Making a new ${S.size} universe called "${S.universe_name}"...`); createUniverse(w, { name: S.universe_name, size: S.size, expected_players: S.expected_players, seed: S.seed || undefined }); }
if (upgrade(w)) console.log('This save was made by an older version and has been brought up to date.');
try { nameGuide(D, join(ROOT, 'README.md')); } catch { /* a missing or read-only guide does not stop the game */ }
const art = new Art(D, where(S.art_folder)); const list = art.writeShotList();
const desk = hostDesk(w, art, S, where), app = serve(w, art, { host: desk });
app.server.on('error', (e: any) => { console.error(e.code === 'EADDRINUSE' ? `Port ${S.port} is already in use. Close the other program, or change "port" in settings.json.` : e.message); process.exit(1); });
app.server.listen(S.port, S.bind, () => {
  const at = `http://${S.bind === '0.0.0.0' ? 'localhost' : S.bind}:${S.port}`;
  console.log(`\n${D.t.game.title} is running: ${w.U.name}\n\n  Play:        ${at}\n  Host panel:  ${at}/host\n  Host key:    ${app.hostKey}   (new every start; keep it to yourself)\n\n  Save file:   ${where(S.save_file)}\n  Shot list:   ${list}\n\nLeave this window open. Press Ctrl+C to stop; the universe is saved as it goes.\n`);
});
w.tick(); const clock = setInterval(() => { try { w.tick(); } catch (e) { console.error(e); } }, 1000), backups = keepBackups(w, S, where);
let ending = false; const end = async () => { if (ending) return; ending = true; clearInterval(clock); clearInterval(backups); await app.stop(); w.close(); console.log('Stopped. Everything is saved.'); process.exit(0); };
process.on('SIGINT', end); process.on('SIGTERM', end);
