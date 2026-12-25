// The name and tagline come from data/game.json and nowhere else.
import { readFileSync, writeFileSync } from 'node:fs';
import type { Data } from './data.ts';

const safe = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
/** Puts the name into the page before it is sent, so the tab is right from the first moment. */
export const named = (D: Data, html: string) => html.replaceAll('{{title}}', () => safe(D.t.game.title));
/** Rewrites the top of the guide between its two markers, only if the name has changed. */
export function nameGuide(D: Data, path: string) {
  const s = readFileSync(path, 'utf8'), next = s.replace(/<!-- name -->[\s\S]*?<!-- \/name -->/, () => `<!-- name -->\n# ${D.t.game.title}: hosting guide\n\n*${D.t.game.tagline}*\n<!-- /name -->`); if (next === s) return false; writeFileSync(path, next); return true;
}
