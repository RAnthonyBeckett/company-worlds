import { replies } from './faces.ts';
import { runRisk } from './pursuit.ts';
// Missions, contracts and event cards.
import { screen, act, go, num, until, N, cr, text, urgent, homePanels, above, slots, type Panel } from './screens.ts';
import { cost, course } from './job_routes.ts';
import { level, pointName, shipOf, membership, company } from './people.ts';
import { mainRow, openSide, sphereJobs, progress, told, checkState } from './missions.ts';
import { cardRow, fill, cannotChoose, oddsFor } from './events.ts';
import { TYPES, says, mayTake, partyName } from './contracts.ts';
import type { Rec, World } from './world.ts';

const main = (w: World, me: Rec): any => { const r = mainRow(w, me); if (!r) return null; const p = progress(w, me, r.goal, me.main?.pr); return { r: { ...r, ...told(w, me, r) }, ...p, open: level(w, me) >= r.level }; };
homePanels.push(({ w, me }) => {
  const P: Panel[] = [];
  const m = main(w, me); if (m) P.push({ k: 'text', title: `Main mission: ${m.r.name}`, lines: [m.r.text, m.open ? (m.need > 1 || m.r.goal.hold_days ? `${m.text}.` : '') : `Opens at level ${m.r.level}.`].filter(Boolean), actions: m.open ? [go('Go to it', m.r.screen)] : [] }); return P;
});
/** The step a new player is on, at the top of Home and of the screen it is about. */
above.push(({ w, me }, id) => {
  const T = w.D.t.missions.tutorial[me.seat], t = T[me.tutorial]; if (!(me.tutorial >= 0) || !t || (id !== 'home' && id !== t.screen)) return [];
  return [{ k: 'text', first: true, title: `Learning the job, step ${me.tutorial + 1} of ${T.length}: ${t.name}`, lines: [t.text], actions: [...(id === t.screen ? [] : [{ ...go(`Open ${w.D.t.screens.byId.get(t.screen).name}`, t.screen), kind: 'primary' } as any]), ...(t.button ? [act(t.button, 'tutorial_next', {}, id === t.screen ? { kind: 'primary' } : {})] : []), act('Skip the tutorial', 'tutorial_skip')] } as any];
});
urgent.push(({ w, me }) => { const c = w.find('event_card', c=>c.player===me.id && c.row==='hail') ?? w.where('event_card', c => c.player === me.id && w.D.t.events.byId.get(c.row).hours <= 1)[0]; return c ? { screen: 'event', q: { id: c.id, pinned:c.row==='hail' } } : null; });
/** Mission cards, the same on every screen that shows them. */
export const cards = (w: World, me: Rec, l: Rec[], title: string): Panel => ({ k: 'cards', title, items: l.map(m => { const r = w.D.t.missions.byId.get(m.row), p = r.goal ? progress(w, me, r.goal, m.pr, m.data) : null; return { title: m.name, text: m.text, meta: [[w.D.t.job_routes.here,cost(w,me,m)],['Pays', [m.reward.credits ? cr(m.reward.credits) : '', m.reward.trust ? `trust +${m.reward.trust}` : '', m.reward.align ? `alignment +${m.reward.align}` : ''].filter(Boolean).join(', ') || 'It depends'], ['Time left', until(m.ends_at)], ['Risk', r.risk], ['What it costs you', r.cost], ...(m.state === 'active' && p && (p.need > 1 || r.goal.hold_days) ? [['So far', p.text]] : [])] as any, actions: m.card ? [go('Answer it', 'event', { id: m.card })] : m.state === 'offered' ? [act('Accept', 'mission_take', { id: m.id }, { kind: 'primary' }), act('Decline', 'mission_drop', { id: m.id })] : [...course(w,me,m), go('Go to it', m.data.point ? 'map' : r.screen ?? 'home', m.data.point && w.get('point', m.data.point) ? { sel: w.get('point', m.data.point)!.n } : m.data.place && r.screen === 'map' ? { sel: w.get('point', (w.get('planet', m.data.place) ?? w.get('station', m.data.place))?.point)?.n } : {}), act('Drop it', 'mission_drop', { id: m.id }, { confirm: 'Dropping it costs one point of trust.' })] }; }) });
above.push(({w,me},id)=>{
  if(id!=='jobs') return [];
  const T=w.D.t.job_routes;
  const active=w.where('mission',m=>m.player===me.id && m.state==='active');
  const taken=w.where('contract',k=>k.taker===me.id && k.state==='taken');
  return [...(active.length?[cards(w,me,active,T.mine)]:[]),
    ...(taken.length?[{k:'cards',title:T.contracts,items:taken.map(k=>({
      title:k.title,text:says(w,k),meta:[[T.here,cost(w,me,k)],['Time left',until(k.ends_at)],['Pays',cr(k.reward-(k.paid??0))]],
      actions:[...course(w,me,k),...(k.good?[act('Hand over goods','contract_deliver',{id:k.id})]:[]),go('Contracts','missions',{tab:'contracts'})]
    }))}]:[])];
});
screen('missions', ({ w, me, q }) => {
  const tab = ['main', 'side', 'contracts', 'post'].includes(q.tab) ? q.tab : 'main', P: Panel[] = [{ k: 'tabs', on: tab, tabs: [['main', 'Main'], ['side', 'Side'], ['contracts', 'Contracts'], ['post', 'Post one']].map(([id, label]) => ({ id, label, q: { tab: id } })) }];
  if (tab === 'main') { P.push({k:'text',lines:[],actions:[go(w.D.row('screens','jobs').name,'jobs')]}); const m = main(w, me), all = w.D.rows('missions').filter(r => r.main === me.role); if (m) P.push({ k: 'bars', title: m.r.name+' · '+cost(w,me,m.r), items: [{ label: m.r.text, value: m.have, max: m.need, text: m.text }], actions: m.open ? [go('Go to it', m.r.screen)] : [] }); P.push({ k: 'table', title: 'Ten chapters', head: ['Level', 'Goal', ''], rows: all.map(r => ({ ...r, ...told(w, me, r) }) as Rec).map(r => [r.level, { t: r.name, sub: r.text }, r.level < (me.main?.n ?? 1) ? 'Done' : r.level === (me.main?.n ?? 1) ? (m.open ? 'Now' : 'Not yet') : '']) }); }
  if (tab === 'side') { const jobs = sphereJobs(w, me); if (jobs.length) P.push(cards(w, me, jobs, 'The works')); P.push(cards(w, me, openSide(w, me), 'On offer and under way')); }
  if (tab === 'contracts') {
    const mineK = w.where('contract', k => k.taker === me.id && k.state === 'taken'), posted = w.where('contract', k => k.poster === me.id && ['open', 'taken'].includes(k.state)), prot = w.where('contract', k => k.type === 'protection' && (k.payer === me.id || k.payee === me.id) && ['offer', 'active'].includes(k.state)), s = shipOf(w, me);
    if (prot.length) P.push({ k: 'table', title: 'Protection', head: ['Deal', 'Each week', ''], rows: prot.map(k => [cost(w,me,k)+' · '+says(w, k), cr(k.reward), k.state === 'offer' ? (k.payer === me.id ? [act('Sign', 'deal_answer', { id: k.id, yes: true }), act('Refuse', 'deal_answer', { id: k.id })] : 'Waiting for them') : [act('Break the deal', 'contract_break', { id: k.id }, { kind: 'danger', confirm: k.payee === me.id ? 'Breaking a protection deal costs 30 trust, and 20 alignment if they are good people.' : 'Refusing to pay costs 15 trust, and they are free to attack you.' })]]) });
    if (mineK.length) P.push({ k: 'table', title: 'Yours to finish', head: ['Contract', 'Left', 'Pays', ''], rows: mineK.map(k => [{ t: k.title, sub: cost(w,me,k)+' · '+says(w, k) + (k.good && k.given ? ` ${k.given} given.` : '') }, until(k.ends_at), cr(k.reward - (k.paid ?? 0)), [...course(w,me,k), ...(k.good ? [act('Hand over goods', 'contract_deliver', { id: k.id })] : []), act('Break it', 'contract_break', { id: k.id }, { kind: 'danger', confirm: 'Breaking a contract costs 15 trust, and 10 alignment if the other side was good.' })]]) });
    P.push({ k: 'table', title: 'The board', head: ['Contract', 'From', 'Pays', 'Gone in', ''], rows: w.where('contract', k => k.state === 'open' && k.poster !== me.id && k.target !== me.id).sort((a, b) => b.made_at - a.made_at).slice(0, 40).map(k => { const no = mayTake(w, me, k); return [{ t: k.title, sub: cost(w,me,k)+' · '+says(w, k) }, { t: partyName(w, k.by), sub: k.trust_needed ? `wants trust ${k.trust_needed}` : '' }, cr(k.reward), until(k.ends_at), [act('Take', 'contract_take', { id: k.id }, { kind: 'primary', off: no ?? undefined, confirm: `${says(w, k)} Breaking it later costs 15 trust.` }), act('Haggle', 'contract_haggle', { id: k.id }, { off: no ?? (k.tried?.[me.id] ? 'You already tried' : undefined), fields: [num('reward', 'Your price', Math.round(k.reward * 1.15), Math.round(k.base * (1 + w.D.rules.contract.haggle_max)))] })]]; }), empty: 'The board is empty for now.', note: s ? '' : 'Contracts for ships need a captain.' });
    if (posted.length) P.push({ k: 'table', title: 'Posted by you', head: ['Contract', 'State', 'Held', ''], rows: posted.map(k => [{ t: k.title, sub: cost(w,me,k)+' · '+says(w, k) }, k.state === 'open' ? (k.counter ? `${partyName(w, k.counter.by)} asks ${cr(k.counter.reward)}` : 'Open') : `Taken by ${partyName(w, k.taker)}`, cr(k.reward), k.state === 'open' ? [...(k.counter ? [act('Agree', 'contract_counter', { id: k.id, yes: true }), act('No', 'contract_counter', { id: k.id })] : []), act('Take it down', 'contract_cancel', { id: k.id })] : []]) });
  }
  if (tab === 'post') {
    const t = TYPES[q.type] && q.type !== 'protection' ? q.type : 'haul', here = [...w.where('planet', p => p.owner === me.id), ...w.where('station', x => x.owner === me.id), ...(shipOf(w, me)?.docked ? [w.get('station', shipOf(w, me)!.docked) ?? w.get('planet', shipOf(w, me)!.docked)!] : [])], c = company(w, me), pr = c ? w.where('project', p => p.company === c.id && p.kind !== 'planet') : [], F: any[] = [];
    P.push({ k: 'tabs', on: t, tabs: Object.entries(TYPES).filter(([id]) => id !== 'protection').map(([id, x]) => ({ id, label: x.name, q: { tab: 'post', type: id } })) }); const N1 = TYPES[t].needs; if (N1.includes('good')) F.push({ id: 'good', label: 'Good', type: 'select', options: w.D.rows('goods').map(g => [g.id, g.name]) }, num('qty', t === 'supply' ? 'How many each week' : 'How many', 100), { id: 'place', label: 'Bring it to', type: 'select', options: [...pr.map(p => [p.id, `The works: ${p.title}`]), ...here.map(p => [p.id, p.name])] }); if (t === 'escort') F.push(num('to', 'Escort from where you are to point number', 1)); if (t === 'bounty') F.push({ id: 'target', label: 'Whose ship', type: 'text' }); if (t === 'privateer') F.push(num('count', 'Wanted ships to destroy', 1, 20));
    if (t === 'salvage') F.push({ id: 'wreck', label: 'Wreck', type: 'select', options: w.where('derelict', d => d.found_by.includes(me.id)).map(d => [d.id, `${d.name}, ${pointName(w, d.point)}`]) }); F.push(num('reward', 'Payment, held until it is done', 1000), num('days', 'Days', 4, 30), num('trust', 'Least trust you accept', 0, 90, 0)); if (membership(w, me)?.rank === 'officer') F.push({ id: 'company', label: 'Pay from the company treasury', type: 'check', value: false });
    P.push(F.some(f => f.type === 'select' && !f.options.length) ? text(t === 'salvage' ? 'Scan and find a wreck first.' : 'You need somewhere for the goods to go: your own place, or a dock.') : { k: 'form', title: TYPES[t].name, order: 'contract_post', args: { type: t }, fields: F, submit: 'Post it' });
  } return { panels: P };
});
screen('event', c => {
  const { w, me, q } = c, all = w.where('event_card', x => x.player === me.id), x = all.find(e => e.id === q.id) ?? all[0]; if (!x) return { title: 'Nothing waiting', panels: [text('Nobody needs an answer from you just now.')] }; const r = cardRow(w, x.row), pic = slots(c, { event: 'card', seat: me.seat })[0];
  if(x.row==='hail'||x.row==='inspection') return {title:r.name,panels:[
    {k:'signal',first:true,face:x.face&&c.art.picture({avatar:x.face.avatar}),name:x.face?.name??r.name,regular:x.face?.regular,
      lines:[x.line??fill(r.text,x.data)],actions:replies(w,x).map((h:any)=>act(h.fx?.run?h.label+' · '+runRisk(w,me,x):h.label+
      (h.need?.credits?' · '+cr(h.need.credits):h.fx?.toll?' · '+w.D.t.faces.ask+' '+cr(h.fx.minimum??w.D.t.faces.toll):''),'choose',{id:x.id,choice:h.id},{off:cannotChoose(w,me,h)??undefined}))},
    {k:'stats',items:r.choices.map((h:any)=>[h.label,h.known])},
    {k:'stats',items:[['Time to answer',until(x.ends_at)],['If you say nothing',r.choices.find((h:any)=>h.id===r.default).label]]}
  ]};
  return { title: r.name, panels: [...(all.length > 1 ? [{ k: 'tabs', on: x.id, tabs: all.map(e => ({ id: e.id, label: cardRow(w, e.row).name, q: { id: e.id } })) } as Panel] : []), ...(pic ? [{ k: 'slot', slot: pic } as Panel] : []), { k: 'text', lines: [fill(r.text, x.data)] }, { k: 'cards', items: r.choices.map((h: any) => ({ title: h.label, text: h.known, meta: h.odds ? [oddsFor(w, me, h)[0].p >= 0.7 ? 'Likely to go well.' : oddsFor(w, me, h)[0].p >= 0.45 ? 'Could go either way.' : 'Likely to go badly.'] : [], actions: [act('Choose this', 'choose', { id: x.id, choice: h.id }, { off: cannotChoose(w, me, h) ?? undefined, confirm: h.confirm })] })) }, { k: 'stats', items: [['Time to answer', until(x.ends_at)], ['If you say nothing', r.choices.find((h: any) => h.id === r.default).label]] }] };
});
export { checkState, type Rec };
