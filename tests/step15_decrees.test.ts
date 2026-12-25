import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, pass, person, doIt, fresh, refuses, allScreens } from './util.ts';
import { Steward, type Style } from './steward.ts';
import { DAY, HOUR } from '../src/world.ts';
import { hourly, settle } from '../src/planet.ts';

const seat = () => { const { w, c } = makeWorld({ size: 'medium', seed: 11 }), g = person(w, 'governor', { start: { gov: 'republic', type: 'earthlike' } }); w.tx(() => { w.get('player', g.id)!.credits = 50000; }); const P = () => { const p = w.get('planet', fresh(w, 'player', g).planet)!; settle(w, p); return p; }, made = () => Object.values(hourly(w, P()).made).reduce((a, b) => a + b, 0); return { w, c, g, P, made, al: () => fresh(w, 'player', g).alignment }; };
test('three kind orders and three harsh ones, each telling its effect before it is given', () => {
  const { w, g } = seat(), rows = w.D.rows('decrees'); for (const s of ['kind', 'harsh']) assert.equal(rows.filter(r => r.side === s).length, 3); const cards = (allScreens(w, g.id).people as any).panels.filter((p: any) => p.k === 'cards').flatMap((p: any) => p.items); assert.equal(cards.length, 6); for (const c of cards) { assert.ok(c.meta.some((m: any) => m[0] === 'At once')); assert.ok(c.meta.some((m: any) => m[0].startsWith('For '))); assert.match(c.meta.at(-1)[1], /alignment/); assert.equal(c.actions.length, 1); }
});
test('every order acts at once, lasts a while, moves alignment the right way, and cannot be stacked on itself', () => {
  for (const r of seat().w.D.rows('decrees')) {
    const S = seat(), { w, c, g, P } = S, a = S.al(), m = P().morale, u = P().unrest, was = S.made(); doIt(w, g, 'decree', { id: r.id }); assert.ok(r.side === 'kind' ? S.al() > a : S.al() < a, r.id); assert.ok(r.side === 'kind' ? P().morale > m : P().morale < m, r.id); if (r.id === 'crackdown') assert.ok(P().unrest < u); if (r.during.output) assert.ok(r.during.output > 0 ? S.made() > was : S.made() < was, r.id); refuses(() => doIt(w, g, 'decree', { id: r.id }), /Again in/);
    allScreens(w, g.id); pass(w, c, (r.during.hours + (r.after.hours ?? 0) + 1) * HOUR, HOUR); doIt(w, g, 'decree', { id: r.id }); assert.equal(P().decrees.length, 1, 'old ones are cleared away');
  }
});
test('a forced shift lands now and hurts later; cut rations count toward the quota', () => {
  const { w, c, g, P } = seat(), alloy = P().stock.alloy; doIt(w, g, 'decree', { id: 'forced' }); assert.ok(P().stock.alloy > alloy + 50); const h = P().health; pass(w, c, 3 * DAY, HOUR); assert.ok(P().health < h); assert.ok(P().morale < 62); const given = P().quota.given, food = P().stock.food; doIt(w, g, 'decree', { id: 'short' }); assert.ok(P().quota.given > given); assert.ok(P().stock.food < food); const eats = hourly(w, P()).eats; pass(w, c, 3 * DAY + HOUR, HOUR); assert.ok(hourly(w, P()).eats > eats * 1.5, 'full plates again');
});
test('thirty days kind and thirty days harsh both work, and end in different places', { timeout: 240_000 }, () => {
  for (const type of ['desert', 'earthlike']) {
    const run = (style: Style) => { const { w, c } = makeWorld({ size: 'medium', seed: 11 }), s = new Steward(w, c, type, 'republic', style); let early = 0; s.play(30, d => { if (d === 3) early = s.made; }); return { made: s.made, early, unrest: s.felt.unrest / s.felt.hours, health: s.felt.health / s.felt.hours, al: s.me.alignment, tier: s.p.tier, pop: s.p.pop, end: s.p.unrest }; }, K = run('kind'), H = run('harsh'), N = run('plain'); console.log(type, JSON.stringify({ K, H, N }, (_, v) => (typeof v === 'number' ? Math.round(v) : v)));
    assert.equal(K.tier, 6); assert.equal(H.tier, 6); assert.ok(H.early > K.early * 1.3, 'harsh pays off fast'); assert.ok(H.made > N.made && K.made > N.made, 'both beat doing nothing'); assert.ok(H.made / K.made > 0.7 && H.made / K.made < 1.3, 'and neither is far ahead'); assert.ok(H.unrest > K.unrest + 15); assert.ok(H.health < K.health - 15); assert.ok(H.pop < K.pop); assert.ok(H.al < -200 && K.al > 80); assert.ok(H.end < 75, 'hard, but not a rising');
  }
});
