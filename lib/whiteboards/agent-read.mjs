import { branches, branchOf } from './doc.mjs';
import { inTree } from './kinds.mjs';
import { levelNames, levelOf, summaryOf } from './levels.mjs';
import { insideOf } from './loose.mjs';
import { joinRead } from './joins.mjs';
import { mapped, shortIds } from './agent-acts.mjs';

// A board as an Agent reads it (#5051, ADR 0092): the mind map as a nested outline, a line for each node with its short id, then what
// is placed anywhere, frame by frame, and the arrows. Short enough for 300 nodes in one answer.
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Thing} Thing @typedef {import('./works.mjs').Work} Work */
const longest = 60_000;
/** How much of a note and of a node's words a whole board is told with: less when it would not go in one answer, and then no note. */
const fits = [{ brief: 160, words: 5000 }, { brief: 60, words: 200 }, { brief: 0, words: 80 }];
const cut = (/** @type {string} */ text, /** @type {number} */ most) => { const all = [...text]; return all.length > most ? `${all.slice(0, most).join('')}…` : text; };
const one = (/** @type {any} */ text) => String(text ?? '').replace(/\s*\n\s*/g, ' / ');

/** What a joined Task or Plan card is, in words. @param {string} join @param {Work|undefined} work */
function workOf(join, work) {
 const kind = joinRead(join)?.kind === 'card' ? 'Plan card' : 'Task'; if (!work) return `joined to a ${kind}`;
 if (work.state !== 'found') return `joined to a ${kind} ${{ closed: 'this person may not read', gone: 'that is gone', off: ', and the Plan board is off', unread: 'that could not be read now' }[work.state]}`;
 return `${kind} "${cut(one(work.title), 80)}": ${work.status}${work.done ? ', complete' : ''}${work.who.length ? `, ${work.who.map(who => who.name).join(', ')}` : ''}`;
}

/** What a whole board tells of a node's details: their first letters, or the summary of a node with a level (#5239). @param {Thing} thing @param {number} brief */
function detailsOf({ data }, brief) {
 const said = brief && data.level ? summaryOf(data.note) : one(data.note); return brief && said ? `${data.level ? 'summary' : 'note'}: ${cut(said, brief)}` : 'has a note';
}

/** @param {State} state @param {{node?:string,works?:Record<string,Work>}} [how] `node`: only its branch, its details whole, as the > lines an outline is written with @returns {{outline:string,cut:boolean}} */
export function outlineOf(state, how = {}) {
 let told = toldWith(state, how, fits[0]); for (const less of how.node === undefined ? fits.slice(1) : []) if (told.cut) told = toldWith(state, how, less);
 return told;
}
/** @param {State} state @param {{node?:string,works?:Record<string,Work>}} how @param {{brief:number,words:number}} fit @returns {{outline:string,cut:boolean}} */
function toldWith(state, { node, works = {} }, { brief, words }) {
 const kids = branches(state); const name = shortIds(state.things.keys()); /** @type {string[]} */ const lines = []; const whole = node !== undefined; let long = 0; let left = false;
 const say = (/** @type {string} */ line) => { if (long + line.length > longest) { left = true; return; } long += line.length + 1; lines.push(line); };
 const told = (/** @type {Thing} */ thing, /** @type {boolean} */ below) => [levelOf(thing.data.level) ? levelNames[/** @type {import('./levels.mjs').Level} */ (thing.data.level)] : '', thing.data.color ? thing.data.color : '', thing.data.folded ? 'folded' : '', thing.data.link ? brief ? `link ${thing.data.link}` : 'has a link' : '', thing.data.join ? workOf(thing.data.join, works[thing.data.join]) : '', thing.data.note && !below ? detailsOf(thing, whole ? 0 : brief) : ''].filter(Boolean).join('; ');
 const walk = (/** @type {string} */ id, /** @type {number} */ depth) => {
  const thing = state.things.get(id); if (!thing) return;
  // Told in full or not at all, so an Agent that writes the details back leaves out no line.
  const details = whole && thing.data.note ? `\n${String(thing.data.note).split('\n').map(line => `${'  '.repeat(depth + 1)}> ${line}`).join('\n')}` : ''; const below = Boolean(details) && long + details.length < longest - 1000; if (details && !below) left = true;
  const more = told(thing, below);
  say(`${'  '.repeat(depth)}- ${cut(one(thing.data.title), words) || '(no words)'} [${name(id)}]${more ? ` (${more})` : ''}${below ? details : ''}`); for (const kid of kids.get(id) ?? []) walk(kid.id, depth + 1);
 };
 const top = node === undefined ? undefined : state.things.get(node);
 if (!top || inTree(top)) walk(node ?? state.board.root, 0);
 const nodes = mapped(state); const inside = top?.kind === 'frame' ? new Set([top.id, ...insideOf(nodes, top.id)]) : top ? new Set([top.id]) : null;
 const loose = [...nodes.values()].filter(one => !inTree(one.thing) && (!inside || inside.has(one.id))); const free = loose.filter(one => !one.ends).sort((a, b) => a.y - b.y || a.x - b.x);
 const within = new Map(); for (const frame of free.filter(one => one.thing.kind === 'frame').sort((a, b) => a.w * a.h - b.w * b.h)) for (const id of insideOf(nodes, frame.id)) if (!within.has(id)) within.set(id, frame.id);
 const place = (/** @type {(typeof free)[number]} */ { id, thing, x, y, w, h }) => {
  const text = one(thing.data.title); const depth = depthOf(within, id);
  say(`${'  '.repeat(depth)}- ${thing.data.shape ?? thing.kind}${text ? ` "${whole ? text : cut(text, Math.min(words, 400))}"` : ''} [${name(id)}] (${[`at ${Math.round(x)},${Math.round(y)}`, `${Math.round(w)}×${Math.round(h)}`, thing.data.color].filter(Boolean).join('; ')})`);
  for (const kid of free) if (within.get(kid.id) === id) place(kid);
 };
 if (free.length && (!top || !inTree(top))) { say('Placed anywhere:'); for (const thing of free) if (!within.has(thing.id) || top?.id === thing.id) place(thing); }
 const arrows = loose.filter(one => one.ends && (!top || !inTree(top)));
 if (arrows.length) { say('Arrows:'); for (const { id, thing } of arrows) say(`- ${name(thing.data.from)} → ${name(thing.data.to)}${thing.data.title ? ` "${one(thing.data.title)}"` : ''} [${name(id)}]`); }
 return { outline: lines.join('\n'), cut: left };
}
const depthOf = (/** @type {Map<string,string>} */ within, /** @type {string} */ id) => { let depth = 0; for (let at = within.get(id); at && depth < 20; at = within.get(at)) depth += 1; return depth; };
/** The joins on what an outline holds. @param {State} state @param {string} [node] */
export const joinsIn = (state, node) => [...new Set((node ? branchOf(branches(state), node) : [...state.things.keys()]).flatMap(id => state.things.get(id)?.data.join ?? []))];
