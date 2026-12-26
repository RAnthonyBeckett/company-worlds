// Companies: founding, codes, ranks, holdings, treaties, and what happens when people leave or go quiet (spec 4.1, 4.2).
import { World, refuse, on, onJob, DAY, HOUR, type Rec } from './world.ts';
import { order, earn, spend, cr, alert, alertCompany, company, membership, mates, idle, news, trust, level, pointName, shipOf } from './people.ts';
import { join as joinInfo, codeHook, starters, sha } from './join.ts';
import { startExtras } from './start_info.ts';
import { colonize, freeWorlds, settle } from './planet.ts';
import { makeStation, settleStation, openOrbits, openHubs } from './station.ts';
import { mine, mustBeFree, takeCargo } from './ship.ts';
import { wholeNumber } from './market.ts';
import { randomInt } from 'node:crypto';

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const cleanCode = (s: string) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const holdings = (w: World, f: (r: Rec) => any): { type: 'planet' | 'station'; r: Rec }[] => [...w.where('planet', f).map(r => ({ type: 'planet' as const, r })), ...w.where('station', s => !s.npc && f(s)).map(r => ({ type: 'station' as const, r }))];
export const companyHoldings = (w: World, cid: string) => holdings(w, r => r.company === cid);
export const holdingsOf = (w: World, pid: string) => holdings(w, r => r.owner === pid);
/** The permanent origin never changes. A founded world the company later took over and handed out counts as granted to that person. */
export const isGranted = (r: Rec) => r.origin === 'granted_by_company' || (!!r.granted_to && r.granted_to === r.owner);
const place = (w: World, id: any) => { const p = w.get('planet', id), s = w.get('station', id); return p ? { type: 'planet' as const, r: p } : s && !s.npc ? { type: 'station' as const, r: s } : refuse('That place is not there.'); };
export const officers = (w: World, cid: string) => w.where('membership', m => m.company === cid && m.rank === 'officer');
export function mine_(w: World, me: Rec, officer = false): { c: Rec; m: Rec } { const c = company(w, me) ?? refuse('You are not in a company.'), m = membership(w, me)!; if (officer && m.rank !== 'officer') refuse('Only an officer can do that.'); return { c, m }; }

// ---- founding and joining
order('found_company', (w, me, a) => {
  if (company(w, me)) refuse('You are already in a company.'); const name = String(a.name ?? '').trim().replace(/\s+/g, ' '); if (!/^[\p{L}\p{N}][\p{L}\p{N} '\-.&]{2,29}$/u.test(name)) refuse('Pick a name of 3 to 30 letters or numbers.');
  if (w.find('company', c => c.name.toLowerCase() === name.toLowerCase())) refuse('That name is taken.'); spend(w, me, w.D.rules.company.found_cost, 'Company papers');
  const c = w.add('company', { name, lead: me.id, founded_at: w.now(), trust: w.D.rules.trust.start, treasury: 0, tax: 0, goal: '', taxes_paid: 0, raided: [], lost: [], stages: 0, tier: 0 }); enter(w, me, c, 'officer'); news(w, `${me.name} has founded ${name}.`, undefined, 'politics'); w.emit('company_founded', { player: me, company: c }); return { msg: `${name} is open for business.`, open: 'company' };
});
export function enter(w: World, me: Rec, c: Rec, rank = 'member') {
  w.add('membership', { company: c.id, player: me.id, rank, joined_at: w.now() }); for (const h of holdings(w,r=>r.owner===me.id||r.sponsor===me.id)) h.r.company = c.id; for (const r of w.where('join_request', r => r.player === me.id)) w.drop('join_request', r.id); w.emit('company_joined', { player: me, company: c });
}
order('ask_join', (w, me, a) => { if (company(w, me)) refuse('You are already in a company.'); const c = w.need('company', a.id, 'company'); if (w.find('join_request', r => r.player === me.id && r.company === c.id)) refuse('They already have your request.'); w.add('join_request', { player: me.id, company: c.id, t: w.now(), note: String(a.note ?? '').slice(0, 160) }); for (const o of officers(w, c.id)) alert(w, o.player, `${me.name} asks to join ${c.name}.`, { screen: 'company' }); return 'Your request is with their officers.'; });
order('answer_join', (w, me, a) => { const { c } = mine_(w, me, true), r = w.need('join_request', a.id, 'request'); if (r.company !== c.id) refuse('That request went to somebody else.'); const p = w.get('player', r.player); w.drop('join_request', r.id); if (!p || company(w, p)) return 'They have already joined somebody.'; if (!a.yes) { alert(w, p.id, `${c.name} said no this time.`, { screen: 'company' }); return 'Turned down.'; } enter(w, p, c); alert(w, p.id, `You are now a member of ${c.name}.`, { kind: 'good', screen: 'company' }); alertCompany(w, c.id, `${p.name} has joined.`, { screen: 'company' }); return `${p.name} is in.`; });

// ---- invitation codes: shown once, stored only as a hash, good for one use
/** Empty places a code may hand over: the company's own, and free worlds under its stations. */
export function vacant(w: World, cid: string): { type: 'planet' | 'station'; r: Rec }[] { const posts = new Set(w.where('station', s => !s.npc && s.company === cid).map(s => s.point)); return holdings(w, r => !r.owner && !r.open && (r.company === cid || (r.status === 'free' && posts.has(r.point)))); }
const liveCode = (w: World, code: string): Rec | undefined => { const h = sha(cleanCode(code)); return w.find('invite_code', i => i.hash === h && !i.used && i.expires_at > w.now()); };
order('gen_code', (w, me, a) => {
  const { c } = mine_(w, me, true), role = w.D.row('roles', String(a.role)); let at: Rec | null = null; if (w.where('invite_code', i => i.company === c.id && !i.used && i.expires_at > w.now()).length >= 30) refuse('Thirty open codes is the limit.');
  if (a.place) { const v = vacant(w, c.id).find(v => v.r.id === a.place) ?? refuse('That place is not free to give.'); if (role.seat !== v.type) refuse(`${v.r.name} needs a ${v.type === 'planet' ? 'governor' : 'commander'}.`); if (w.find('invite_code', i => i.place === v.r.id && !i.used && i.expires_at > w.now())) refuse('There is already a code out for that place.'); at = v.r; }
  const raw = Array.from({ length: 10 }, () => ABC[randomInt(ABC.length)]).join(''); const i = w.add('invite_code', { hash: sha(raw), hint: raw.slice(-2), company: c.id, role: role.id, place: at?.id ?? null, by: me.id, made_at: w.now(), expires_at: w.now() + w.D.rules.invite_days * DAY, used: null }); w.job('code_end', i.expires_at, { code: i.id });
  const show = raw.slice(0, 5) + '-' + raw.slice(5); return { msg: `Code ${show}. It works once, for ${w.D.rules.invite_days} days. Write it down: it is not shown again.`, open: 'company', q: { code: show, code_for: `${role.name}${at ? ' at ' + at.name : ''}` } };
});
onJob('code_end', (w, j) => { const i = w.get('invite_code', j.code); if (i && !i.used) w.drop('invite_code', i.id); });
order('drop_code', (w, me, a) => { const { c } = mine_(w, me, true), i = w.need('invite_code', a.id, 'code'); if (i.company !== c.id || i.used) refuse('That is not an open code of yours.'); w.drop('invite_code', i.id); return 'Code cancelled.'; });
/** Uses a code. Returns true when it also gave the player somewhere to start. */
export function useCode(w: World, me: Rec, code: string): boolean {
  const i = liveCode(w, code) ?? refuse('That code does not work. It may have been used or run out.'); if (w.D.row('roles', i.role).seat !== me.seat) refuse(`That code is for a ${w.D.row('roles', i.role).name}.`); if (company(w, me)) refuse('Leave your company first.');
  if (i.place && holdingsOf(w, me.id).length) refuse('That code comes with a place to run, and you already have one.'); const c = w.need('company', i.company, 'company'); i.used = { by: me.id, t: w.now() }; enter(w, me, c); alertCompany(w, c.id, `${me.name} has joined with your code.`, { kind: 'good', screen: 'company' });
  if (!i.place) return false; const v = place(w, i.place); if (v.r.owner) refuse('Somebody already runs that place.'); grant(w, c, v, me); return true;
}
codeHook.use = useCode;
order('use_code', (w, me, a) => { useCode(w, me, String(a.code ?? '')); return { msg: `Welcome to ${company(w, me)!.name}.`, open: 'home' }; });
startExtras.push((w, code) => { const i = code ? liveCode(w, code) : undefined; if (!i) return {}; const r = w.D.row('roles', i.role); return { invite: { company: w.get('company', i.company)!.name, role: i.role, role_name: r.name, place: i.place ? place(w, i.place).r.name : null, needs_start: !i.place && r.seat !== 'ship' } }; });

// ---- handing out and taking back
export function grant(w: World, c: Rec, v: { type: 'planet' | 'station'; r: Rec }, to: Rec) {
  if (v.type === 'planet') { const own = v.r.origin; settle(w, v.r); colonize(w, v.r, { owner: to, company: c.id, origin: own ?? 'granted_by_company', gov: v.r.gov ?? 'independent' }); v.r.caretaker = null; v.r.sponsor=null; to.known[v.r.point] = 1; } else { settleStation(w, v.r); v.r.owner = to.id; v.r.sponsor=null; v.r.company = c.id; to.station = v.r.id; to.known[v.r.point] = 1; }
  if (v.r.origin !== 'granted_by_company') v.r.granted_to = to.id; v.r.autopilot = false; if (!to.started) { to.started = true; earn(w, to, w.D.rules.money.start_credits * 0.6, 'Starting money'); } alert(w, to.id, `${v.r.name} is yours to run for ${c.name}.`, { kind: 'good', screen: to.seat });
}
/** Takes somebody out of a place. It stays with the company if there is one, or opens to new players. */
export function vacate(w: World, v: { type: 'planet' | 'station'; r: Rec }, keep: Rec | null) {
  const r = v.r, o = w.get('player', r.owner); if (v.type === 'planet') settle(w, r); else settleStation(w, r); r.owner = null; r.sponsor=null; r.granted_to = null; r.autopilot = false;
  if (o) { if (v.type === 'planet') o.planet = w.find('planet', p => p.owner === o.id)?.id ?? null; else o.station = w.find('station', s => s.owner === o.id)?.id ?? null; }
  if (keep) { r.company = keep.id; if (v.type === 'planet') { r.status = 'caretaker'; r.caretaker = w.find('station', s => s.company === keep.id && s.orbits === r.id)?.id ?? null; } }
  else { r.company = null; for (const q of r.queue ?? []) if (q.job) w.drop('job', q.job); r.queue = []; if (v.type === 'planet') { const pr = w.find('project', p => p.place === r.id); if (pr) { if (pr.job) w.drop('job', pr.job); w.drop('project', pr.id); } r.status = 'free'; r.settled_at = null; r.caretaker = null; r.quota = null; r.leaving = null; } else r.open = true; }
}
order('take_back', (w, me, a) => {
  const { c } = mine_(w, me, true), v = place(w, a.id); if (v.r.company !== c.id) refuse('That does not belong to your company.'); const o = w.get('player', v.r.owner) ?? refuse('Nobody is running it.');
  if (!isGranted(v.r)) { const days = idle(w, o) / DAY, need = w.D.rules.absence.takeover_days; if (days < need) refuse(`${o.name} founded ${v.r.name} before joining, so it is theirs. The company may take it only after ${need} days without them; it has been ${Math.floor(days)}.`); }
  vacate(w, v, c); alert(w, o.id, `${c.name} has taken ${v.r.name} back.`, { kind: 'danger', screen: 'pod' }); alertCompany(w, c.id, `${v.r.name} has been taken back from ${o.name}.`, { screen: 'company' }); return { msg: `${v.r.name} is back in company hands.`, open: 'company' };
});
order('assign', (w, me, a) => {
  const { c } = mine_(w, me, true), v = place(w, a.id), to = w.find('player', p => p.name_key === String(a.to ?? '').trim().toLowerCase()) ?? refuse('No player has that name.'); if (v.r.company !== c.id || v.r.owner) refuse('That place is not free to give.'); if (company(w, to)?.id !== c.id) refuse('They are not in your company.'); if (to.seat !== v.type) refuse(`${to.name} does not sit in that kind of chair.`);
  const n = holdingsOf(w, to.id).length; if (n && !(v.type === 'planet' && level(w, to) >= w.D.t.levels.second_world_level)) refuse(`${to.name} already has a place to run.`); grant(w, c, v, to); return `${to.name} now runs ${v.r.name}.`;
});

// ---- leaving
function depart(w: World, p: Rec, c: Rec) {
  const m = membership(w, p)!; for(const h of holdings(w,x=>x.sponsor===p.id&&x.company===c.id))h.r.company=null; for (const h of holdingsOf(w, p.id)) if (h.r.company === c.id) { if (isGranted(h.r)) vacate(w, h, c); else h.r.company = null; } w.drop('membership', m.id); const left = w.where('membership', x => x.company === c.id).sort((a, b) => a.joined_at - b.joined_at);
  if (!left.length) return dissolve(w, c, p); if (c.lead === p.id || !left.some(x => x.rank === 'officer')) succeed(w, c);
  if (p.seat !== 'ship' && !holdingsOf(w, p.id).length) alert(w, p.id, 'You have nowhere to run. You can start again elsewhere with your money and level.', { kind: 'warn', screen: 'pod' });
}
function dissolve(w: World, c: Rec, last: Rec) {
  if (c.treasury > 0) { const n = c.treasury; earn(w, c, -n, 'Company closed'); earn(w, last, n, `Treasury of ${c.name}`); } for (const h of companyHoldings(w, c.id)) vacate(w, h, null); for (const t of ['invite_code', 'join_request'] as const) for (const r of w.where(t, r => r.company === c.id)) w.drop(t, r.id);
  for (const b of w.where('buoy', b => b.company === c.id)) w.drop('buoy', b.id); for (const t of w.where('treaty', t => t.a === c.id || t.b === c.id)) w.drop('treaty', t.id); for (const p of w.where('project', p => p.company === c.id && !p.owner)) { if (p.job) w.drop('job', p.job); w.drop('project', p.id); } news(w, `${c.name} has closed its doors.`, undefined, 'politics'); w.drop('company', c.id);
}
/** Puts the longest-serving active member in charge. */
function succeed(w: World, c: Rec) {
  const all = w.where('membership', m => m.company === c.id).sort((a, b) => a.joined_at - b.joined_at), awake = all.filter(m => idle(w, w.get('player', m.player)!) < w.D.rules.absence.officer_days * DAY), next = awake.find(m => m.rank === 'officer') ?? awake[0] ?? all[0]; if (!next) return; next.rank = 'officer'; if (c.lead !== next.player) { c.lead = next.player; alert(w, next.player, `You now lead ${c.name}.`, { kind: 'good', screen: 'company' }); }
}
order('leave_company', (w, me) => { const { c } = mine_(w, me); depart(w, me, c); alertCompany(w, c.id, `${me.name} has left.`, { screen: 'company' }); return { msg: `You have left ${c.name}.`, open: 'home' }; });
order('kick', (w, me, a) => {
  const { c } = mine_(w, me, true), p = w.need('player', a.id, 'player'), m = membership(w, p); if (m?.company !== c.id) refuse('They are not in your company.'); if (p.id === me.id) refuse('To go yourself, use Leave.'); if (m!.rank === 'officer' && c.lead !== me.id) refuse('Only the lead officer can remove another officer.');
  const n = disown(w, c, p); depart(w, p, c); alert(w, p.id, `${c.name} has removed you.`, { kind: 'danger', screen: 'company' }); alertCompany(w, c.id, `${p.name} has been removed.`, { screen: 'company' }); return `${p.name} is out.${n ? ` ${n} of their kills no longer count against the company.` : ''}`;
});
/** Kills by somebody thrown out within a day stop counting against the company (spec 8). */
export function disown(w: World, c: Rec, p: Rec): number { let n = 0; const t = w.now() - w.D.rules.station.disown_hours * HOUR; for (const s of w.all('sector')) for (const k of s.kills ?? []) if (k.company === c.id && k.by === p.id && k.t >= t) { k.company = null; n++; } if (n) { trust(w, c, n * w.D.rules.station.kill_trust_company); w.emit('disowned', { company: c }); } return n; }
order('promote', (w, me, a) => { const { c } = mine_(w, me, true), m = w.find('membership', m => m.company === c.id && m.player === a.id) ?? refuse('They are not in your company.'); if (m.rank === 'officer') { if (c.lead !== me.id || m.player === me.id) refuse('Only the lead officer can lower an officer, and not themselves.'); m.rank = 'member'; return 'Back to member.'; } m.rank = 'officer'; alert(w, m.player, `You are now an officer of ${c.name}.`, { kind: 'good', screen: 'company' }); return 'Promoted to officer.'; });

// ---- money, goals, treaties
order('donate', (w, me, a) => { const { c } = mine_(w, me), n = wholeNumber(a.qty); spend(w, me, n, `Paid into ${c.name}`); earn(w, c, n, `From ${me.name}`); return `${cr(n)} paid in.`; });
order('pay_member', (w, me, a) => { const { c } = mine_(w, me, true), p = w.need('player', a.id, 'player'), n = wholeNumber(a.qty); if (company(w, p)?.id !== c.id) refuse('They are not in your company.'); spend(w, c, n, `Paid to ${p.name} by ${me.name}`); earn(w, p, n, `From ${c.name}`); if (p.id !== me.id) alert(w, p.id, `${c.name} paid you ${cr(n)}.`, { kind: 'good', screen: 'record' }); return `${cr(n)} paid to ${p.name}.`; });
order('company_goal', (w, me, a) => { const { c } = mine_(w, me, true); c.goal = String(a.goal ?? '').trim().slice(0, 240); c.tax = Math.min(w.D.rules.money.company_tax_max, Math.max(0, Math.round(Number(a.tax) || 0) / 100)); alertCompany(w, c.id, `New company orders: ${c.goal || 'none'}. Company share of profit: ${Math.round(c.tax * 100)}%.`, { screen: 'company', key: 'goal' }); return 'Posted.'; });
on('sold', (w, { player: p, profit }) => { const c = company(w, p); if (!c?.tax || profit <= 0) return; const n = Math.min(p.credits, Math.round(profit * c.tax)); if (n > 0) { spend(w, p, n, `Share of profit to ${c.name}`); earn(w, c, n, `Share from ${p.name}`); } });
order('treaty', (w, me, a) => {
  const { c } = mine_(w, me, true), o = w.need('company', a.id, 'company'); if (o.id === c.id) refuse('You are already on good terms with yourselves.'); const t = w.find('treaty', t => (t.a === c.id && t.b === o.id) || (t.a === o.id && t.b === c.id)); if (t?.signed) refuse('You already have a treaty with them.'); if (t && t.a === c.id) refuse('They have your offer.');
  if (t) { t.signed = w.now(); news(w, `${c.name} and ${o.name} have signed a treaty.`, undefined, 'politics'); alertCompany(w, o.id, `${c.name} signed the treaty.`, { kind: 'good', screen: 'company' }); return 'Signed.'; } if (o.trust < 25) refuse('Nobody signs with a company whose trust is that low.'); w.add('treaty', { a: c.id, b: o.id, t: w.now(), signed: null }); for (const x of officers(w, o.id)) alert(w, x.player, `${c.name} offers you a treaty.`, { screen: 'company' }); return 'Offer sent.';
});
order('end_treaty', (w, me, a) => { const { c } = mine_(w, me, true), t = w.need('treaty', a.id, 'treaty'); if (t.a !== c.id && t.b !== c.id) refuse('That is not yours.'); w.drop('treaty', t.id); if (t.signed) breakTreaty(w, c, w.get('company', t.a === c.id ? t.b : t.a)); return t.signed ? 'The treaty is over, and people have noticed.' : 'Offer withdrawn.'; });
export function breakTreaty(w: World, c: Rec, o: Rec | undefined) { trust(w, c, -15); news(w, `${c.name} has broken its treaty with ${o?.name ?? 'a neighbour'}.`, undefined, 'politics'); if (o) alertCompany(w, o.id, `${c.name} has broken your treaty.`, { kind: 'warn', screen: 'company' }); }
export const treaty = (w: World, a: string | undefined, b: string | undefined) => a && b ? w.find('treaty', t => t.signed && ((t.a === a && t.b === b) || (t.a === b && t.b === a))) : undefined;

// ---- a company's own station, built at a deep-space stop it holds or above one of its worlds
order('build_post', (w, me) => {
  const { c } = mine_(w, me), s = mine(w, me); mustBeFree(w, s); const p = w.get('point', s.point)!; const deep = p.kind === 'deep', below = deep ? null : w.where('planet', x => x.point === p.id && x.company === c.id && x.status !== 'ruin').sort((x, y) => y.tier - x.tier)[0]; if (w.find('station', x => x.point === p.id)) refuse('There is already a station here.'); if (deep ? !w.find('buoy', b => b.point === p.id && b.company === c.id) : !below) refuse(deep ? 'Your company has to hold this stop first.' : 'Your company needs a world of its own in this system first.');
  const bill = w.D.bill(w.D.rules.company.post_materials); for (const [g, n] of Object.entries(bill)) if ((s.cargo[g] ?? 0) < n) refuse(`A small station takes ${Object.entries(bill).map(([g, n]) => `${n} ${w.D.good(g).name.toLowerCase()}`).join(', ')} from your hold.`); for (const [g, n] of Object.entries(bill)) takeCargo(s, g, n);
  const st = makeStation(w, { name: `${below ? below.name + ' Station' : p.name + ' Post'}`, point: p.id, orbits: below?.id ?? null, owner: null, company: c.id, origin: 'granted_by_company' }); w.emit('post_built', { player: me, station: st }); news(w, `${c.name} has built a station at ${pointName(w, p.id)}.`, p.id, 'building'); return `${st.name} is up. It needs a commander: an officer can give it out, or make a code for it.`;
});

// ---- people who go quiet
order('away', (w, me, a) => { const n = Math.min(wholeNumber(a.days, 'days'), w.D.rules.absence.away_max_days); me.away = { from: w.now(), until: w.now() + n * DAY }; return `Marked away for ${n} days. The clocks on your holdings wait. Any order you give ends it.`; });
on('day', w => {
  const A = w.D.rules.absence;
  for (const p of w.where('player', p => !p.removed)) {
    const gone = idle(w, p) / DAY, held = holdingsOf(w, p.id); if (!held.length) continue;
    if (gone >= A.autopilot_days && !p.autopilot) { p.autopilot = true; for (const h of held) h.r.autopilot = true; alert(w, p.id, 'You have been gone two weeks. Your holdings are on autopilot: jobs and defences run, and nothing new is built.', { kind: 'warn', screen: 'home' }); }
    if (gone < A.takeover_days) continue; const c = company(w, p); if (!c) { for (const h of held) { vacate(w, h, null); news(w, `${h.r.name} has been abandoned and is open to newcomers.`, h.r.point, 'world'); } alert(w, p.id, 'You were gone a month, so your holding was opened to new players. Your money and level are safe.', { kind: 'danger', screen: 'pod' }); }
    else for (const h of held) if (!h.r.claimable) { h.r.claimable = true; for (const o of officers(w, c.id)) alert(w, o.player, `${p.name} has been gone a month. The company may take ${h.r.name}.`, { kind: 'warn', screen: 'company' }); }
  }
  for (const c of w.all('company')) if (officers(w, c.id).every(o => idle(w, w.get('player', o.player)!) >= A.officer_days * DAY) || idle(w, w.get('player', c.lead)!) >= A.officer_days * DAY) succeed(w, c);
});
on('back', (w, { player: p }) => { p.autopilot = false; for (const h of holdingsOf(w, p.id)) { h.r.autopilot = false; h.r.claimable = false; } });

/** For somebody whose planet or station is gone: begin again elsewhere, keeping money and level. */
order('start_again', (w, me, a) => { if (me.seat === 'ship') refuse('You need a ship, not a new start.'); if (holdingsOf(w, me.id).length) refuse('You still have a place to run.'); starters.get(me.seat)!(w, me, a); const c = company(w, me); if (c) for (const h of holdingsOf(w, me.id)) { h.r.company = c.id; if (h.r.origin === 'granted_by_company') h.r.granted_to = null; } return { msg: 'A fresh start.', open: 'home' }; });
export { joinInfo, freeWorlds, openOrbits, openHubs, shipOf, mates };
