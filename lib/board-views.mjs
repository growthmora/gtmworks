// The list and the calendar (spec #831, #845): two more ways to read the board a Member reads (lib/company-board.mjs),
// never a read of their own. The list sorts and filters the board's Tasks; the calendar places each on its publishing
// day. A filter is what the board's own answer says of a Task: its Assignee (an Agent, a Member, or nobody), its column
// (its Engine status, ordered by the Engine's workflow), its Business line (#1158: the Engine's `tenant` read against
// the Company's lines) and the month of its publishing date. The board's own filter (app/board-filters.tsx) keeps Tasks
// by the same line key.

/** @typedef {import('./business-lines-skill.mjs').CardLine} CardLine */
/** @typedef {{id:string,title:string,column:string,agent:{id:string,name:string}|null,person?:{id:string,name:string}|null,line?:CardLine|null,publishOn?:string|null}} ViewCard */
/** @typedef {{assignee?:string,column?:string,line?:string,month?:string}} ViewFilter */

/** A Card's line as a filter names it: `line:<slug>`, `whole` (Whole Company) or `other:<name>` (not a line); '' when the
 * Company has no line. @param {CardLine|null|undefined} line */
export const lineKey = line => !line ? '' : line.kind === 'line' ? `line:${line.slug}` : line.kind === 'whole' ? 'whole' : `other:${line.name}`;
/** The line a line key stands for, as New card starts on it (#1161): a line's slug; '' for Whole Company, a name that is
 * not a line (never offered to a new Card) or no filter. @param {string} key */
export const lineSlugOfKey = key => key.startsWith('line:') ? key.slice(5) : '';

/**
 * A line filter's values (#1158): every line of the Company in its order, whether a Card holds it or not, Whole Company,
 * then each name that is not a line a Card the reader sees carries, by name. None when the Company has no line.
 * @param {{slug:string,name:string}[]} lines @param {{line?:CardLine|null}[]} cards
 * @returns {{key:string,line:CardLine}[]}
 */
export function lineChoices(lines, cards) {
 if (!lines.length) return [];
 const others = [...new Set(cards.flatMap(card => card.line?.kind === 'other' ? [card.line.name] : []))].sort((a, b) => a.localeCompare(b));
 /** @type {CardLine[]} */
 const values = [...lines.map(line => /** @type {CardLine} */({ kind: 'line', slug: line.slug, name: line.name })), { kind: 'whole' }, ...others.map(name => /** @type {CardLine} */({ kind: 'other', name }))];
 return values.map(line => ({ key: lineKey(line), line }));
}

/** Who a Card is given to, as a filter names it: `agent:<id>`, `member:<id>`, or `none`. @param {ViewCard} card */
const assigneeKey = card => card.agent ? `agent:${card.agent.id}` : card.person ? `member:${card.person.id}` : 'none';

/** The Assignees the Cards hold, each once and by name, for the filters' choices. @param {ViewCard[]} cards */
export function viewChoices(cards) {
 /** @type {Map<string,string>} */
 const assignees = new Map();
 for (const card of cards) { const who = card.agent ?? card.person; if (who) assignees.set(assigneeKey(card), who.name); }
 return {
  assignees: [...assignees].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key)),
 };
}

/** The Cards every filter keeps; an empty filter keeps every Card. @template {ViewCard} C @param {C[]} cards @param {ViewFilter} filter */
export function filterCards(cards, { assignee = '', column = '', line = '', month = '' } = {}) {
 return cards.filter(card => (!assignee || assigneeKey(card) === assignee) && (!column || card.column === column)
  && (!line || lineKey(card.line) === line) && (!month || (card.publishOn ?? '').startsWith(`${month}-`)));
}

/**
 * The Tasks in the order a list column sorts them, the board's own order on a tie: by title, by column in the Engine's
 * workflow order (`columns`, its keys), by Assignee's name, by line's name or by publishing date. A Task with nothing in
 * that column (no Assignee, Whole Company, no date) sorts after every other, whichever way. `key` '' keeps the board's
 * order.
 * @template {ViewCard} C @param {C[]} cards @param {{key:''|'title'|'column'|'assignee'|'line'|'publishOn',direction:'ascending'|'descending'}} sort
 * @param {string[]} [columns]
 * @returns {C[]}
 */
export function sortCards(cards, { key, direction }, columns = []) {
 if (!key) return cards;
 /** @type {(card:ViewCard)=>string|number|null} */
 const value = {
  title: card => card.title,
  column: card => columns.indexOf(card.column),
  assignee: card => (card.agent ?? card.person)?.name ?? null,
  line: card => card.line && card.line.kind !== 'whole' ? card.line.name : null,
  publishOn: card => card.publishOn ?? null,
 }[key];
 const turn = direction === 'descending' ? -1 : 1;
 return cards.map((card, at) => ({ card, at, of: value(card) })).sort((a, b) => {
  if (a.of === null || b.of === null) return a.of === b.of ? a.at - b.at : a.of === null ? 1 : -1;
  const order = typeof a.of === 'number' && typeof b.of === 'number' ? a.of - b.of : String(a.of).localeCompare(String(b.of));
  return turn * order || a.at - b.at;
 }).map(({ card }) => card);
}

/**
 * One month of the calendar (`YYYY-MM`): the Cards on each of its days, by the day's number, and every Card with no
 * publishing date, which the calendar lists beside it.
 * @template {ViewCard} C @param {C[]} cards @param {string} month
 * @returns {{days:Map<number,C[]>,undated:C[]}}
 */
export function calendarMonth(cards, month) {
 /** @type {Map<number,C[]>} */
 const days = new Map();
 for (const card of filterCards(cards, { month })) {
  const day = Number(card.publishOn?.slice(8, 10));
  days.set(day, [...days.get(day) ?? [], card]);
 }
 return { days, undated: cards.filter(card => !card.publishOn) };
}
