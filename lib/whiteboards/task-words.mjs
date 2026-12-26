import { headingsOf } from './branch-tasks.mjs';
import { levelNames, levelOf, summaryOf } from './levels.mjs';

// What a Task made of a node says (#5149): where the node stands, why it is there (the nearest Strategy and the nearest Decision over
// it, #5239), its own words and details, and the address of the board. No more than the Engine takes: the node's own words are whole,
// and what is over it gives way.
/** The most a Task's description holds (descriptionLimit in ../company-board-cards.mjs), and the headings in it. */
const most = 20_000; const mostHeadings = 4000;
/** What the headings keep when the reasons over them are long. */
const leastHeadings = 1000;
const cut = (/** @type {string} */ text, /** @type {number} */ long) => text.length > long ? long > 1 ? `${text.slice(0, long - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : '' : text;
const cutFront = (/** @type {string} */ text, /** @type {number} */ long) => text.length > long ? long > 1 ? `…${text.slice(1 - long).replace(/^[\uDC00-\uDFFF]/, '')}` : '' : text;
const long = (/** @type {string[]} */ parts) => parts.reduce((sum, part) => sum + (part ? part.length + 2 : 0), 0);

/** @param {{state:import('./doc.mjs').State,kids:Map<string,import('./doc.mjs').Thing[]>}} on @param {string} node
 * @param {{words?:string,back:string,under?:(headings:string)=>string}} said `words`: the node's own title, where the Task has another; `back`: the board's address;
 * `under`: how the headings over it are said, when they are to be @returns {string} */
export function taskWords(on, node, { words = '', back, under }) {
 const over = headingsOf(on, node); const why = ['strategy', 'decision'].flatMap(level => over.findLast(one => one.data.level === level) ?? []); const reasons = over.filter(one => why.includes(one));
 // Each is said once: a reason is no heading as well.
 const path = under ? over.flatMap(one => why.includes(one) || !one.data.title ? [] : [String(one.data.title)]).join(' › ') : '';
 const heads = reasons.map(({ data }) => [levelNames[/** @type {import('./levels.mjs').Level} */ (levelOf(data.level))], data.title].filter(Boolean).join(': ')); const said = reasons.map(({ data }) => summaryOf(data.note));
 const own = [words, String(on.state.things.get(node)?.data.note ?? ''), back]; const frame = under && path ? under('').length : 0;
 let room = most - long([...own, ...heads]) - said.length - frame; const kept = Math.min(path.length, leastHeadings);
 // The shorter summary first, so what it leaves is the other's.
 [...said.keys()].sort((a, b) => said[a].length - said[b].length).forEach((at, turn, all) => { said[at] = cut(said[at], Math.max(0, Math.floor((room - kept) / (all.length - turn)))); room -= said[at].length; });
 const headings = cutFront(path, Math.min(mostHeadings, Math.max(0, room - 2)));
 return [headings && under?.(headings), ...heads.map((head, at) => said[at] ? `${head}\n${said[at]}` : head), ...own].filter(Boolean).join('\n\n');
}
