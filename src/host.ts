// The host panel: pause, back up, restore, change numbers, remove a player, start again.
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { World, refuse, HOUR } from './world.ts';
import { createUniverse, balanceTraffic, traffic } from './universe.ts';
import { upgrade } from './upgrade.ts';
import { dropPicture, pictureUrl } from './pictures.ts';
import type { Art } from './art.ts';
import type { HostDesk } from './http.ts';
import { controls, hostOrder } from './host_orders.ts';

export const hostNotes: ((w: World) => { title: string; text?: string; rows: any[][]; head: string[] })[] = [];
/** Things players have put up for everybody to read, with who put them there, and buttons that live in other files. */
export const hostAds: ((w: World) => { id: string | null; kind: string; who: string; text: string }[])[] = [];
export const hostActs = new Map<string, (w: World, a: any) => string>();
export function hostDesk(w: World, art: Art, S: any, where: (p: string) => string): HostDesk {
  const dir = join(dirname(where(S.save_file)), 'backups'), stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const saves = () => (existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.db')).sort().reverse() : []);
  const desk: HostDesk = {
    state: () => ({
      controls: controls(w),
      universe: { name: w.U.name, size: w.U.size, points: w.U.points, started: w.U.created_at, now: w.now(), paused: !!w.U.paused_at, code: w.U.code },
      players: w.where('player', p => !p.removed).map(p => ({ id: p.id, name: p.name, role: p.role, seen: p.last_seen, credits: p.credits, pic: pictureUrl(w, p.picture) })), companies: w.all('company').map(c => ({ id: c.id, name: c.name, pic: pictureUrl(w, c.picture) })), backups: saves().map(f => ({ file: f, size: statSync(join(dir, f)).size })),
      population: w.D.t.host.population.map((r: any) => ({ ...r, value: w.D.numberAt(r.path) })), traffic: w.D.t.factions.npc_ships.map((k: any) => [k.name, traffic(w).filter(s => s.npc === k.id).length]), worlds: w.where('planet', p => p.status === 'npc').length,
      numbers: w.D.numberPaths().map(p => ({ path: p, value: w.D.numberAt(p) })), errors: w.U.errors ?? [], art: art.list().map(x => ({ ...art.slot(x.r), filled: x.filled, notes: x.notes })), notes: hostNotes.map(f => f(w)), ads: hostAds.flatMap(f => f(w)), sizes: Object.keys(w.D.rules.map.sizes),
    }),
    act: async (name, a) => {
      if (['character','god','skip','add_npc','npc_order'].includes(name)) return hostOrder(w,name,a);
      if (name === 'pause') { w.tx(() => w.pause()); return 'Paused. No clock runs until you resume.'; }
      if (name === 'resume') { w.tx(() => w.resume()); return 'Running again.'; }
      if (name === 'backup') { const f = `${stamp()}.db`; await w.backupTo(join(dir, f)); return `Saved a copy: ${f}`; }
      if (name === 'restore') { const f = basename(String(a.file)); if (!saves().includes(f)) refuse('There is no such backup.'); w.restoreFrom(join(dir, f)); upgrade(w); return `Restored ${f}. The save from just before is kept beside it.`; }
      if (name === 'number') { const v = Number(a.value); if (!Number.isFinite(v) || !w.D.override(String(a.path), v)) refuse('That number could not be changed.'); w.tx(() => { (w.U.numbers ??= {})[String(a.path)] = v; balanceTraffic(w); }); return `${w.D.t.host.population.find((r: any) => r.path === a.path)?.name ?? a.path} is now ${v}.`; }
      if (name === 'drop_picture') { w.tx(() => dropPicture(w, w.get('player', a.id) ?? w.need('company', a.id, 'company'))); return 'Picture taken down.'; }
      if (name === 'remove') { w.tx(() => { const p = w.need('player', a.player, 'player'); p.removed = true; for (const s of w.where('session', s => s.player === p.id)) w.drop('session', s.id); w.emit('removed', { player: p }); }); return 'Removed.'; }
      if (name === 'shot_list') return `Written: ${art.writeShotList()}`;
      if (name === 'new_universe') {
        if (!w.D.rules.map.sizes[a.size]) refuse('Pick a size.'); const nm = String(a.name ?? '').trim().slice(0, 40); if (nm.length < 2) refuse('Give the universe a name.');
        const f = `${stamp()}-before-new.db`; await w.backupTo(join(dir, f)); w.startOver(); createUniverse(w, { name: nm, size: a.size, expected_players: Number(a.players) || undefined }); return `A new universe is running. The old one is in ${f}.`;
      }
      const more = hostActs.get(name); if (more) return w.tx(() => more(w, a));
      return refuse('The host panel has no such button.');
    },
  };
  return { state:desk.state, act:async (name,a) => {
    const result = await desk.act(name,a);
    const subject = a.player ?? a.id ?? a.path ?? '';
    w.tx(() => w.log('host',0,0,[name,subject,result].filter(Boolean).join(' · ')));
    return result;
  }};
}
export function keepBackups(w: World, S: any, where: (p: string) => string) {
  const dir = join(dirname(where(S.save_file)), 'backups'), go = async () => {
    try { const old = existsSync(dir) ? readdirSync(dir).filter(f => /^auto-.*\.db$/.test(f)).sort() : [], last = old.length ? statSync(join(dir, old[old.length - 1])).mtimeMs : 0; if (Date.now() - last < (S.backup_every_hours ?? 24) * HOUR) return; await w.backupTo(join(dir, `auto-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.db`)); for (const f of old.slice(0, Math.max(0, old.length + 1 - (S.backups_kept ?? 7)))) rmSync(join(dir, f)); } catch (e) { console.error('Backup failed:', e); }
  }; go(); return setInterval(go, HOUR);
}
