// Brings a save made by an older version up to the rules of this one. Runs once for each save.
import { SAVE_REV, type World } from './world.ts';
import { alert } from './people.ts';
import { balanceTraffic } from './universe.ts';
import { survey } from './planet.ts';
import { freeWorlds, settle, supply, work } from './planet.ts';
import { repace, stepRow, toCost, tryFinish } from './project.ts';

export function upgrade(w: World): boolean {
  // Belts charted for a governor were once left out of the save, so they are charted again.
  if (!w.exists) return false; w.tx(() => { balanceTraffic(w); for (const p of w.where('planet', p => p.owner)) survey(w, p); }); const moved = w.tx(() => toCost(w)); // works that ran on days go over to cost, whatever the save's number
  if ((w.U.rev ?? 1) >= SAVE_REV) return moved > 0;
  w.tx(() => {
    // Faster colonies: work already under way gets the new times and bills, and a young colony gets what a new one lands with.
    for (const p of w.where('planet', p => p.settled_at && ['owned', 'caretaker'].includes(p.status))) {
      settle(w, p); const q = p.queue[0], j = q?.job && w.get('job', q.job); if (j) { const end = w.now() + work(w, p, w.D.row('buildings', q.row)).ms; if (end < j.ends_at) w.retime(j, end); }
      const pr = w.find('project', x => x.place === p.id && x.kind === 'planet'); if (pr) {
        repace(w, pr); const s = stepRow(w, pr.step), needs = w.D.bill(s.materials); pr.done = pr.done / pr.days * s.days; pr.days = s.days;
        for (const g of Object.keys(needs)) { const over = Math.max(0, (pr.got[g] ?? 0) - needs[g]); if (over) { pr.got[g] -= over; p.stock[g] = (p.stock[g] ?? 0) + over; } } pr.needs = needs; if (pr.job) repace(w, pr); else tryFinish(w, pr);
      }
      if (p.owner && supply(w, p)) alert(w, p.owner, `A supply ship has landed on ${p.name}. There is material to build with.`, { kind: 'good', screen: 'industry' });
    }
    // The first chapter for governors asks for something else now, so what was counted toward the old one is dropped.
    for (const me of w.where('player', x => x.role === 'governor' && (x.main?.n ?? 1) <= 2 && x.main?.pr)) me.main.pr = {};
    // Kinds of world that did not exist when this map was made take over a fair share of the empty ones.
    const kinds = w.D.rows('planet_types').filter(t => t.starter), free = freeWorlds(w); for (const t of kinds) if (!w.find('planet', p => p.type === t.id)) for (let n = Math.ceil(free.length / kinds.length); n > 0 && free.length; n--) { const p = free.splice(w.int(0, free.length - 1), 1)[0]; p.type = t.id; p.pop = t.pop; }
    w.U.rev = SAVE_REV;
  }); return true;
}
