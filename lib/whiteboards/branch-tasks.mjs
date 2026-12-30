import { branchOf } from './doc.mjs';
import { joinRead } from './joins.mjs';
import { arrange } from './layout.mjs';

// Which Tasks a branch of a whiteboard would make, and which of them waits for which (#5149): read off the board as it is now
// and what a person ticked in the window, every time, and kept nowhere. The order becomes the Engine's own links between Tasks.
//
// The order is walked as one drawing of points. Every node of the map has a beginning and an end, and between them its Task when it
// has one. A branch begins with its heading and ends when all of it has; an arrow goes from the end of one node to the beginning of
// the other, and so does "one after another". A node with no Task lets the order through, so what was left out breaks no chain.
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Thing} Thing */
/** @typedef {{state:State,kids:Map<string,Thing[]>,nodes:ReadonlyMap<string,{side:string,y:number,h:number}>,works:ReadonlyMap<string,{state:string,done?:boolean,after?:readonly string[]}>,kanban:string}} On
 * `nodes`: those shown, where they stand; `works`: what each join was read as, with the other joins the Engine says it waits for; `kanban`: the Kanban board the Tasks go on */
/** @typedef {{ticked:ReadonlySet<string>,order?:ReadonlyMap<string,readonly string[]>,beside?:boolean,made?:ReadonlyMap<string,readonly string[]>}} Chosen
 * `order`: the nodes under one heading as the person moved them; `beside`: side by side, not one after another; `made`: what each Task made from this window was made to wait for */
/** Why a Task cannot be made: what it waits for is on another Kanban board, cannot be opened by this person, or cannot be made itself.
 * @typedef {{why:'elsewhere'|'closed'|'before',by:string}} Stuck */
/** @typedef {{id:string,under:string|null,depth:number,heading:boolean,ticked:boolean,join:string|null,outside:boolean,after:string[],stuck:Stuck|null,up:boolean,down:boolean,own:boolean,stays:boolean}} Row
 * `outside`: not of the branch, and there because something in it waits for its Task; `own`: becomes a Task unless the person leaves it out; `stays`: its branch holds Work, and it is not what is made of it (#5239) */
/** @typedef {{rows:Row[],order:string[],circles:{from:string,to:string}[][],unmet:{from:string,to:string}[],caught:string[]}} Plan
 * `order`: the Tasks that can be made, each after what it waits for; `caught`: those in a circle; `unmet`: arrows from a node outside the branch that has no Task */

/** The most Tasks one press makes. */
export const mostTasks = 50;

/** The chosen nodes without those that hang under another of them. @param {On} on @param {Iterable<string>} chosen */
function topsOf({ state, kids }, chosen) {
 const asked = new Set([...chosen].filter(id => state.things.get(id)?.kind === 'topic'));
 for (const id of [...asked]) if (asked.has(id)) for (const under of branchOf(kids, id).slice(1)) asked.delete(under);
 return branchOf(kids, state.board.root).filter(id => asked.has(id));
}

/** Whether what is chosen can become Tasks: a node with others under it, or several nodes. @param {Pick<On,'state'|'kids'>} on @param {ReadonlySet<string>} chosen */
export function makesTasks({ state, kids }, chosen) {
 const nodes = [...chosen].filter(id => state.things.get(id)?.kind === 'topic');
 return nodes.length > 1 || nodes.length === 1 && Boolean(kids.get(nodes[0])?.length);
}

/** What each node hangs under. @param {Map<string,Thing[]>} kids */
const parentsIn = kids => new Map([...kids].flatMap(([parent, list]) => list.map(kid => /** @type {[string,string]} */ ([kid.id, parent]))));

/** The nodes a node stands under, from the central topic down. @param {Pick<On,'state'|'kids'>} on @param {string} id @returns {Thing[]} */
export function headingsOf({ state, kids }, id) {
 const parents = parentsIn(kids); /** @type {Thing[]} */ const over = [];
 for (let up = parents.get(id); up; up = parents.get(up)) { const thing = state.things.get(up); if (thing) over.unshift(thing); }
 return over;
}

/** Which nodes of these branches are made into Tasks, and which stay on the board: in a branch that holds Work, the Work with no Work
 * under it is made and all else stays (#5239); in any other the ends are made, and its headings go with them.
 * @param {Pick<On,'state'|'kids'>} on @param {string[]} tops */
function ownIn({ state, kids }, tops) {
 const parents = parentsIn(kids); /** @type {Set<string>} */ const own = new Set(); /** @type {Set<string>} */ const stays = new Set();
 for (const branch of tops.map(top => branchOf(kids, top))) {
  const work = branch.filter(id => id !== state.board.root && state.things.get(id)?.data.level === 'work'); /** @type {Set<string>} */ const holds = new Set();
  for (const id of work) for (let up = parents.get(id); up && !holds.has(up); up = parents.get(up)) holds.add(up);
  const made = new Set(work.length ? work.filter(id => !holds.has(id)) : branch.filter(id => id !== state.board.root && !kids.get(id)?.length));
  for (const id of branch) if (made.has(id)) own.add(id); else if (work.length) stays.add(id);
 }
 return { own, stays };
}

/** The Tasks ticked when the window opens: its Work or its ends, as many of the first ones as one press makes, and before them those in a circle, so that it is named. @param {On} on @param {Iterable<string>} chosen @returns {string[]} */
export function firstTicks(on, chosen) {
 const ends = [...ownIn(on, topsOf(on, chosen)).own].filter(id => !joinRead(on.state.things.get(id)?.data.join));
 if (ends.length <= mostTasks) return ends; const { caught, order } = branchTasks(on, chosen, { ticked: new Set(ends) });
 return [...new Set([...caught, ...order, ...ends])].slice(0, mostTasks);
}

/** The number of the knot each point is in: points that go round to each other share one, and every line goes to the same number or to a
 * lower one (Tarjan's, with no recursion: a board may be as deep as it holds nodes). @param {number[][]} next */
function knotsOf(next) {
 const knot = new Int32Array(next.length).fill(-1); const seen = new Int32Array(next.length); const low = new Int32Array(next.length); const line = new Int32Array(next.length); /** @type {number[]} */ const open = []; let turn = 0; let count = 0;
 for (let start = 0; start < next.length; start += 1) {
  if (seen[start]) continue; const path = [start]; seen[start] = low[start] = turn += 1; open.push(start);
  while (path.length) {
   const at = path[path.length - 1];
   if (line[at] < next[at].length) { const to = next[at][line[at]]; line[at] += 1; if (!seen[to]) { seen[to] = low[to] = turn += 1; open.push(to); path.push(to); } else if (knot[to] < 0) low[at] = Math.min(low[at], seen[to]); continue; }
   path.pop(); if (path.length) { const up = path[path.length - 1]; low[up] = Math.min(low[up], low[at]); }
   if (low[at] === seen[at]) { for (let one = open.pop(); one !== undefined; one = open.pop()) { knot[one] = count; if (one === at) break; } count += 1; }
  }
 }
 return { knot, count };
}

/** @param {On} on @param {Iterable<string>} chosen @param {Chosen} asked @returns {Plan} */
export function branchTasks(on, chosen, { ticked, order: moved = new Map(), beside = false, made = new Map() }) {
 const { state: { board, things }, kids, works, kanban } = on; const tops = topsOf(on, chosen);
 const all = branchOf(kids, board.root); const at = new Map(all.map((id, index) => [id, index]));
 const parents = parentsIn(kids);
 const scope = new Set(tops.flatMap(id => branchOf(kids, id)));
 const becomes = ownIn(on, tops);
 const above = (/** @type {string} */ id) => { const path = [id]; for (let up = parents.get(id); up; up = parents.get(up)) path.push(up); return path; };

 /** The nodes that have a Task to wait for: one to make now, or one made before. @type {Map<string,'new'|'joined'>} */ const has = new Map(); /** @type {Map<string,Stuck['why']>} */ const shut = new Map();
 for (const id of all) {
  const join = joinRead(things.get(id)?.data.join);
  if (!join) { if (scope.has(id) && ticked.has(id) && id !== board.root) has.set(id, 'new'); continue; }
  if (join.kind !== 'task') continue;
  const work = works.get(/** @type {string} */ (things.get(id)?.data.join)); const elsewhere = join.board !== kanban;
  // What is gone, or done on another board, holds nobody back.
  if (work?.state === 'gone' || elsewhere && work?.done) continue;
  has.set(id, 'joined'); if (elsewhere) shut.set(id, 'elsewhere'); else if (work?.state === 'closed') shut.set(id, 'closed');
 }

 // The points: a node's beginning, its Task and its end.
 const begin = (/** @type {string} */ id) => /** @type {number} */ (at.get(id)) * 3; const task = (/** @type {string} */ id) => begin(id) + 1; const end = (/** @type {string} */ id) => begin(id) + 2;
 /** @type {number[][]} */ const next = Array.from({ length: all.length * 3 }, () => []); /** @type {number[][]} */ const before = next.map(() => []);
 const line = (/** @type {number} */ from, /** @type {number} */ to) => { next[from].push(to); before[to].push(from); };
 for (const id of all) {
  // Nothing new goes before a Task that is there already.
  if (has.get(id) === 'new') line(begin(id), task(id)); else line(begin(id), end(id));
  if (has.has(id)) line(task(id), end(id));
  for (const kid of kids.get(id) ?? []) { line(begin(id), begin(kid.id)); line(end(kid.id), end(id)); if (has.get(id) === 'new') line(end(kid.id), task(id)); }
 }
 /** @type {{from:string,to:string,start:number}[]} */ const arrows = []; /** @type {Map<string,Set<string>>} */ const direct = new Map(); /** Which nodes under one heading come before which. @type {Map<string,Set<string>>} */ const held = new Map();
 for (const thing of things.values()) {
  if (thing.kind !== 'arrow') continue; const { from, to } = thing.data; if (from === to || !at.has(from) || !at.has(to)) continue;
  const over = above(from); const under = above(to);
  // Between a node and its own heading the tree has said the order: only a heading that is itself a Task can come first.
  if (over.includes(to) || under.includes(from) && !has.has(from)) continue;
  arrows.push({ from, to, start: under.includes(from) ? task(from) : end(from) });
  if (has.has(from)) direct.set(to, (direct.get(to) ?? new Set()).add(from));
  const met = over.find(id => under.includes(id)); const [first, second] = [over, under].map(path => path[path.indexOf(/** @type {string} */ (met)) - 1]); held.set(first, (held.get(first) ?? new Set()).add(second));
 }
 for (const { start, to } of arrows) line(start, begin(to));
 /** Walks along the lines, or back along them: `over` forgets the last one, `to` goes on from a point, `met` says whether a point was come to. */
 const walker = (/** @type {number[][]} */ lines) => {
  const seen = new Int32Array(lines.length); let now = 0; /** @type {number[]} */ const list = [];
  return { over: () => { now += 1; }, met: (/** @type {number} */ point) => seen[point] === now, to: (/** @type {number} */ from) => { if (seen[from] === now) return; seen[from] = now; list.push(from); for (let one = list.pop(); one !== undefined; one = list.pop()) for (const to of lines[one]) if (seen[to] !== now) { seen[to] = now; list.push(to); } } };
 };
 const ahead = walker(next); const behind = walker(before);

 // Arrows that go round and come back to a Task there is to make.
 /** @type {Map<number,{from:string,to:string}[]>} */ const rounds = new Map(); /** @type {Set<string>} */ const caught = new Set(); const { knot: round } = knotsOf(next);
 for (const { from, to, start } of arrows) if (round[start] === round[begin(to)]) rounds.set(round[start], [...rounds.get(round[start]) ?? [], { from, to }]);
 for (const [id, how] of has) if (how === 'new' && rounds.has(round[task(id)])) caught.add(id);
 const tied = new Set([...caught].map(id => round[task(id)])); const circles = [...rounds].flatMap(([number, some]) => tied.has(number) ? [some] : []);

 /** Where every node stands with nothing folded: what is folded away has its order too. @type {On['nodes']|undefined} */ let whole;
 // The nodes under one heading, from the first to the last: as they stand on the board, as the person moved them, and an arrow over both.
 const inOrder = (/** @type {string} */ parent, /** @type {string[]} */ list) => {
  const shown = list.every(id => on.nodes.has(id)) ? on.nodes : whole ??= arrange(on.state, new Map(), () => false).nodes; const stands = new Map(list.map((id, index) => { const place = shown.get(id); return [id, place ? [place.side === 'right' ? 0 : 1, place.y + place.h / 2, index] : [0, 0, index]]; }));
  const by = moved.get(parent); const rank = (/** @type {string} */ id) => { const found = by ? by.indexOf(id) : -1; return found < 0 ? Infinity : found; };
  const sorted = [...list].sort((a, b) => { const [one, two] = [rank(a), rank(b)]; if (one !== two) return one - two; const [x, y] = [/** @type {number[]} */(stands.get(a)), /** @type {number[]} */(stands.get(b))]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  if (!held.size) return sorted; const left = new Set(sorted); /** @type {Map<string,number>} */ const waits = new Map();
  for (const id of sorted) for (const to of held.get(id) ?? []) if (left.has(to)) waits.set(to, (waits.get(to) ?? 0) + 1);
  /** @type {string[]} */ const done = []; const take = (/** @type {string} */ id) => { left.delete(id); done.push(id); for (const to of held.get(id) ?? []) waits.set(to, (waits.get(to) ?? 0) - 1); };
  while (left.size) { let first; for (const id of left) if (!waits.get(id)) { first = id; break; } take(first ?? /** @type {string} */ (left.values().next().value)); }
  return done;
 };
 /** The lists that are shown, by the heading each stands under. @type {Map<string,string[]>} */ const lists = new Map();
 for (const top of tops) { const parent = parents.get(top) ?? ''; lists.set(parent, [...lists.get(parent) ?? [], top]); }
 const topLists = new Set(lists.keys()); for (const [parent, list] of lists) lists.set(parent, inOrder(parent, list));
 for (const id of scope) if (kids.get(id)?.length) lists.set(id, inOrder(id, (kids.get(id) ?? []).map(kid => kid.id)));
 if (!beside) for (const [parent, list] of lists) {
  if (!parent) continue;
  // Each after the one before it, and where an arrow says otherwise after the nearest one that may come first.
  const joins = [true];
  for (let index = 1; index < list.length; index += 1) {
   ahead.over(); behind.over(); joins[index] = false; if (arrows.length) { ahead.to(begin(list[index])); behind.to(begin(list[index])); }
   for (let first = index - 1; first >= 0; first -= 1) { if (ahead.met(end(list[first]))) continue; if (!behind.met(end(list[first]))) { line(end(list[first]), begin(list[index])); if (arrows.length) behind.to(end(list[first])); } if (joins[first]) { joins[index] = first === index - 1; break; } }
  }
 }
 // What a Task that is there waits for is known, from the Engine or from this window that made it, so what comes after it need not
 // wait for that again.
 const nodeOf = new Map([...has].flatMap(([id, how]) => how === 'joined' ? [[/** @type {string} */ (things.get(id)?.data.join), id]] : []));
 for (const [join, id] of nodeOf) for (const one of new Set([...made.get(id) ?? [], ...(works.get(join)?.after ?? []).map(other => nodeOf.get(other))])) if (one && has.has(one)) next[task(one)].push(task(id));

 // Which Tasks come after each point, a bit for each, without those it goes round with: what a knot goes to has a lower number, and is
 // known before it.
 const tasks = [...has.keys()]; const bit = new Int32Array(next.length).fill(-1); tasks.forEach((id, index) => { bit[task(id)] = index; }); const wide = Math.ceil(tasks.length / 32);
 const { knot, count } = knotsOf(next); const own = new Uint32Array(count * wide); const later = new Uint32Array(count * wide); const one = new Int32Array(count).fill(-1); /** @type {number[][]} */ const points = Array.from({ length: count }, () => []);
 knot.forEach((number, point) => { points[number].push(point); if (bit[point] >= 0) { one[number] = bit[point]; own[number * wide + (bit[point] >> 5)] |= 1 << (bit[point] & 31); } });
 points.forEach((list, number) => { for (const point of list) for (const to of next[point]) {
  // With one Task of a knot come all that are after it.
  const other = knot[to]; if (other === number || one[other] >= 0 && later[number * wide + (one[other] >> 5)] >>> (one[other] & 31) & 1) continue;
  for (let word = 0; word < wide; word += 1) later[number * wide + word] |= own[other * wide + word] | later[other * wide + word];
 } });
 const met = new Int32Array(next.length).fill(-1);
 const afterOf = (/** @type {string} */ id) => {
  // The nearest Tasks on every way back, without one another of them comes after; what an arrow or its own branch says is kept.
  const start = task(id); /** @type {number[]} */ const near = []; const back = [start]; met[start] = start;
  for (let point = back.pop(); point !== undefined; point = back.pop()) { if (bit[point] >= 0 && point !== start) near.push(point); else for (const to of before[point]) if (met[to] !== start) { met[to] = start; back.push(to); } }
  const kept = new Set([...direct.get(id) ?? [], ...branchOf(kids, id).slice(1).filter(one => has.has(one))].map(task)); const list = [...new Set([...near, ...kept])].sort((a, b) => a - b); if (list.length < 2) return list.map(point => tasks[bit[point]]);
  const among = new Uint32Array(wide); for (const point of list) among[bit[point] >> 5] |= 1 << (bit[point] & 31);
  return list.filter(point => kept.has(point) || !among.some((some, word) => some & later[knot[point] * wide + word])).map(point => tasks[bit[point]]);
 };

 /** @type {Row[]} */ const rows = [];
 const add = (/** @type {string} */ id, /** @type {number} */ depth, /** @type {string[]} */ list, outside = false) => {
  const place = list.indexOf(id); const free = (/** @type {number} */ first) => first >= 0 && first + 1 < list.length && !held.get(list[first])?.has(list[first + 1]);
  rows.push({ id, under: outside ? null : parents.get(id) ?? null, depth, heading: Boolean(kids.get(id)?.length), ticked: has.get(id) === 'new', join: things.get(id)?.data.join ?? null, outside, after: has.get(id) === 'new' ? afterOf(id) : [], stuck: null, up: free(place - 1), down: free(place), own: !outside && becomes.own.has(id), stays: !outside && becomes.stays.has(id) });
 };
 const show = (/** @type {string[]} */ list) => { const path = list.map(id => ({ id, depth: 0, list })).reverse(); for (let one = path.pop(); one; one = path.pop()) { add(one.id, one.depth, one.list); const under = kids.get(one.id)?.length ? lists.get(one.id) ?? [] : []; const { depth } = one; path.push(...under.map(id => ({ id, depth: depth + 1, list: under })).reverse()); } };
 for (const parent of topLists) show(lists.get(parent) ?? []);
 const inside = rows.length; for (const id of new Set(rows.flatMap(row => row.after))) if (!scope.has(id)) add(id, 0, [], true);
 rows.unshift(...rows.splice(inside));

 // Each after all it waits for; one that waits for what cannot be waited for is not made.
 /** @type {string[]} */ const order = []; const ready = new Set([...has].flatMap(([id, how]) => how === 'joined' ? [id] : [])); let left = rows.filter(row => row.ticked);
 while (left.length) {
  const later = left.filter(row => {
   if (!row.after.every(id => ready.has(id))) return true;
   const by = row.after.find(id => shut.has(id)); if (by) { row.stuck = { why: /** @type {Stuck['why']} */ (shut.get(by)), by }; shut.set(row.id, 'before'); } else order.push(row.id);
   ready.add(row.id); return false;
  });
  if (later.length === left.length) break; left = later;
 }
 // An arrow holds something back when a Task is where it comes from, or anywhere before.
 ahead.over(); for (const id of tasks) ahead.to(task(id));
 const unmet = arrows.filter(({ from: one, to }) => !scope.has(one) && branchOf(kids, to).some(id => has.get(id) === 'new') && !ahead.met(end(one))).map(({ from: one, to }) => ({ from: one, to }));
 return { rows, order, circles, unmet, caught: [...caught] };
}
