// The board's Business line filter (spec #831, #1158; ADR 0038): a Task's line is the Engine's `tenant` read against the
// Company's lines (lib/business-lines-skill.mjs cardLine), and the board's own filter (app/board-filters.tsx) keeps Tasks
// by the line key here.
import { compareNames } from './arabic-search.mjs';

/** @typedef {import('./business-lines-skill.mjs').CardLine} CardLine */

/** A Task's line as a filter names it: `line:<slug>`, `whole` (Whole Company) or `other:<name>` (not a line); '' when the
 * Company has no line. @param {CardLine|null|undefined} line */
export const lineKey = line => !line ? '' : line.kind === 'line' ? `line:${line.slug}` : line.kind === 'whole' ? 'whole' : `other:${line.name}`;
/** The line a line key stands for, as New task starts on it (#1161): a line's slug; '' for Whole Company, a name that is
 * not a line (never offered to a new Task) or no filter. @param {string} key */
export const lineSlugOfKey = key => key.startsWith('line:') ? key.slice(5) : '';

/**
 * A line filter's values (#1158): every line of the Company in its order, whether a Task holds it or not, Whole Company,
 * then each name that is not a line a Task the reader sees carries, by name. None when the Company has no line.
 * @param {{slug:string,name:string}[]} lines @param {{line?:CardLine|null}[]} cards
 * @returns {{key:string,line:CardLine}[]}
 */
export function lineChoices(lines, cards) {
 if (!lines.length) return [];
 const others = [...new Set(cards.flatMap(card => card.line?.kind === 'other' ? [card.line.name] : []))].sort((a, b) => compareNames(a, b));
 /** @type {CardLine[]} */
 const values = [...lines.map(line => /** @type {CardLine} */({ kind: 'line', slug: line.slug, name: line.name })), { kind: 'whole' }, ...others.map(name => /** @type {CardLine} */({ kind: 'other', name }))];
 return values.map(line => ({ key: lineKey(line), line }));
}
