import { add, hang, paste, tidy, write } from './acts.mjs';
import { colorOf, linkOf } from './clean.mjs';
import { safeActs } from './clean-acts.mjs';
import { addMore, changeWords, linesWith, partText, writePart } from './details.mjs';
import { branches, branchOf, play } from './doc.mjs';
import { firstLook, inTree, isLoose, kindOf } from './kinds.mjs';
import { arrange } from './layout.mjs';
import { levelled, levelOf, summaryOf } from './levels.mjs';
import { around, insideOf, join, placed, put, removed, shifted } from './loose.mjs';
import { listed } from './paste.mjs';
import { shapes } from './kinds/shape.mjs';
import { noteOver } from './kinds/topic.mjs';

// What an Agent asks of a board, each ask as the acts the page's own buttons make (#5051, ADR 0092): a node named by its short
// id, or by the `ref` an earlier ask of the same call gave it. One that cannot be done is refused by itself, with why, and the
// rest are. No rule of the board is here: ./acts.mjs and ./loose.mjs say what each ask does, ./clean-acts.mjs what is kept.
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Act} Act @typedef {import('./doc.mjs').Thing} Thing */
/** @typedef {Map<string,import('./agent-joins.mjs').Named>} Tasks */
/** @typedef {import('./seen.mjs').Words} Words @typedef {{ask:number,reason:string,id?:string,now?:Words,joined?:string}} Refused `now`: the words as they are, for an ask that would have written over them unseen; `joined`: the work a node has already
 * @typedef {{id:string,ref?:string,title?:string}} Made @typedef {{id:string,title:string,what:string[]}} Altered What an ask changed on a thing that was there */
/** An ask that cannot be done, by its word (gtmworks-plugin/whiteboards.py says it to the Agent). */
class Not extends Error { /** @param {string} reason @param {string} [id] @param {Words} [now] @param {string} [joined] */ constructor(reason, id, now, joined) { super(reason); this.reason = reason; this.id = id; this.now = now; this.joined = joined; } }

const shortest = 8;
/** The name a thing goes by in a chat: the first of its id's letters that no other thing on the board begins with. @param {Iterable<string>} ids @returns {(id:string)=>string} */
export function shortIds(ids) {
 const all = [...new Set(ids)].sort(); /** @type {Map<string,string>} */ const names = new Map();
 const shared = (/** @type {string|undefined} */ a, /** @type {string} */ b) => { let at = 0; while (a && at < b.length && a[at] === b[at]) at += 1; return at; };
 all.forEach((id, at) => names.set(id, id.slice(0, Math.max(shortest, Math.max(shared(all[at - 1], id), shared(all[at + 1], id)) + 1))));
 return id => names.get(id) ?? id.slice(0, shortest);
}

/** About how large each node is drawn, where no page has measured it: one with a level is a card, its level and its summary drawn too (#5239). @param {State} state */
function sizesOf(state) {
 const line = 30; return new Map([...state.things.values()].filter(inTree).map(thing => {
  const long = [...String(thing.data.title ?? '')].length; const own = { w: Math.min(280, 40 + Math.min(long, line) * 8), h: 16 + 22 * Math.max(1, Math.ceil(long / line)) }; if (!thing.data.level) return [thing.id, own];
  const said = summaryOf(thing.data.note).length; return [thing.id, { w: Math.max(own.w, Math.min(260, 24 + said * 6)), h: own.h + 20 + 18 * Math.min(3, Math.ceil(said / 40)) }];
 }));
}
/** Where everything is, as far as the server can tell. @param {State} state */
export function mapped(state) { const sizes = sizesOf(state); return placed(state, arrange(state, sizes).nodes, sizes); }

/** The words of a thing, as they are kept. @param {Thing|undefined} thing @returns {Required<Words>} */
const wordsIn = thing => ({ title: String(thing?.data.title ?? ''), note: String(thing?.data.note ?? ''), link: String(thing?.data.link ?? '') });

/** What a list of asks comes to. `newId` gives the same ids to the same call, `writing` the nodes people are writing in, `seen`
 * the words the Agent has been given whole: with it, none it has not seen as it is now is written over (#5240), and `seen` of the
 * answer holds what it knows after its own acts. `tasks`: the Tasks the asks name, as ./agent-joins.mjs found them.
 * @param {State} state @param {any[]} asks @param {{newId:()=>string,writing?:Set<string>,seen?:import('./seen.mjs').Seen,tasks?:Tasks,permitted?:boolean}} how `permitted`: by a Routine's standing permission, which takes some asks and no other
 * @returns {{acts:Act[],state:State,made:Made[],altered:Altered[],refused:Refused[],archive:boolean,seen:Map<string,Words>,named?:string}} */
export function asked(state, asks, { newId, writing = new Set(), seen, tasks, permitted = false }) {
 const knows = new Map(seen?.things); /** @type {Map<string,Words>} */ const learnt = new Map(); /** @type {Altered[]} */ const altered = []; let named = seen?.name;
 /** @type {Act[]} */ const acts = []; /** @type {Made[]} */ const made = []; /** @type {Refused[]} */ const refused = []; /** @type {Map<string,string>} */ const refs = new Map();
 let now = state; let archive = false;
 /** A thing by the name the ask gives it. @param {any} name @returns {Thing} */
 const thing = name => {
  const said = String(name ?? '').trim().replace(/^\[|\]$/g, ''); const id = refs.get(said) ?? said.toLowerCase(); if (!id) throw new Not('noId');
  if (id === 'root') return /** @type {Thing} */(now.things.get(now.board.root));
  const whole = now.things.get(id); if (whole) return whole;
  const found = id.length >= shortest ? [...now.things.values()].filter(one => one.id.startsWith(id)) : [];
  if (found.length === 1) return found[0]; throw new Not(found.length ? 'unclear' : 'gone', said);
 };
 const take = (/** @type {Act[]} */ list) => {
  // The words a person is writing in are not changed under them.
  for (const act of list) for (const id of act.op === 'remove' ? act.ids : act.op === 'patch' && (act.set.data || act.set.parent) ? [act.id] : []) if (writing.has(id)) throw new Not('beingWritten', id);
  // Details longer than a node keeps are not cut in silence.
  for (const act of list) { const note = act.op === 'put' ? act.data.note : act.op === 'patch' ? act.set.data?.note : null; if (typeof note === 'string' && noteOver(note)) throw new Not('noteLong', act.op === 'patch' ? act.id : undefined); }
  // As they will be kept, so what a later ask of the call finds is what the Agent will read.
  const kept = safeActs(list, id => now.things.get(id)?.kind) ?? list; acts.push(...kept); now = play(now, kept);
 };
 const learn = (/** @type {string} */ id, /** @type {Words} */ words) => { const own = { ...knows.get(id), ...words }; knows.set(id, own); learnt.set(id, { ...learnt.get(id), ...words }); };
 asks.forEach((ask, index) => {
  const before = { now, long: acts.length, made: made.length };
  try {
   if (!ask || typeof ask !== 'object') throw new Not('unknownAct');
   if (byPerson.includes(String(ask.do)) || ['owner', 'state', 'agreed', 'look'].some(name => said(ask[name]))) throw new Not('byPerson');
   const doing = does[/** @type {keyof typeof does} */(ask.do)]; if (!doing) throw new Not('unknownAct'); if (permitted && !byPermission.includes(ask.do)) throw new Not('notAllowedHere');
   const was = now; const of = doing({ ask, state: now, thing, newId, knows: seen && { things: knows, name: named }, tasks }); take(of.acts ?? []); if (of.archive) archive = true;
   for (const one of of.made ?? []) { if (one.ref) refs.set(one.ref, one.id); made.push(one); }
   for (const { id, what } of of.altered ?? []) { const known = altered.find(one => one.id === id); if (known) known.what = [...new Set([...known.what, ...what])]; else altered.push({ id, title: String((now.things.get(id) ?? was.things.get(id))?.data.title ?? ''), what }); }
   // What it writes itself it has seen.
   for (const act of of.acts ?? []) if (act.op === 'put') learn(act.id, wordsIn(now.things.get(act.id))); else if (act.op === 'board' && 'title' in act.set) named = String(now.board.title ?? '');
   for (const [id, words] of of.learnt ?? []) { const clean = (/** @type {Words} */ own) => kindOf(String(now.things.get(id)?.kind))?.clean(own) ?? {}; const own = { ...clean(words), parts: clean({ note: words.parts }).note }; learn(id, Object.fromEntries(Object.keys(words).map(name => [name, String(own[/** @type {keyof typeof own} */(name)] ?? '')]))); }
  } catch (error) {
   if (!(error instanceof Not)) throw error;
   now = before.now; acts.length = before.long; made.length = before.made; refused.push({ ask: index + 1, reason: error.reason, ...error.id ? { id: error.id } : {}, ...error.now ? { now: error.now } : {}, ...error.joined ? { joined: error.joined } : {} });
  }
 });
 return { acts, state: now, made, altered: altered.map(one => ({ ...one, title: String(now.things.get(one.id)?.data.title ?? one.title) })), refused, archive, seen: learnt, ...named === undefined ? {} : { named } };
}

/** @typedef {{ask:any,state:State,thing:(name:any)=>Thing,newId:()=>string,knows?:import('./seen.mjs').Seen,tasks?:Tasks}} Doing `knows`: the words the Agent has seen
 * @typedef {{acts?:Act[],made?:Made[],archive?:boolean,altered?:{id:string,what:string[]}[],learnt?:[string,Words][]}} Done `learnt`: the words of a thing as the Agent knows them after it */
const number = (/** @type {any} */ value) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
/** What an ask writes on a thing: only what it names; an empty word takes one away. A node's title may begin with its level, as a list's line does. @param {any} ask @param {boolean} tree */
function words(ask, tree) {
 /** @type {Record<string,any>} */ const data = {}; const title = ask.title ?? ask.text;
 if (title !== undefined) { const own = tree ? levelled(String(title)) : { title: String(title) }; data.title = own.title || null; if ('level' in own) data.level = own.level; }
 if (ask.level !== undefined) { data.level = ask.level && ask.level !== 'none' ? levelOf(ask.level) : null; if (ask.level && ask.level !== 'none' && !(tree && data.level)) throw new Not('levelInvalid'); }
 if (tree && ask.note !== undefined) data.note = String(ask.note ?? '') || null;
 if (tree && ask.link !== undefined) { data.link = ask.link ? linkOf(ask.link) : null; if (ask.link && !data.link) throw new Not('linkInvalid'); }
 if (ask.color !== undefined) { data.color = ask.color && ask.color !== 'none' ? colorOf(ask.color) : null; if (ask.color && ask.color !== 'none' && !data.color) throw new Not('colorInvalid'); }
 if (!tree) for (const side of ['w', 'h']) if (number(ask[side]) !== undefined) data[side] = ask[side];
 if (ask.shape !== undefined) { if (!shapes.includes(ask.shape)) throw new Not('shapeInvalid'); data.shape = ask.shape; }
 return data;
}
/** The Task an ask joins a node to (#5425), as the node keeps it: its id alone. @param {any} ask @param {Tasks|undefined} tasks @returns {{join?:string}} */
function joinedTo(ask, tasks) { if (!said(ask.task)) return {}; const found = tasks?.get(String(ask.task).trim()) ?? { reason: 'taskInvalid' }; if ('reason' in found) throw new Not(found.reason); return found; }
/** What is a person's alone to say of a node (#5241), whoever the Agent answers: the database refuses it too. */
const byPerson = ['agree', 'approve', 'keep', 'stop', 'reject', 'own', 'owner', 'look', 'state'];
/** What a Routine's standing permission lets it do to a board (#5427): the database refuses the rest too, but for a tidying, which it cannot tell from moves. */
const byPermission = ['add', 'outline', 'edit', 'move', 'fold'];
const said = (/** @type {any} */ value) => value !== undefined && value !== null && value !== '';
/** What an ask changes in a node's details without giving them whole (#5240): the details after it, what it writes over (`now`)
 * beside what the Agent has seen there (`before`, undefined when it was not given it), and what the Agent knows after it. @param {any} ask @param {Thing} one @param {Record<string,any>} data what else the ask writes @param {Words|undefined} seen */
function smallOf(ask, one, data, seen) {
 const level = levelOf(data.level === undefined ? one.data.level : data.level); const title = String(data.title ?? one.data.title ?? ''); const note = String(one.data.note ?? ''); const part = said(ask.part) ? String(ask.part) : undefined; const swaps = said(ask.old) || said(ask.new);
 if (part === undefined ? ask.text !== undefined && ask.title === undefined : ask.text === undefined && !said(ask.more)) throw new Not('partText', one.id);
 const writes = part !== undefined && ask.text !== undefined; const ways = [ask.note !== undefined, swaps, writes, said(ask.more)].filter(Boolean).length; if (ways > 1) throw new Not('oneWay', one.id);
 if (!ways || ask.note !== undefined) return null; if (swaps && (!said(ask.old) || ask.new === undefined)) throw new Not('oldNew', one.id);
 const change = (/** @type {string} */ words) => writes ? writePart(words, { level, part, text: ask.text, title }) : said(ask.more) ? addMore(words, { level, part, more: ask.more, title }) : changeWords(words, { old: ask.old, with: ask.new });
 const done = change(note); if ('why' in done) throw new Not(done.why, one.id, ['oldMissing', 'oldTwice', 'partTwice', 'partGone'].includes(done.why) ? { note } : undefined);
 // Details that were empty are known without a reading. Of details it was never given whole, the Agent knows the parts it wrote itself.
 const known = seen?.note ?? (note ? undefined : ''); const own = known ?? (writes ? seen?.parts ?? '' : undefined); const after = own === undefined ? undefined : change(own); const kept = after && 'note' in after ? after.note : undefined;
 const lines = swaps ? linesWith(note, ask.old) : '';
 const under = (/** @type {string} */ words) => partText(words, level, /** @type {string} */(part), 'away' in done) ?? undefined;
 return {
  ...done, learnt: /** @type {Words} */ (kept === undefined ? {} : known === undefined ? { parts: kept } : { note: kept }),
  // A part taken away goes with its heading. A paragraph more writes over nothing. Words changed for others are held to the whole lines they stand in.
  ...writes ? { before: known === undefined ? under(seen?.parts ?? '') : under(known) ?? '', now: under(note) ?? '' } : swaps ? { before: `\n${known ?? seen?.parts ?? ''}\n`.includes(`\n${lines}\n`) ? lines : known === undefined ? undefined : '', now: lines } : { before: '', now: '' },
 };
}
/** A free place for something of this size: in a frame, or under everything on the board. @param {State} state @param {{w:number,h:number}} size @param {Thing|null} frame @returns {{at:{x:number,y:number},acts:Act[]}} */
function room(state, size, frame) {
 const nodes = mapped(state); const box = frame && nodes.get(frame.id); const gap = 20;
 const all = around([...nodes.values()].filter(node => !node.ends)); const area = box ? { x: box.x + gap, y: box.y + gap, w: box.w - gap * 2 } : { x: all.x, y: placedLow(nodes, all), w: Math.max(all.w, 1000) };
 const others = box ? insideOf(nodes, box.id).flatMap(id => nodes.get(id) ?? []) : [...nodes.values()].filter(node => isLoose(node.thing));
 const free = (/** @type {number} */ x, /** @type {number} */ y) => others.every(one => x + size.w + gap <= one.x || one.x + one.w + gap <= x || y + size.h + gap <= one.y || one.y + one.h + gap <= y);
 for (let y = area.y; ; y += gap) for (let x = area.x; x === area.x || x + size.w <= area.x + area.w; x += gap) if (free(x, y)) {
  // A frame with no room left grows downward.
  const low = box ? y + size.h + gap - box.y : 0; const wide = box ? size.w + gap * 2 : 0;
  return { at: { x: x + size.w / 2, y: y + size.h / 2 }, acts: box && (low > box.h || wide > box.w) ? write(box.id, { h: Math.max(low, box.h), w: Math.max(wide, box.w) }) : [] };
 }
}
/** Where loose things without a place begin: beside those there already, else under the map. @param {Map<string,import('./layout.mjs').Placed>} nodes @param {{y:number,h:number}} all */
function placedLow(nodes, all) { const map = around([...nodes.values()].filter(node => inTree(node.thing))); return Math.min(all.y + all.h, map.y + map.h) + 60; }

/** @type {Record<string,(doing:Doing)=>Done>} */
const does = {
 add({ ask, state, thing, newId, tasks }) {
  const kind = ask.kind ?? 'node'; const id = newId(); const ref = ask.ref ? { ref: String(ask.ref) } : {};
  if (kind === 'node') {
   const parent = thing(ask.to ?? 'root'); if (!inTree(parent)) throw new Not('notANode', String(ask.to)); const data = { ...words(ask, true), ...joinedTo(ask, tasks) }; if (!data.title) throw new Not('noWords');
   const branch = ask.outline === undefined ? [] : outline(ask.outline); const first = add(state, { id, parent: parent.id, index: place(ask, state, parent.id, thing), data }); const after = play(state, first);
   return { acts: [...first, ...branch.length ? paste(after, id, branch, newId).acts : []], made: [{ id, ...ref, title: data.title }] };
  }
  if (said(ask.task)) throw new Not('joinNotANode'); const data = words(ask, false);
  if (kind === 'arrow') { const [from, to] = [thing(ask.from), thing(ask.to)]; const acts = join(state, { id, from: from.id, to: to.id, data }); if (!acts.length) throw new Not('arrowInvalid'); return { acts, made: [{ id, ...ref }] }; }
  const box = kindOf(kind)?.box; if (!box) throw new Not('kindInvalid'); if (kind === 'image') { if (!ask.image) throw new Not('imageInvalid'); data.image = ask.image; data.w ??= ask.size?.w; data.h ??= ask.size?.h; }
  else if (kind !== 'frame' && !data.title) throw new Not('noWords');
  for (const [name, value] of Object.entries(firstLook(kind))) data[name] ??= value;
  const size = { w: data.w ?? box.w, h: data.h ?? box.h }; const frame = ask.in === undefined ? null : thing(ask.in); if (frame && frame.kind !== 'frame') throw new Not('notAFrame', String(ask.in));
  const x = number(ask.x); const y = number(ask.y); const at = x !== undefined && y !== undefined ? { at: { x: x + size.w / 2, y: y + size.h / 2 }, acts: [] } : room(state, size, frame);
  return { acts: [...at.acts, ...put(state, { id, kind, at: at.at, data: { ...data, ...size } })], made: [{ id, ...ref, ...data.title ? { title: data.title } : {} }] };
 },
 outline({ ask, state, thing, newId }) {
  const parent = thing(ask.to ?? 'root'); if (!inTree(parent)) throw new Not('notANode', String(ask.to)); const list = outline(ask.outline); if (!list.length) throw new Not('noWords');
  const { acts } = paste(state, parent.id, list, newId); const tops = acts.flatMap(act => act.op === 'put' && act.parent === parent.id ? [act] : []);
  return { acts, made: tops.map(act => ({ id: act.id, title: act.data.title })) };
 },
 edit({ ask, state, thing, knows, tasks }) {
  const one = thing(ask.id); const tree = inTree(one);
  if (said(ask.task)) { if (!tree || one.id === state.board.root) throw new Not('joinNotANode', one.id); if (one.data.join) throw new Not('alreadyJoined', one.id, undefined, one.data.join); }
  const data = { ...words(tree ? { ...ask, text: undefined } : ask, tree), ...joinedTo(ask, tasks) }; const seen = knows?.things.get(one.id); const small = tree ? smallOf(ask, one, data, seen) : null; const was = wordsIn(one);
  if (small) data.note = small.note || null; if (!Object.keys(data).length) throw new Not('nothingToDo');
  // None is written over that the Agent has not been given whole, or that changed since: it is told them as they are now.
  /** @type {Words} */ const unseen = {}; let since = false;
  for (const name of /** @type {const} */ (['title', 'note', 'link'])) {
   if (!knows || !(name in data) || String(data[name] ?? '') === was[name]) continue;
   const { before, now } = name === 'note' && small ? small : { before: seen?.[name], now: was[name] }; if (before === undefined ? !now : before === now) continue; unseen[name] = was[name]; since ||= before !== undefined;
  }
  if (Object.keys(unseen).length) throw new Not(since ? 'changedSince' : 'notGiven', one.id, unseen);
  /** @type {Words} */ const learnt = {}; for (const name of /** @type {const} */ (['title', 'link'])) if (name in data) learnt[name] = String(data[name] ?? '');
  if ('note' in data) Object.assign(learnt, small ? small.learnt : { note: String(data.note ?? '') });
  const what = Object.keys(data).flatMap(name => name === 'join' ? ['joined to its Task'] : name !== 'note' ? ['w', 'h'].includes(name) ? ['size'] : [name] : [small?.what ? `details: ${small.what}` : 'details']);
  return { acts: write(one.id, data), altered: [{ id: one.id, what: [...new Set(what)] }], learnt: [[one.id, learnt]] };
 },
 move({ ask, state, thing }) {
  const one = thing(ask.id);
  if (inTree(one)) {
   if (one.id === state.board.root) throw new Not('rootStays'); const parent = ask.to === undefined && one.parent ? thing(one.parent) : thing(ask.to); if (!inTree(parent)) throw new Not('notANode', String(ask.to));
   const acts = hang(state, one.id, parent.id, place(ask, state, parent.id, thing, one.id)); if (!acts.length) throw new Not('underItself'); return { acts, altered: [{ id: one.id, what: ['moved'] }] };
  }
  if (!isLoose(one)) throw new Not('arrowFollows'); const nodes = mapped(state); const at = /** @type {import('./layout.mjs').Placed} */(nodes.get(one.id)); let x = number(ask.x); let y = number(ask.y); /** @type {Act[]} */ let grows = [];
  if (ask.in !== undefined) { const frame = thing(ask.in); if (frame.kind !== 'frame') throw new Not('notAFrame', String(ask.in)); const free = room(state, at, frame); x = free.at.x - at.w / 2; y = free.at.y - at.h / 2; grows = free.acts; }
  if (x === undefined || y === undefined) throw new Not('noPlace'); return { acts: [...grows, ...shifted(state, nodes, [one.id], { x: x - at.x, y: y - at.y })], altered: [{ id: one.id, what: ['moved'] }] };
 },
 fold({ ask, state, thing }) { const one = thing(ask.id); if (!inTree(one) || one.id === state.board.root || !branches(state).get(one.id)?.length) throw new Not('nothingToFold', String(ask.id)); return { acts: write(one.id, { folded: ask.folded === false ? null : true }), altered: [{ id: one.id, what: [ask.folded === false ? 'opened' : 'folded'] }] }; },
 delete({ ask, state, thing }) { const one = thing(ask.id); if (one.id === state.board.root) throw new Not('rootStays'); const under = inTree(one) ? branchOf(branches(state), one.id).length - 1 : 0; return { acts: removed(state, [one.id]), altered: [{ id: one.id, what: [`deleted${under ? ` with the ${under} under it` : ''}`] }] }; },
 rename({ ask, state, knows }) {
  const title = String(ask.title ?? '').trim(); if (!title) throw new Not('noWords'); const now = String(state.board.title ?? '');
  if (knows && now && now !== title && knows.name !== now) throw new Not(knows.name === undefined ? 'notGiven' : 'changedSince', undefined, { title: now }); return { acts: [{ op: 'board', set: { title } }] };
 },
 tidy({ state }) { return { acts: tidy(state, mapped(state)) }; },
 archive: () => ({ archive: true }),
};
const outline = (/** @type {any} */ text) => listed(Array.isArray(text) ? text.join('\n') : String(text ?? ''));
/** Where among its new siblings a node goes: before or after one that is named, else last. @param {any} ask @param {State} state @param {string} parent @param {(name:any)=>Thing} thing @param {string} [moving] */
function place(ask, state, parent, thing, moving) {
 const beside = ask.before ?? ask.after; if (beside === undefined) return undefined; const one = thing(beside);
 const at = (branches(state).get(parent) ?? []).filter(kid => kid.id !== moving).findIndex(kid => kid.id === one.id); if (at < 0) throw new Not('notBeside', String(beside)); return ask.before !== undefined ? at : at + 1;
}
