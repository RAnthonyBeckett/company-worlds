// Work on a sphere: one job a stage for every role, growing with the stage, beside the career and never in its place (spec 12.1a).
// The jobs are rows in data/missions.json with a "sphere" part. This file only decides who is offered which, and when.
import { World, on, DAY, type Rec } from './world.ts';
import { alert, alertCompany, company, idle, mates, news, pointName, shipOf } from './people.ts';
import { failed, offer, sphereJobs, dropMission } from './missions.ts';
import { ambush } from './contract_help.ts';
import { burn, help, stepRow } from './project.ts';
import { boom, carryOff, homeSystem, worksOf } from './sphere.ts';
import { shipStats, used } from './ship.ts';

/** The stage a company's sphere work is at: 0 while it gets ready, 1 to 5 while a stage runs, null when there is no work. */
export function stageOf(w: World, c: Rec): number | null { if (c.won || (c.tier ?? 0) < w.D.rules.sphere.known_tier) return null; const p = worksOf(w, c); return p?.kind === 'sphere' ? stepRow(w, p.step).to : (c.stages ?? 0) === 0 ? 0 : null; }
const keyOf = (w: World, c: Rec) => { const s = stageOf(w, c); return s === null ? null : `${c.id}:${s}`; };

export function handOut(w: World) {
  const live = new Set(w.all('company').map(c => keyOf(w, c)).filter(Boolean) as string[]); for (const m of w.where('mission', m => m.job && !live.has(m.data.key))) { if (m.card) w.drop('event_card', m.card); dropMission(w, m); }
  const people = w.where('player', p => !p.removed && idle(w, p) < w.D.rules.sphere.active_days * DAY), rows = w.D.rows('missions').filter(r => r.sphere);
  for (const me of people) if (me.jobs) for (const k of Object.keys(me.jobs)) if (!live.has(k.split('|')[0])) delete me.jobs[k];
  for (const c of w.all('company')) {
    const stage = stageOf(w, c), h = homeSystem(w, c), p = worksOf(w, c), key = keyOf(w, c); if (stage === null || !h) continue;
    for (const me of people) {
      const member = company(w, me)?.id === c.id; if (!member && stage === 0) continue; // nobody outside hears of it before the first stage is news
      for (const r of rows) {
        const S = r.sphere, i = S.stages.indexOf(stage), k = `${key}|${r.id}`; if (i < 0 || !S.roles.includes(me.role) || (S.who !== 'any' && (S.who === 'member') !== member) || (me.jobs?.[k] ?? 0) > w.now()) continue;
        if (sphereJobs(w, me).some(m => m.data.key === key && m.row === r.id)) continue; if (S.officer && w.find('membership', x => x.player === me.id)?.rank !== 'officer') continue;
        offer(w, me, r.id, { key, stage, company: c.name, company_id: c.id, project: p?.id ?? null, works: h.station.id, works_name: h.station.name, works_point: h.station.point, home: me.station ?? null, need: Array.isArray(S.need) ? S.need[i] : S.need });
      }
    }
  }
}
on('hour', handOut); on('sphere_stage_start', w => handOut(w)); on('step_done', w => handOut(w));
const later = (w: World, me: Rec, m: Rec, days: number) => { if (m.job) (me.jobs ??= {})[`${m.data.key}|${m.row}`] = w.now() + days * DAY; };
on('mission_done', (w, { player: me, mission: m }) => { later(w, me, m, 1e5); if (m.job) paidOff(w, me, m); }); on('mission_dropped', (w, { player: me, mission: m }) => later(w, me, m, 1));

/** What a finished job does to the works. Captains and pirates bring a shipment, places save material, and a job against the builders robs the yard. */
function paidOff(w: World, me: Rec, m: Rec) {
  const c = w.get('company', m.data.company_id), p = c && worksOf(w, c), R = w.D.rules.sphere; if (!p || !m.data.stage || p.id !== m.data.project) return;
  if (m.row.startsWith('w_against')) {
    const lost = burn(w, p, R.job_takes[m.data.stage], `${me.name}: ${m.name}`), n = Math.round(Object.values(lost).reduce((a, b) => a + b, 0)); if (n < 1) return; const took = carryOff(w, lost, [me]); boom(w, c!, 'shipment', [me]);
    alertCompany(w, c!.id, `${me.name} got into the yard. ${N(n)} materials are gone.`, { kind: 'danger', screen: 'dyson' }); alert(w, me.id, `${N(n)} materials gone from their yard${took ? `, and ${N(took)} of them are in your hold` : ''}.`, { kind: 'good', screen: 'dyson' }); return;
  }
  const how = me.seat === 'ship' ? 'shipment' : 'saving', n = help(w, p, how, R.job_helps); if (n) alertCompany(w, c!.id, `${me.name} finished "${m.name}". ${how === 'shipment' ? `A shipment of ${N(n)} materials came in with it.` : `The works need ${N(n)} materials less.`}`, { kind: 'good', screen: 'dyson' });
}
const N = (n: number) => n.toLocaleString('en-US');

/** Doing work for somebody else's sphere is what shows an outsider the Dyson screen. */
on('mission_taken', (w, { player: me, mission: m, row: r }) => { if (!m.job) return; if (company(w, me)?.id !== m.data.company_id) me.sphere_seen = true; if (r.news) news(w, r.news.replace('{name}', me.name).replace('{company}', m.data.company).replace('{point}', pointName(w, m.data.works_point)), m.data.works_point, 'sphere'); });

/** A builder's failed job costs the stage some of the material already there, never a finished stage. */
on('mission_failed', (w, { player: me, mission: m, row: r }) => {
  if (!m.job) return; later(w, me, m, 1); const c = w.get('company', m.data.company_id), p = c && worksOf(w, c); if (!r.fail || !p || p.id !== m.data.project || company(w, me)?.id !== c!.id) return; const n = Math.round(Object.values(burn(w, p, w.D.rules.sphere.job_loses[m.data.stage] ?? 0, `Failed: ${m.name}`)).reduce((a, b) => a + b, 0)); if (n) boom(w, c!, 'shipment'); alertCompany(w, c!.id, `${m.name}: it went wrong${n ? `, and ${N(n)} materials went up with it` : ''}. Nothing finished is lost.`, { kind: 'warn', screen: 'dyson' });
});
on('raided', (w, { place }) => { for (const m of w.where('mission', m => m.job && m.state === 'active' && m.data.home === place.id && w.D.t.missions.byId.get(m.row).lost_on === 'raided')) failed(w, w.get('player', m.player)!, m, `${place.name} was overrun`); });

/** Raiders wait for a hold full of what the works need. The row says how many times, how strong, and whether they sit at the works itself. */
on('arrive', (w, { player: me, ship: s, point }) => {
  for (const m of w.where('mission', m => m.job && m.player === me.id && m.state === 'active')) {
    const A = w.D.t.missions.byId.get(m.row).ambush, p = w.get('project', m.data.project); if (!A || !p || (m.data.met ?? 0) >= A.times || used(s) < shipStats(w, s).hold * w.D.rules.mission.danger_cargo_share || !Object.keys(s.cargo).some(g => p.needs[g])) continue; if (A.at_works ? point !== m.data.works_point : !w.chance(w.D.rules.contract.ambush_chance)) continue;
    if (ambush(w, me, s, 'raider', 'They want what you are carrying', Math.min(10, Math.max(1, w.D.row('ships', shipOf(w, me)!.hull).level + A.over)), A)) { m.data.met = (m.data.met ?? 0) + 1; return; }
  }
});
