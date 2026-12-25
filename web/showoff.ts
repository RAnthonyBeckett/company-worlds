// The panels for showing off. Everything a player wrote goes in as text through h, never as HTML.
type Any = any;
export const showing = (h: Any, mini: Any, acts: Any, local: (t: number) => string): Record<string, (p: Any, k: string) => Any> => ({
  boards: p => h('div', { class: 'boards' + (p.thin ? ' thin' : ''), 'aria-label': 'Advertisements' }, p.items.map((b: Any) => h('div', { class: 'board' }, b.logo ? h('img', { src: b.logo, alt: '' }) : null, h('div', {}, h('b', {}, b.name), h('p', {}, b.slogan))))),
  posters: (p, k) => h('div', { class: 'posters' }, p.items.map((x: Any, i: number) => h('div', { class: 'poster' }, h('strong', {}, 'Wanted'), h('div', { class: 'face' }, mini([x.pic], x.name)), h('b', {}, x.name), h('span', { class: 'sum' }, x.amount), h('p', {}, x.text), x.quote ? h('q', {}, x.quote) : null, acts(x.actions, `${k}.${i}`)))),
  notices: p => h('div', { class: 'notices' }, p.items.map((n: Any) => h('p', {}, n.text, h('span', { class: 'dim' }, n.from)))),
  shelf: p => [h('div', { class: 'shelf' }, p.items.map((t: Any) => h('div', { class: 'trophy' + (t.top ? ' gold' : t.best ? '' : ' none') }, h('i', { 'aria-hidden': 'true' }), h('span', {}, t.name), h('b', {}, t.best ?? 'Dust'), h('span', { class: 'dim' }, t.top ? 'Best in the universe' : t.at ? local(t.at) : 'Nothing yet')))), h('p', { class: 'hint' }, p.note)],
});
