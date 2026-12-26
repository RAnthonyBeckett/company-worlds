import { World, MIN, refuse, type Rec } from './world.ts';
import { level, shipOf } from './people.ts';
import { newShip, used, mustBeFree, podPort } from './ship.ts';
import { openLinks, visible } from './map.ts';
import { startFight } from './fight.ts';
import { traffic } from './universe.ts';

const fleet = (w: World) => [...w.where('ship', s => s.manual), ...traffic(w)];
const label = (s: Rec) => s.name + ' · ' + s.id;
function targets(w: World, s: Rec) {
  return w.where('ship', t => t.point === s.point && t !== s && !t.docked && !t.trip && !t.battle && !t.siege);
}
export function controls(w: World) {
  const stop = (id: string) => ({ id, name: w.need('point', id).name });
  return {
    words: w.D.t.host.controls, history: w.ledger('host'),
    characters: w.where('player', p => !p.removed).map(p => ({ id:p.id, name:p.name, credits:p.credits,
      level:level(w,p), alignment:p.alignment, trust:p.trust, hull:p.seat === 'ship' ? shipOf(w,p)?.hull ?? '' : undefined })),
    hulls: w.D.rows('ships').map(({id,name}) => ({id,name})),
    kinds: w.D.t.factions.npc_ships.map(({id,name}: Rec) => ({id,name})),
    points: w.where('point', p => !p.hidden).map(p => stop(p.id)),
    ships: fleet(w).map(s => ({ id:s.id, name:label(s), at:stop(s.point).name, manual:s.manual, busy:!!s.battle,
      exits:openLinks(w,s.point).map(stop), targets:targets(w,s).map(t => ({id:t.id,name:label(t)})) })),
  };
}
function change(w: World, a: any, god: boolean) {
  const C = w.D.t.host.controls, p = w.need('player', a.player), rows = w.D.t.levels.rows;
  if (p.removed) refuse(C.invalid);
  if (god) a = { ...C.god, level:rows.at(-1).level, hull:p.seat === 'ship' ? C.god.hull : undefined };
  const changes = [], before = p.credits;
  for (const field of Object.keys(C.fields)) {
    const value = a[field];
    if (value === undefined) continue;
    if (field === 'hull') {
      const h = w.D.rows('ships').find(r => r.id === value);
      if (!h || p.seat !== 'ship') return refuse(C.invalid);
      const s = shipOf(w,p);
      if (!s) {
        const port = podPort(w,p);
        newShip(w,p,h.id,port.point).docked = port.id;
        p.pod = null;
      } else {
        mustBeFree(w,s);
        if (used(s) > h.hold) refuse(C.full);
        for (const g of w.where('gear_item', g => g.ship === s.id).slice(h.slots)) g.ship = null;
        Object.assign(s,{ hull:h.id, hp:h.hull, tank:h.tank, parts:{ shields:100, weapons:100, engines:100, hold:100 } });
        if (!s.named) s.name = p.name + "'s " + h.name;
      }
    } else if (field === 'level') {
      const row = rows.find((r:any) => r.level === value) ?? refuse(C.invalid);
      p.xp = row.xp;
    } else {
      if (!Number.isFinite(value) || (field === 'trust' ? value < 0 || value > C.trust || !Number.isInteger(value*10)
        : !Number.isSafeInteger(value) || (field === 'alignment' && Math.abs(value) > C.alignment))) refuse(C.invalid);
      p[field] = value;
    }
    changes.push(C.fields[field] + ' ' + value);
  }
  if (!changes.length) refuse(C.invalid);
  const msg = [C.stamp,p.name, ...changes].join(' · ');
  if (a.credits !== undefined) w.log(p.id,p.credits-before,p.credits,msg);
  return msg;
}
export function hostOrder(w: World, name:string, a:any): string {
  const C = w.D.t.host.controls;
  if (name === 'skip') {
    if (!Number.isSafeInteger(a.minutes) || a.minutes < 1 || a.minutes > C.max_minutes) refuse(C.invalid);
    return [a.minutes,C.elapsed,w.advance(a.minutes * MIN),C.jobs].join(' ');
  }
  return w.tx(() => {
    if (name === 'character' || name === 'god') return change(w,a,name === 'god');
    if (name === 'add_npc') {
      const F = w.D.t.factions, k = F.npc_ships.find((r: Rec) => r.id === a.kind) ?? refuse(C.invalid);
      if (!visible(w,a.point)) refuse(C.invalid);
      const h = w.D.row('ships', w.pick(k.hulls as string[]));
      const corp = k.side === 'corp' ? w.pick(F.megacorps as any[]) : null;
      const s = w.add('ship',{ npc:k.id, manual:true, name:w.pick(F.ship_names), hull:h.id, owner:null,
        corp:corp?.id ?? null, side:k.side, align:k.align, point:a.point, hp:h.hull, shield:h.shield, cargo:{}, bounty:k.bounty ?? 0 });
      if (k.cargo) s.cargo[corp?.deals_in ?? w.pick(w.D.goods())] = Math.round(h.hold / 2);
      return [C.add,k.name,label(s),w.need('point',s.point).name].join(' · ');
    }
    const s = fleet(w).find(s => s.id === a.ship) ?? refuse(C.invalid);
    if (s.battle || !['auto','hold','move','attack'].includes(a.order)) refuse(C.invalid);
    for (const j of w.where('job', j => j.kind === 'npc_move' && j.ship === s.id)) w.drop('job',j.id);
    s.manual = a.order !== 'auto';
    let dest = w.need('point',s.point).name;
    if (!s.manual) w.job('npc_move',w.now()+w.D.rules.npc.jump_minutes*MIN,{ship:s.id});
    if (a.order === 'move') {
      if (!openLinks(w,s.point).includes(a.point)) refuse(C.invalid);
      s.point = a.point; dest = w.need('point',s.point).name;
      w.emit('npc_arrive',{ship:s,point:s.point});
    }
    if (a.order === 'attack') {
      const t = targets(w,s).find(t => t.id === a.target) ?? refuse(C.invalid);
      startFight(w,{point:s.point,a:[s],b:[t]}); dest = label(t);
    }
    return [label(s),C[a.order],dest].join(' · ');
  });
}
