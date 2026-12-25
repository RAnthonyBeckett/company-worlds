// Showing off: billboards, wanted posters, trophies, small ads and singing telegrams.
import { World, refuse, clamp, on, onJob, DAY, HOUR, type Rec } from './world.ts';
import { order, earn, spend, cr, alert, alertCompany, news, company, membership } from './people.ts';
import { above, act, go, num, when, until, N, jumps, type Ctx, type Panel } from './screens.ts';
import { ownPicture, pictureUrl } from './pictures.ts';
import { byName, clean, slow } from './comms.ts';
import { wholeNumber } from './market.ts';
import { hostActs, hostAds } from './host.ts';
import { recordPanels } from './screens_captain.ts';

const T = (w: World) => w.D.t.showoff;
const words = (w: World, t: any, most: number) => clean(w, t).slice(0, most).trim();
const fill = (s: string, o: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');

// ---- billboards: a company rents a board by the day, paid in advance out of its treasury
export const boards = (w: World): Rec[] => w.where('board', b => b.ends_at > w.now() && w.get('company', b.company)).sort((a, b) => b.rate - a.rate || a.from - b.from);
/** Takes a board down and gives back the money for the time it did not hang there. */
function takeDown(w: World, b: Rec, why: string): number {
  const c = w.get('company', b.company), back = clamp(Math.floor(b.paid * (b.ends_at - w.now()) / (b.ends_at - b.from)), 0, b.paid);
  if (c && back) earn(w, c, back, why); w.drop('board', b.id); if (b.job) w.drop('job', b.job); return back;
}
order('board_rent', (w, me, a) => {
  const c = company(w, me) ?? refuse('You are not in a company.'), B = T(w).boards; if (membership(w, me)!.rank !== 'officer') refuse('Only an officer can rent a board.');
  const slogan = words(w, a.slogan, B.slogan_length), rate = wholeNumber(a.rate, 'price'), days = clamp(Math.round(Number(a.days) || 1), 1, B.most_days); if (rate < B.least_per_day) refuse(`A board costs at least ${cr(B.least_per_day)} a day.`);
  const old = w.find('board', b => b.company === c.id); if (old) takeDown(w, old, 'Billboard changed, rest of the rent');
  const up = boards(w); if (up.length >= B.slots) {
    const low = up[up.length - 1]; if (rate <= low.rate) refuse(`Every board is taken. More than ${cr(low.rate)} a day gets you one.`);
    const back = takeDown(w, low, 'Billboard outbid, rest of the rent'); alertCompany(w, low.company, `${c.name} paid more for your billboard. ${cr(back)} is back in the treasury.`, { kind: 'warn', screen: 'news', q: { tab: 'ads' } });
  }
  const paid = rate * days; spend(w, c, paid, `Billboard for ${days} day${days === 1 ? '' : 's'}`); const b = w.add('board', { company: c.id, by: me.id, slogan, rate, paid, from: w.now(), ends_at: w.now() + days * DAY }); b.job = w.job('board', b.ends_at, { board: b.id }).id;
  return { msg: `It is up. ${cr(paid)} paid.`, open: 'news', q: { tab: 'news' } };
});
order('board_drop', (w, me) => { const c = company(w, me) ?? refuse('You are not in a company.'), b = w.find('board', b => b.company === c.id) ?? refuse('You have no board.'); if (membership(w, me)!.rank !== 'officer') refuse('Only an officer can take it down.'); return `Down it comes. ${cr(takeDown(w, b, 'Billboard taken down, rest of the rent'))} is back in the treasury.`; });
onJob('board', (w, j) => { const b = w.get('board', j.board); if (b) { w.drop('board', b.id); alertCompany(w, b.company, 'Your billboard has run its time.', { screen: 'news', q: { tab: 'ads' } }); } });
/** What hangs there now. With no player's advert up, the usual companies fill the space, and change every few hours. */
export function hanging(w: World): any[] {
  const up = boards(w); if (up.length) return up.map(b => { const c = w.get('company', b.company)!; return { name: c.name, slogan: b.slogan, logo: pictureUrl(w, c.picture) }; });
  const F = T(w).fillers, at = Math.floor(w.now() / (6 * HOUR)); return Array.from({ length: Math.min(T(w).boards.slots, F.length) }, (_, i) => ({ ...F[(at + i * 3) % F.length], logo: null }));
}
above.push(({ w }, id) => { if (id !== 'market') return []; const l = hanging(w); return [{ k: 'boards', thin: true, items: [l[Math.floor(w.now() / HOUR) % l.length]] }]; });

// ---- wanted posters: whatever bounties are open on a player, added up
const prices = (w: World) => { const m = new Map<string, number>(); for (const k of w.where('contract', k => k.type === 'bounty' && ['open', 'taken'].includes(k.state))) { const p = w.get('player', k.target); if (p && !p.removed) m.set(p.id, (m.get(p.id) ?? 0) + k.reward); } return m; };
const crime = (w: World, p: Rec): string => { const c = T(w).crimes.find((c: any) => !c.stat || count(p, c.stat) >= c.least); return fill(c.text, { n: N(count(p, c.stat)) }).replace('For 1 raids', 'For 1 raid').replace('1 ships of', '1 ship of').replace('1 ships that are', '1 ship that is'); };
const count = (p: Rec, k: string): number => p.feats?.[k]?.n ?? p.stats?.[k] ?? 0;
export function posters({ w, me, art }: Ctx): Panel[] {
  const l = [...prices(w)].map(([id, n]) => [w.get('player', id)!, n] as const).sort((a, b) => b[1] - a[1]).slice(0, 6); if (!l.length) return [];
  return [{ k: 'posters', title: 'Wanted', items: l.map(([p, n]) => ({ name: p.name, pic: ownPicture(w, p) ?? art.picture({ avatar: p.avatar }), amount: cr(n), text: crime(w, p), quote: me.muted?.includes(p.id) ? null : p.poster_quote ?? null,
    actions: p.id === me.id ? [act(p.poster_quote ? 'Change your words' : 'Add your own words', 'poster_quote', {}, { fields: [{ id: 'text', label: 'Under your poster', type: 'text', value: p.poster_quote ?? '', max_length: T(w).quote_length }] })] : [] })), actions: [go('Put a price on somebody', 'missions', { tab: 'post', type: 'bounty' })] }];
}
order('poster_quote', (w, me, a) => { if (!prices(w).has(me.id)) refuse('Nobody has put a price on you. Work on that first.'); const t = words(w, a.text, T(w).quote_length); slow(w, me); me.poster_quote = t; return 'It is on the poster. They spelled your name right, too.'; });

// ---- trophies: the best of each player, and who holds each record
const rowOf = (w: World, id: string) => T(w).records.find((r: any) => r.id === id);
const says = (r: any, n: number) => (r.unit === 'cr' ? cr(n) : r.unit === 'jumps' ? jumps(n) : `${N(n)} ship${n === 1 ? '' : 's'}`);
export function holder(w: World, id: string): { p: Rec; n: number; t: number } | null { let best: any = null; for (const p of w.all('player')) { const f = p.feats?.[id]; if (p.removed || !f) continue; if (!best || f.n > best.n || (f.n === best.n && f.t < best.t)) best = { p, n: f.n, t: f.t }; } return best; }
export function feat(w: World, me: Rec | undefined, id: string, n: number) {
  n = Math.round(n); if (!me || me.npc || !(n > (me.feats?.[id]?.n ?? 0))) return; const r = rowOf(w, id), top = holder(w, id); (me.feats ??= {})[id] = { n, t: w.now() };
  if (!top || n <= top.n || n < r.told_from || (r.count && top.p.id === me.id)) return; if (top.p.id !== me.id) alert(w, top.p.id, `${me.name} has taken your record: ${r.name.toLowerCase()}.`, { kind: 'warn', screen: 'news', q: { tab: 'ranks' }, key: 'record-' + id });
  const told = (w.U.records_told ??= {}); if (told[id] !== undefined && w.now() - told[id] < DAY) return;
  told[id] = w.now(); news(w, fill(r.news, { name: me.name, n: says(r, n) }));
}
on('gambled', (w, { player, won }) => { if (won > 0) feat(w, player, 'win', won); else feat(w, player, 'loss', -won); });
on('sold', (w, { player, profit }) => feat(w, player, 'trade', profit)); on('salvaged', (w, { player, value }) => feat(w, player, 'salvage', value ?? 0));
on('looted', (w, { player, hot }) => { if (player && hot) feat(w, player, 'robbed', (player.feats?.robbed?.n ?? 0) + 1); });
on('order', (_, { player, name }) => { if (name === 'travel' && player.run) player.run = 0; });
on('arrive', (w, { player, last }) => { if (!player) return; player.run = (player.run ?? 0) + 1; if (last) { feat(w, player, 'trip', player.run); player.run = 0; } });
// A price has to stand until the hour turns before it counts.
on('hour', w => { for (const [id, n] of prices(w)) feat(w, w.get('player', id), 'wanted', n); });
export function shelf(w: World, me: Rec): Panel { return { k: 'shelf', title: 'Trophy shelf', items: T(w).records.map((r: any) => { const f = me.feats?.[r.id], h = holder(w, r.id); return { name: r.name, best: f ? says(r, f.n) : null, at: f?.t ?? null, top: !!f && h?.p.id === me.id }; }), note: 'Gold means nobody in this universe has done better. Dust means you have not tried.' }; }
recordPanels.push(({ w, me }) => [shelf(w, me)]);
export function records(w: World): Panel { return { k: 'table', title: 'Records', head: ['Record', 'Held by', 'Mark', 'Since'], rows: T(w).records.map((r: any) => { const h = holder(w, r.id); return h ? [r.name, { t: h.p.name, sub: company(w, h.p)?.name ?? '', pic: pictureUrl(w, h.p.picture) }, says(r, h.n), when(h.t)] : [r.name, 'Nobody yet', '', '']; }) }; }

// ---- small ads: paid by the line, up for a day
const notices = (w: World, me: Rec): Rec[] => w.where('notice', n => n.ends_at > w.now() && !n.hide?.includes(me.id) && (n.anon || !me.muted?.includes(n.by))).sort((a, b) => b.t - a.t);
order('notice_post', (w, me, a) => {
  const S = T(w).notice, t = clean(w, a.text), lines = Math.ceil(t.length / S.line_length); if (lines > S.most_lines) refuse(`${S.most_lines} lines of ${S.line_length} letters is the most they print.`);
  if (w.where('notice', n => n.by === me.id && n.ends_at > w.now()).length >= S.most_each) refuse('You have enough to say for one day.'); slow(w, me); const cost = lines * S.per_line; spend(w, me, cost, `Small ad, ${lines} line${lines === 1 ? '' : 's'}`);
  // Who has muted the writer is settled now. Otherwise muting people one by one would show who wrote an unsigned ad.
  w.add('notice', { by: me.id, from: me.name, anon: !a.signed, text: t, paid: cost, t: w.now(), ends_at: w.now() + S.hours * HOUR, hide: w.where('player', p => p.muted?.includes(me.id)).map(p => p.id) }); return { msg: `Printed for ${cr(cost)}.`, open: 'news', q: { tab: 'news' } };
});
on('hour', w => { for (const n of w.where('notice', n => n.ends_at <= w.now())) w.drop('notice', n.id); for (const b of w.where('board', b => !w.get('company', b.company))) { w.drop('board', b.id); if (b.job) w.drop('job', b.job); } for (const g of w.where('telegram', g => w.now() - g.t > T(w).telegram.keep_days * DAY)) w.drop('telegram', g.id); });

// ---- singing telegrams
order('telegram', (w, me, a) => {
  const S = T(w).telegram, o = byName(w, a.name); if (o.id === me.id) refuse('Singing to yourself is free.'); if (w.where('telegram', g => g.by === me.id && w.now() - g.t < DAY).length >= S.per_day) refuse('The singer has gone home for the day.');
  const L = T(w).songs.filter((s: any) => s.kind === a.song), s: any = w.pick(L.length ? L : T(w).songs), text = fill(s.text, { to: o.name }); slow(w, me); spend(w, me, S.price, 'Singing telegram'); w.add('telegram', { by: me.id, to: o.id, anon: !a.signed, text, t: w.now() });
  // Somebody who has muted the sender hears nothing, and the sender is not told.
  if (!o.muted?.includes(me.id)) alert(w, o.id, `A man in a small hat sings: "${text}" ${a.signed ? `Paid for by ${me.name}.` : 'He will not say who paid.'}`, { screen: 'news', q: { tab: 'ads' } }); return 'Sung, with feeling.';
});

// ---- the pages
/** The top of the news page. */
export const front = (c: Ctx): Panel[] => { const n = notices(c.w, c.me); return [{ k: 'boards', items: hanging(c.w) }, ...posters(c), ...(n.length ? [{ k: 'notices', title: 'Small ads', items: n.slice(0, 12).map(x => ({ text: x.text, from: x.anon ? 'Name withheld' : x.from })) }] : [])]; };
/** Where adverts, small ads and telegrams are bought. */
export function desk({ w, me }: Ctx): Panel[] {
  const D = T(w), c = company(w, me), officer = c && membership(w, me)?.rank === 'officer', up = boards(w), own = up.find(b => b.company === c?.id), full = up.length >= D.boards.slots, least = own ? own.rate : full ? up[up.length - 1].rate + 1 : D.boards.least_per_day, S = D.notice;
  return [
    { k: 'table', title: 'Billboards', head: ['Company', 'Says', 'A day', 'Left'], rows: up.map(b => [{ t: w.get('company', b.company)!.name, pic: pictureUrl(w, w.get('company', b.company)!.picture) }, b.slogan, cr(b.rate), until(b.ends_at)]), empty: 'No player adverts are up. The usual companies have the space.', actions: own && officer ? [act('Take ours down', 'board_drop', {}, { confirm: 'Take it down? The rent for the days left goes back to the treasury.' })] : [] },
    officer ? { k: 'form', title: own ? 'Change your billboard' : 'Rent a billboard', order: 'board_rent', fields: [{ id: 'slogan', label: 'Slogan', type: 'text', value: own?.slogan ?? '', wide: true, max_length: D.boards.slogan_length }, num('rate', 'Credits a day', least, undefined, D.boards.least_per_day), num('days', 'Days', 3, D.boards.most_days)], submit: 'Put it up' }
      : { k: 'text', title: 'Rent a billboard', lines: [c ? 'An officer of your company can rent one.' : 'Boards are for companies. Found one, or join one.'] },
    { k: 'text', lines: [`There are ${D.boards.slots} boards. They hang on the news page and in every market, with your company logo. The treasury pays in advance. When all are taken, whoever pays most a day keeps theirs, and the one who loses out gets the rest of the rent back.`] },
    { k: 'form', title: 'Small ad', order: 'notice_post', fields: [{ id: 'text', label: 'Your words', type: 'text', value: '', wide: true, max_length: S.line_length * S.most_lines }, { id: 'signed', label: 'Sign it', type: 'check', value: true, hint: 'Unsigned ads hide your name from players, not from the host' }], submit: 'Print it' },
    { k: 'text', lines: [`${cr(S.per_line)} for each line of ${S.line_length} letters. It is on the news page for a day.`] },
    { k: 'form', title: 'Singing telegram', order: 'telegram', fields: [{ id: 'name', label: 'Sing to', type: 'text', value: '' }, { id: 'song', label: 'Song', type: 'select', value: D.song_kinds[0][0], options: D.song_kinds }, { id: 'signed', label: 'Say who paid', type: 'check', value: true, hint: 'The host can always see who' }], submit: 'Send the singer' },
    { k: 'text', lines: [`${cr(D.telegram.price)} a song. We write the words. You have only yourself to blame for the idea.`] },
  ];
}

// ---- the host sees who wrote what, and can take any of it down
hostAds.push(w => { const who = (id: string) => w.get('player', id)?.name ?? 'Somebody gone'; return [
  ...boards(w).map(b => ({ id: b.id, kind: 'Billboard', who: `${w.get('company', b.company)!.name}, by ${who(b.by)}`, text: b.slogan })), ...w.where('notice', n => n.ends_at > w.now()).map(n => ({ id: n.id, kind: n.anon ? 'Small ad, unsigned' : 'Small ad', who: who(n.by), text: n.text })),
  ...w.where('player', p => !p.removed && p.poster_quote).map(p => ({ id: p.id, kind: 'Words on a poster', who: p.name, text: p.poster_quote })), ...w.all('telegram').map(g => ({ id: null, kind: g.anon ? 'Telegram, unsigned' : 'Telegram', who: `${who(g.by)} to ${who(g.to)}`, text: g.text })) ]; });
hostActs.set('drop_ad', (w, a) => {
  const b = w.get('board', a.id), n = w.get('notice', a.id), p = w.get('player', a.id);
  if (b) { const back = takeDown(w, b, 'Billboard taken down by the host, rest of the rent'); alertCompany(w, b.company, `The host has taken your billboard down. ${cr(back)} is back in the treasury.`, { kind: 'warn' }); } else if (n) { w.drop('notice', n.id); alert(w, n.by, 'The host has taken your small ad down.', { kind: 'warn' }); } else if (p?.poster_quote) { p.poster_quote = null; alert(w, p.id, 'The host has taken your words off the poster.', { kind: 'warn' }); } else refuse('That is not there any more.');
  return 'Taken down.';
});
