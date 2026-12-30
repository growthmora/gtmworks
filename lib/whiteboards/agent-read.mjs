import { holdsWords } from '../arabic-search.mjs';
import { dayOf } from '../activity-log.mjs';
import { agreedTo, agreementOf } from './agreement.mjs';
import { cameBack, onlyTasks, unreadUnder } from './came-back.mjs';
import { branches, branchOf, inOrder } from './doc.mjs';
import { inTree } from './kinds.mjs';
import { levelName, levelOf, summaryOf } from './levels.mjs';
import { insideOf } from './loose.mjs';
import { joinRead } from './joins.mjs';
import { mapped, shortIds } from './agent-acts.mjs';
import { taskKeyOf } from './task-key.mjs';

// A board as an Agent reads it (#5051, #5240, ADR 0092), a line for each node with its short id: where everything is (`firstOf`),
// only what it asks for, with the details whole (`askedOf`), what is new since a version (`newOf`), or all of it as a nested outline
// (`outlineOf`), then what is placed anywhere, frame by frame, and the arrows. Each also says which words it gave whole (`given`), so
// the Agent writes over those alone (./seen.mjs).
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Thing} Thing @typedef {import('./works.mjs').Work} Work @typedef {Record<string,Work>} Works */
/** @typedef {{outline:string,cut:boolean,given:Map<string,import('./seen.mjs').Words>}} Told */
/** The most one answer holds, and one with what was looked for, where the rest is told by title and id. */
const longest = 60_000; const longestFound = 20_000;
/** How much of a note and of a node's words a whole board is told with: less when it would not go in one answer, and then no note. */
const fits = [{ brief: 160, words: 5000 }, { brief: 60, words: 200 }, { brief: 0, words: 80 }];
/** The most that is told of the words of a thing placed anywhere, when it is asked for. */
const mostPlaced = 5000;
/** The first letters of a text. @param {string} text @param {number} most */
export const cut = (text, most) => { const all = [...text]; return all.length > most ? `${all.slice(0, most).join('')}…` : text; };
const one = (/** @type {any} */ text) => String(text ?? '').replace(/\s*\n\s*/g, ' / ');
const pad = (/** @type {number} */ depth) => '  '.repeat(depth);
const many = (/** @type {number} */ count, /** @type {string} */ word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** What a joined Task or Plan card is, in words. @param {string} join @param {Work|undefined} work */
export function workOf(join, work) {
 const kind = joinRead(join)?.kind === 'card' ? 'Plan card' : 'Task'; if (!work) return `joined to a ${kind}`;
 if (work.state !== 'found') return `joined to a ${kind} ${{ closed: 'this person may not read', gone: work.state === 'gone' && work.archived ? 'that was archived' : 'that is gone', off: ', and the Plan board is off', unread: 'that could not be read now' }[work.state]}`;
 return `${kind} "${cut(one(work.title), 80)}": ${work.failed ? 'Failed' : work.status}${work.done ? ', complete' : ''}${work.who.length ? `, ${work.who.map(who => who.name).join(', ')}` : ''}`;
}

const day = (/** @type {number|undefined} */ at) => at === undefined ? '' : ` on ${new Date(at).toISOString().slice(0, 10)}`;
/** What came back from finished work (#5243), as | lines of its own: a Task's result, or that nothing was written or may not be read. @param {Work|undefined} work @returns {string[]} */
function resultOf(work) {
 if (work?.state === 'closed') return work.done ? [`Something came back${day(work.at)} that this person may not read.`] : []; if (work?.state !== 'found' || !work.done) return [];
 const { at, by, came } = work; if (!came) return work.by || at !== undefined ? [`Completed${day(at)}${by ? ` by ${one(by.name)}` : ''}.`] : [];
 if (!('words' in came)) return []; if (!came.words) return [`Finished${day(at)}, and nothing was written.`];
 return [`What came back${day(at)}:`, ...came.words.split(/\r?\n/), ...came.more ? ['(Cut here: the rest is in the Task.)'] : []];
}
/** How much came back to a Decision, in words. @param {readonly import('./came-back.mjs').Back[]} back */
const cameIn = back => { const tasks = onlyTasks(back); return `${many(back.length, tasks ? 'Task' : 'piece')}${tasks ? '' : ' of work'} came back`; };

/** The day it is in UTC, for a reading that says no other. */
export const utcDay = () => dayOf(new Date().toISOString(), 'UTC');
/** Whether a Goal, a Strategy or a Decision is agreed to (#5241), in words: by whom and when, that its day has passed, or why it was
 * stopped; the owner and the day to come left out where there is little room. What came back to a Decision (#5243) is one short phrase more.
 * @param {State} state @param {Thing} thing @param {string} today @param {Works} works @param {boolean} [short] */
function agreedIn(state, thing, today, works, short = false) {
 const came = cameBack(state, works).get(thing.id) ?? []; const now = agreementOf(thing, today, came); if (!now) return ''; const { back } = now; const said = standsIn(state, thing, now, short);
 return [said, back.length ? `${now.day ? 'and ' : 'needs a look: '}${cameIn(back)} since` : came.length ? cameIn(came) : ''].filter(Boolean).join(', ');
}
/** @param {State} state @param {Thing} thing @param {import('./agreement.mjs').Agreement} now @param {boolean} short */
function standsIn({ board }, thing, now, short) {
 const { mark, changed } = now; if (!mark) return now.state;
 const name = (/** @type {string|undefined} */ id) => one(id && board.people?.[id]?.name || 'a person'); const by = `by ${name(mark.by)} on ${mark.at.slice(0, 10)}`;
 if (now.state === 'stopped') return `stopped ${by}${mark.why ? `: ${short ? cut(one(mark.why), 60) : one(mark.why)}` : ', no reason given'}`;
 if (short) return changed ? 'proposed, changed since it was agreed' : `agreed ${by}${now.day ? ', needs a look' : ''}`;
 if (changed) return `proposed: changed since it was agreed ${by}`;
 return [`${mark.how === 'kept' ? 'agreed, kept' : 'agreed'} ${by}`, mark.owner && board.people?.[mark.owner]?.here ? `owner ${name(mark.owner)}` : 'no owner', now.day ? `needs a look: its day, ${mark.look}, has come` : `to look at again on ${mark.look}`].join(', ');
}

/** What a whole board tells of a node's details: their first letters, or the summary of a node with a level (#5239). @param {Thing} thing @param {number} brief */
function detailsOf({ data }, brief) {
 const said = brief && data.level ? summaryOf(data.note) : one(data.note); return brief && said ? `${data.level ? 'summary' : 'note'}: ${cut(said, brief)}` : 'has a note';
}
/** Which of a node's words a line with this much of them gave whole. @param {Thing} thing @param {{brief:number,words:number}} fit @returns {import('./seen.mjs').Words} */
function wholeIn({ data }, { brief, words }) {
 const note = String(data.note ?? ''); const title = String(data.title ?? ''); const said = data.level ? summaryOf(note) : note;
 return { ...[...one(title)].length <= words ? { title } : {}, ...note && brief && said === note && [...note].length <= brief && !note.includes('\n') ? { note } : {}, ...data.link && brief ? { link: String(data.link) } : {} };
}

/** What is placed anywhere: each thing's line, what lies in each frame, and the arrows' lines. @param {State} state @param {(id:string)=>string} name */
function placedOn(state, name) {
 const nodes = mapped(state); const loose = [...nodes.values()].filter(one => !inTree(one.thing)); const free = loose.filter(one => !one.ends).sort((a, b) => a.y - b.y || a.x - b.x);
 /** @type {Map<string,string>} */ const within = new Map(); for (const frame of free.filter(one => one.thing.kind === 'frame').sort((a, b) => a.w * a.h - b.w * b.h)) for (const id of insideOf(nodes, frame.id)) if (!within.has(id)) within.set(id, frame.id);
 const at = new Map(free.map(one => [one.id, one]));
 return {
  free, within, arrows: loose.filter(one => one.ends),
  line(/** @type {string} */ id, /** @type {number} */ most) {
   const { thing, x, y, w, h } = /** @type {(typeof free)[number]} */(at.get(id)); const text = one(thing.data.title);
   return `- ${thing.data.shape ?? thing.kind}${text ? ` "${cut(text, most)}"` : ''} [${name(id)}] (${[`at ${Math.round(x)},${Math.round(y)}`, `${Math.round(w)}×${Math.round(h)}`, thing.data.color].filter(Boolean).join('; ')})`;
  },
  arrow: (/** @type {Thing} */ thing) => `- ${name(thing.data.from)} → ${name(thing.data.to)}${thing.data.title ? ` "${one(thing.data.title)}"` : ''} [${name(thing.id)}]`,
 };
}

/** The whole board. @param {State} state @param {{works?:Works,today?:string}} [how] `today`: the day it is for the Agent @returns {Told} */
export function outlineOf(state, how = {}) {
 let told = toldWith(state, how, fits[0]); for (const less of fits.slice(1)) if (told.cut) told = toldWith(state, how, less);
 return told;
}
/** What a line says of a node after its title. @param {Thing} thing @param {Works} works @param {number} brief @param {string} details @param {string} agreed */
const about = ({ data }, works, brief, details, agreed) => [levelName(data.level), agreed, data.color ? data.color : '', data.folded ? 'folded' : '', data.link ? brief ? `link ${data.link}` : 'has a link' : '', data.join ? workOf(data.join, works[data.join]) : '', details].filter(Boolean).join('; ');
/** @param {State} state @param {{works?:Works,today?:string}} how @param {{brief:number,words:number}} fit @returns {Told} */
function toldWith(state, { works = {}, today = utcDay() }, fit) {
 const { brief, words } = fit; const kids = branches(state); const name = shortIds(state.things.keys()); /** @type {string[]} */ const lines = []; /** @type {Told['given']} */ const given = new Map(); let long = 0; let left = false;
 const say = (/** @type {string} */ line) => { if (long + line.length > longest) { left = true; return false; } long += line.length + 1; lines.push(line); return true; };
 const walk = (/** @type {string} */ id, /** @type {number} */ depth) => {
  const thing = state.things.get(id); if (!thing) return; const more = about(thing, works, brief, thing.data.note ? detailsOf(thing, brief) : '', agreedIn(state, thing, today, works, !brief));
  if (say(`${pad(depth)}- ${cut(one(thing.data.title), words) || '(no words)'} [${name(id)}]${more ? ` (${more})` : ''}`)) given.set(id, wholeIn(thing, fit)); for (const kid of kids.get(id) ?? []) walk(kid.id, depth + 1);
 };
 walk(state.board.root, 0);
 const { free, within, arrows, line, arrow } = placedOn(state, name); const most = Math.min(words, 400);
 const place = (/** @type {Thing} */ thing, /** @type {number} */ depth) => {
  if (say(`${pad(depth)}${line(thing.id, most)}`)) given.set(thing.id, wholeIn(thing, { brief, words: most }));
  if (depth < 20) for (const kid of free) if (within.get(kid.id) === thing.id) place(kid.thing, depth + 1);
 };
 if (free.length) { say(anywhere); for (const { id, thing } of free) if (!within.has(id)) place(thing, 0); }
 if (arrows.length) { say('Arrows:'); for (const { thing } of arrows) if (say(arrow(thing))) given.set(thing.id, wholeIn(thing, fit)); }
 return { outline: [...lines, ...unsure(state, works)].join('\n'), cut: left, given };
}

/** Whether a board says where everything is by its levels: one of its nodes is read for good. @param {State} state */
export const hasLevels = state => [...state.things.values()].some(thing => inTree(thing) && agreedTo(thing.data.level));
/** Where everything is on a board with levels: every Goal, Strategy and Decision with its summary, and under each how much more
 * there is. What is not told is counted, so the two add up to all there is. @param {State} state @param {{works?:Works,today?:string}} [how] @returns {Told} */
export function firstOf(state, { works = {}, today = utcDay() } = {}) {
 const kids = branches(state); const name = shortIds(state.things.keys()); /** @typedef {{thing:Thing,depth:number,work:number,done:number,others:number}} Place */ /** @type {Place[]} */ const places = [];
 /** @type {(thing:Thing,over:Place|null)=>void} */ const walk = (thing, over) => {
  let on = over;
  if (!on || agreedTo(thing.data.level)) places.push(on = { thing, depth: on ? on.depth + 1 : 0, work: 0, done: 0, others: 0 });
  else if (thing.data.level === 'work') { on.work += 1; const work = works[thing.data.join]; if (work?.state === 'found' && work.done) on.done += 1; } else on.others += 1;
  for (const kid of kids.get(thing.id) ?? []) walk(kid, on);
 };
 const root = state.things.get(state.board.root); if (root) walk(root, null);
 const more = (/** @type {Place} */ { work, done, others }) => [work ? `${work} Work${done ? `, ${done} complete` : ''}` : '', others ? many(others, 'other') : ''].filter(Boolean).join('; ');
 const tell = (/** @type {{brief:number,words:number}} */ fit) => {
  /** @type {string[]} */ const lines = []; /** @type {Told['given']} */ const given = new Map(); let long = 0; const rest = { depth: 0, thing: places[0].thing, work: 0, done: 0, others: 0 }; let left = 0;
  for (const place of places) {
   const { thing, depth } = place; const { data } = thing; const said = [levelName(data.level), agreedIn(state, thing, today, works, !fit.brief), data.join ? workOf(data.join, works[data.join]) : '', data.note ? detailsOf(thing, fit.brief) : ''].filter(Boolean).join('; '); const under = more(place);
   const line = `${pad(depth)}- ${cut(one(data.title), fit.words) || '(no words)'} [${name(thing.id)}]${said ? ` (${said})` : ''}${under ? `\n${pad(depth + 1)}+ ${under}` : ''}`;
   if (long + line.length > longest) { left += 1; for (const count of /** @type {const} */ (['work', 'done', 'others'])) rest[count] += place[count]; continue; }
   long += line.length + 1; lines.push(line); const { link, ...whole } = wholeIn(thing, fit); given.set(thing.id, whole);
  }
  return { lines, given, left, rest: more(rest) };
 };
 let told = tell(fits[0]); for (const less of fits.slice(1)) if (told.left) told = tell(less);
 /** @type {Map<string,number>} */ const kinds = new Map(); for (const thing of state.things.values()) if (!inTree(thing)) kinds.set(thing.kind, (kinds.get(thing.kind) ?? 0) + 1); const arrows = kinds.get('arrow') ?? 0; kinds.delete('arrow');
 const loose = [kinds.size ? `Placed anywhere: ${[...kinds].map(([kind, count]) => many(count, kind)).join(', ')}` : '', arrows ? many(arrows, 'arrow') : ''].filter(Boolean).join('; ');
 return {
  outline: ['The Goals, Strategies and Decisions, each with its summary; + counts what else is under it. Read on with id, find or level for details whole; all gives every node.', ...told.lines,
   ...told.left ? [`No room for ${told.left} more of them${told.rest ? `, nor for what is under them: ${told.rest}` : ''}. Ask by level or find.`] : [], ...loose ? [loose] : [], ...unsure(state, works)].join('\n'), cut: told.left > 0, given: told.given,
 };
}

/** @typedef {{thing:Thing,depth:number,where?:string,kids?:number,mark?:string}} Entry `mark`: how it changed; `where`: what it stands under, said once over those of one place; `kids`: how many nodes are under it, when they are not told */
const anywhere = 'Placed anywhere:';
/** The nodes a node stands under, from the central topic down, by their titles and ids: what they hold can be asked for next.
 * @param {State} state @param {(id:string)=>string} name @returns {(id:string)=>string} */
function pathsOf(state, name) {
 const kids = branches(state); /** @type {Map<string,string>} */ const over = new Map(); for (const [parent, list] of kids) for (const kid of list) over.set(kid.id, parent);
 return id => { const titles = []; for (let at = over.get(id); at; at = over.get(at)) titles.unshift(`${cut(one(state.things.get(at)?.data.title), 80) || '(no words)'}${at === state.board.root ? '' : ` [${name(at)}]`}`); return titles.length ? `Under ${titles.join(' › ')}:` : 'The central topic:'; };
}
/** Nodes with their details whole, as the > lines an outline is written with: each in full or by its title and id, never in part, so an
 * Agent that writes the details back leaves out no line. `results`: what came back from each one's finished work too, as | lines, left out before the
 * details are where there is no room. `keys`: also the key to make the Task of each node that has none with (#5425), left out before anything else is.
 * @param {State} state @param {Entry[]} entries @param {{works:Works,most:number,name:(id:string)=>string,today:string,results?:boolean,keys?:boolean}} how @returns {Told} */
function wholeOf(state, entries, { works, most, name, today, results = false, keys = false }) {
 const loose = entries.some(({ thing }) => !inTree(thing)) ? placedOn(state, name) : null; /** @type {string[]} */ const lines = []; /** @type {Told['given']} */ const given = new Map(); let long = 0; let short = 0; let quiet = 0; let bare = 0; let over = 'The central topic:';
 // Every one is named, however many: by fewer letters where there are very many.
 const named = (/** @type {number} */ most) => entries.map(({ thing, depth, mark }) => { const said = [mark, thing.data.note ? 'has a note' : ''].filter(Boolean).join('; '); return `${pad(depth)}- ${cut(one(thing.data.title), most) || '(no words)'} [${name(thing.id)}]${said ? ` (${said})` : ''}`; });
 const full = named(80); const least = full.join('\n').length > longest ? named(24) : full; /** @type {number[]} */ const after = []; let sum = 0; for (let at = entries.length - 1; at >= 0; at -= 1) { after[at] = sum; sum += least[at].length + 1; }
 entries.forEach(({ thing, depth, where, kids, mark }, at) => {
  const head = where !== undefined && where !== over ? `${where}\n` : ''; const { data } = thing;
  const line = (/** @type {string} */ key) => inTree(thing) ? (() => { const said = [mark, about(thing, works, 1, '', agreedIn(state, thing, today, works)), kids ? `${many(kids, 'node')} under it` : '', key].filter(Boolean).join('; '); return `${pad(depth)}- ${one(data.title) || '(no words)'} [${name(thing.id)}]${said ? ` (${said})` : ''}${data.note ? `\n${String(data.note).split('\n').map(line => `${pad(depth + 1)}> ${line}`).join('\n')}` : ''}`; })()
   : thing.kind === 'arrow' ? `${/** @type {NonNullable<typeof loose>} */(loose).arrow(thing)}${mark ? ` (${mark})` : ''}` : `${pad(depth)}${/** @type {NonNullable<typeof loose>} */(loose).line(thing.id, mostPlaced)}${mark ? ` (${mark})` : ''}`;
  let told = `${head}${line('')}`; const room = (/** @type {string} */ told) => long + told.length + 1 + Math.min(after[at], most / 2) <= most; const whole = room(told); if (!whole) told = least[at];
  const key = keys && inTree(thing) && thing.id !== state.board.root && !data.join ? `no Task, key: ${taskKeyOf(state.board.id, thing)}` : ''; if (key) { const more = `${head}${line(key)}`; if (whole && room(more)) told = more; else if (whole) bare += 1; }
  const came = results && data.join ? resultOf(works[data.join]).map(line => `\n${pad(depth + 1)}| ${line}`).join('') : ''; if (came) { if (whole && room(told + came)) told += came; else quiet += 1; }
  long += told.length + 1; lines.push(told); if (whole) { over = where ?? over; given.set(thing.id, { ...inTree(thing) || thing.kind === 'arrow' || [...one(data.title)].length <= mostPlaced ? { title: String(data.title ?? '') } : {}, note: String(data.note ?? ''), link: String(data.link ?? '') }); } else short += 1;
 });
 if (short) lines.push(`No room for all of ${short === 1 ? 'one of them' : `${short} of them`}, told by title alone: read them by id.`);
 if (quiet) lines.push(`No room for what came back from ${quiet === 1 ? 'one of them' : `${quiet} of them`}: read those by id.`);
 if (bare) lines.push(`No room for the key of ${bare === 1 ? 'one of them' : `${bare} of them`}: read those by id.`);
 return { outline: lines.join('\n'), cut: short + quiet + bare > 0, given };
}
/** Said once where work under a Decision could not be read, for then it is not known whether something came back. @param {State} state @param {Works} works */
const unsure = (state, works) => unreadUnder(state, works).size ? ['Some of the work under the Decisions could not be read now, so more may have come back than is said here.'] : [];

/** What an Agent asks for by ids, words, a level or whether it is agreed to, or some of these together. `gone`: the ids that name nothing.
 * @param {State} state @param {{ids?:string[],gone?:string[],find?:string,level?:import('./levels.mjs').Level|null,stands?:import('./agreement.mjs').State|null,works?:Works,today?:string}} ask @returns {Told} */
export function askedOf(state, { ids = [], gone = [], find = '', level = null, stands = null, works = {}, today = utcDay() }) {
 const kids = branches(state); const name = shortIds(state.things.keys()); const path = pathsOf(state, name); const looked = Boolean(find || level || stands); /** @type {Entry[]} */ let entries = [];
 // Ids that are all gone ask for no more than that. One that lies in another branch asked for is told there.
 const all = !ids.length && !gone.length; const tops = all ? [state.board.root] : ids; const branchesOf = tops.map(id => new Set(branchOf(kids, id))); const own = tops.filter((id, at) => tops.indexOf(id) === at && !branchesOf.some((branch, other) => tops[other] !== id && branch.has(id)));
 const frames = placedOn(state, name); const inFrame = (/** @type {string} */ id) => { const all = [id]; for (let at = 0; at < all.length; at += 1) for (const one of frames.free) if (frames.within.get(one.id) === all[at]) all.push(one.id); return all; };
 for (const id of own) {
  const thing = /** @type {Thing} */(state.things.get(id));
  const walk = (/** @type {string} */ at, /** @type {number} */ depth) => { const one = state.things.get(at); if (one) entries.push({ thing: one, depth, ...depth ? {} : { where: path(at) } }); for (const kid of kids.get(at) ?? []) walk(kid.id, depth + 1); };
  if (inTree(thing)) walk(id, 0); else for (const one of inFrame(id)) entries.push({ thing: /** @type {Thing} */(state.things.get(one)), ...one === id ? { depth: 0, where: anywhere } : { depth: 1 } });
 }
 if (all) for (const thing of state.things.values()) if (!inTree(thing) && thing.data.title) entries.push({ thing, depth: 0 });
 if (looked) {
  const holds = (/** @type {Thing} */ { data }, /** @type {boolean} */ title) => !find || holdsWords(title ? data.title : [data.title, data.note, data.link].filter(Boolean).join('\n'), find);
  // Those whose title says it come first, so they are the ones told whole.
  const found = entries.filter(({ thing }) => (!level || levelOf(thing.data.level) === level) && (!stands || agreementOf(thing, today, cameBack(state, works).get(thing.id))?.state === stands) && holds(thing, false)); entries = [...found.filter(({ thing }) => holds(thing, true)), ...found.filter(({ thing }) => !holds(thing, true))]
   .map(({ thing }) => ({ thing, depth: 0, ...inTree(thing) ? { where: path(thing.id), kids: branchOf(kids, thing.id).length - 1 } : { where: frames.within.has(thing.id) ? `In the frame ${one(state.things.get(/** @type {string} */(frames.within.get(thing.id)))?.data.title)}`.trim() + ':' : anywhere } }));
 }
 const told = wholeOf(state, entries, { works, most: looked ? longestFound : longest, name, today, results: ids.length > 0 && !looked, keys: ids.length > 0 && !looked && state.board.edits });
 return { ...told, outline: [...told.outline ? [told.outline] : [], ...unsure(state, works), ...looked && !entries.length ? ['Nothing found.'] : [], ...gone.length ? [`Not on the board, or more than one begins so: ${gone.map(id => `[${id}]`).join(', ')}`] : []].join('\n') };
}

/** What is new on a board since a version: what was made or changed after it, details whole, and the ids of what was deleted.
 * @param {State} state as it is now, with what is `gone` from it since @param {{since:number,works?:Works,titles?:Map<string,string>,today?:string}} ask `titles`: of what was there at that version, where it is known @returns {Told} */
export function newOf(state, { since, works = {}, titles, today = utcDay() }) {
 const markOf = (/** @type {Thing} */ thing) => { if (!titles) return; const was = titles.get(thing.id); return was === undefined ? 'new' : was === String(thing.data.title ?? '') ? 'changed' : `it was "${cut(one(was), 200)}"`; };
 const kids = branches(state); const name = shortIds([...state.things.keys(), ...state.gone.keys()]); const path = pathsOf(state, name);
 const fresh = [...inOrder(kids, state.board.root).flatMap(id => state.things.get(id) ?? []), ...[...state.things.values()].filter(thing => !inTree(thing))].filter(thing => thing.seq > since);
 const told = wholeOf(state, fresh.map(thing => ({ thing, depth: 0, mark: markOf(thing), where: inTree(thing) ? path(thing.id) : anywhere })), { works, most: longest, name, today });
 return { ...told, outline: fresh.length || state.gone.size ? [`New or changed since version ${since}:`, ...told.outline ? [told.outline] : [], ...fresh.length ? unsure(state, works) : [], ...state.gone.size ? [`Deleted: ${[...state.gone.keys()].map(id => `${titles?.get(id) ? `${cut(one(titles.get(id)), 80)} ` : ''}[${name(id)}]`).join(', ')}`] : []].join('\n') : `Nothing on it is new or changed since version ${since}.` };
}
/** The joins on the things an answer may tell. @param {State} state @param {string[]} [ids] only these branches */
export const joinsIn = (state, ids) => { const kids = branches(state); return [...new Set((ids?.length ? ids.flatMap(id => branchOf(kids, id)) : [...state.things.keys()]).flatMap(id => state.things.get(id)?.data.join ?? []))]; };
