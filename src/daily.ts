// The host's own rounds: once a day and once an hour, in universe time.
import { World, onJob, on, DAY, HOUR, type Rec } from './world.ts';
import { alert, owe, trust, cr, shipOf, spend, news } from './people.ts';

onJob('daily', w => { w.job('daily', w.now() + DAY); w.emit('day'); });
onJob('scan', w => { w.job('scan', w.now() + w.D.rules.mission.scan_hours * HOUR); w.emit('hour'); });

on('day', w => {
  const M = w.D.rules.money, t = w.now();
  for (const p of w.where('player', p => !p.removed)) {
    if (p.trust < 100 && t - Math.max(p.trust_broken ?? 0, p.trust_up ?? p.joined_at) >= 7 * DAY) { p.trust_up = t; trust(w, p, w.D.rules.trust.weekly); }
    const d = p.debts?.republic ?? 0; if (d > 0) { owe(w, p, 'republic', Math.max(1, d * M.fine_growth_per_day)); if (d > M.fine_patrol_at && !p.fined) { p.fined = true; alert(w, p.id, `You owe the Republic ${cr(d)}. Patrols have been told.`, { kind: 'warn', screen: 'record' }); } } else p.fined = false;
    if (p.debts?.dark && p.debts.dark_due <= t) w.emit('collectors', { player: p });
  }
  for (const c of w.all('company')) if (c.trust < 100 && t - Math.max(c.trust_broken ?? 0, c.trust_up ?? c.founded_at) >= 7 * DAY) { c.trust_up = t; trust(w, c, w.D.rules.trust.weekly); }
  if (w.all('derelict').length < 40 && w.chance(w.D.rules.planet.derelict_chance_per_day)) w.add('derelict', { point: w.pick(w.where('point', p => !p.hidden && p.id !== w.U.earth)).id, name: `Drifting ${w.pick(w.D.rows('ships').slice(0, 7)).name}`, trap: w.chance(0.3) ? w.pick(['pirate', 'republic']) : null, value: w.int(800, 9000), found_by: [] });
});

/** Collectors take cargo first, then money, then the ship itself (spec 3.4). */
on('collectors', (w, { player: p }: { player: Rec }) => {
  const owed = p.debts.dark, s = shipOf(w, p), worth = s ? Object.entries(s.cargo).reduce((a, [g, q]: any) => a + q * w.D.good(g).price, 0) : 0;
  if (s && worth >= owed) { s.cargo = {}; s.cost = {}; s.stolen = {}; owe(w, p, 'dark', -owed); alert(w, p.id, 'Collectors came aboard while you were not looking. The hold is empty and the debt is settled.', { kind: 'danger', screen: 'record' }); }
  else if (p.credits >= owed) { spend(w, p, owed, 'Taken by collectors'); owe(w, p, 'dark', -owed); alert(w, p.id, `Collectors took ${cr(owed)}. The debt is settled.`, { kind: 'danger', screen: 'record' }); }
  else if (s) { owe(w, p, 'dark', -owed); alert(w, p.id, 'Collectors took your ship to settle the debt.', { kind: 'danger', screen: 'pod' }); w.emit('lose_ship', { player: p, ship: s, why: 'Collectors took it to settle a debt.' }); news(w, `${p.name} lost a ship to collectors.`, s.point, 'crime'); }
  else p.debts.dark_due = w.now() + 7 * DAY;
});
