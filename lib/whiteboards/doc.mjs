import { agreementOf, withWords } from './agreement.mjs';
import { inTree } from './kinds.mjs';

// An open whiteboard as the page holds it (#5050): what the server has said, and a list of acts played on it the way the
// database plays them (public.whiteboard_apply), so what a person did shows before it is saved. Every function here answers
// with a new state and changes none it is given.
/** @typedef {{id:string,seq:number,kind:string,parent:string|null,rank:number,x:number|null,y:number|null,data:Record<string,any>,agent?:string,marks?:import('./agreement.mjs').Mark[]}} Thing `agent`: the Agent that put it there; `marks`: each time a person agreed to it, kept it or stopped it, the newest first */
/** @typedef {{id:string,company:string,title:string|null,topic?:string|null,shared:boolean,grows:'left'|'right'|'both'|null,root:string,seq:number,archived:boolean,mine:boolean,maker:string|null,edits:boolean,restores:boolean,agents?:Record<string,string>|null,people?:Record<string,{name:string,here:boolean}>|null,drew?:{agent:string|null,turn:string,at:string,archived?:boolean}|null}} Head `drew`: the last turn an Agent changed it in, while it can be taken back, and whether it archived it; `agents`: the names of those that put something on it; `people`: of who agreed to, kept, stopped or owns something on it, and whether they are still in the Company */
/** `topic`: the words of the central topic, which a board nobody named goes by, for who asks for none of its things. */
/** @typedef {{board:Head,items:(Thing|{id:string,seq:number,removed:true})[]}} Answer */
/** @typedef {{board:Head,things:Map<string,Thing>,gone:Map<string,number>}} State */
/** @typedef {{op:'put',id:string,kind:string,parent:string|null,rank:number,x:number|null,y:number|null,data:Record<string,any>,marks?:Thing['marks']}
 *  | {op:'patch',id:string,set:{parent?:string|null,rank?:number,x?:number|null,y?:number|null,data?:Record<string,any>}}
 *  | {op:'remove',ids:string[]} | {op:'board',set:{title?:string|null,grows?:'left'|'right'|'both'|null}}} Act */

/** @param {Answer} answer @returns {State} */
export const opened = answer => take({ board: answer.board, things: new Map(), gone: new Map() }, answer);

/** What the server says changed, taken in whatever order it arrives: a thing goes by the newest change of it.
 * @param {State} state @param {Answer} answer @returns {State} */
export function take(state, answer) {
 const things = new Map(state.things); const gone = new Map(state.gone);
 for (const item of answer.items) {
  if (item.seq < Math.max(things.get(item.id)?.seq ?? 0, gone.get(item.id) ?? 0)) continue;
  if ('removed' in item) { things.delete(item.id); gone.set(item.id, item.seq); } else { things.set(item.id, withWords(item)); gone.delete(item.id); }
 }
 return { board: answer.board.seq >= state.board.seq ? answer.board : state.board, things, gone };
}

const kept = (/** @type {Record<string,any>} */ data) => Object.fromEntries(Object.entries(data).filter(([, value]) => value !== null && value !== undefined));

/** @param {State} state @param {Act[]} acts @returns {State} */
export function play(state, acts) {
 if (!acts.length) return state;
 const things = new Map(state.things); let board = state.board;
 for (const act of acts) {
  if (act.op === 'board') board = { ...board, ...act.set };
  else if (act.op === 'remove') for (const id of act.ids) { if (id !== board.root) things.delete(id); }
  else {
   const was = things.get(act.id); if (act.op === 'patch' && !was) continue;
   const set = act.op === 'put' ? act : act.set;
   let parent = act.id === board.root ? null : set.parent === undefined ? was?.parent ?? null : set.parent;
   if (parent !== (was?.parent ?? null) && under(things, parent, act.id)) parent = was ? was.parent : board.root;
   // A thing brought back has what people agreed to on it again, as the server's answer says it.
   const marks = act.op === 'put' ? was?.marks ?? act.marks : undefined;
   things.set(act.id, act.op === 'put' ? { ...was?.agent ? { agent: was.agent } : {}, ...marks ? { marks } : {}, id: act.id, seq: was?.seq ?? 0, kind: act.kind, parent, rank: act.rank, x: act.x, y: act.y, data: kept(act.data) }
    : { .../** @type {Thing} */(was), ...act.set, parent, data: act.set.data ? kept({ .../** @type {Thing} */(was).data, ...act.set.data }) : /** @type {Thing} */(was).data });
  }
 }
 // An arrow goes when either of the things it joins has gone.
 for (const thing of things.values()) if (thing.kind === 'arrow' && !(things.has(thing.data.from) && things.has(thing.data.to))) things.delete(thing.id);
 return { board, things, gone: state.gone };
}

/** Whether `id` is `top` or hangs somewhere under it. @param {Map<string,Thing>} things @param {string|null} id @param {string} top */
export function under(things, id, top) {
 for (let at = id, step = 0; at && step <= things.size; step += 1) { if (at === top) return true; at = things.get(at)?.parent ?? null; }
 return false;
}

/** The nodes of the map by what they hang under, each list in its order. One whose parent is gone, or that no longer
 * reaches the central topic, shows under it. @param {State} state @returns {Map<string,Thing[]>} */
export function branches({ board, things }) {
 /** @type {Map<string,Thing[]>} */
 const found = new Map(); /** @type {Map<string,boolean>} */ const reaches = new Map([[board.root, true]]);
 const whole = (/** @type {Thing} */ thing) => {
  const path = []; let at = /** @type {Thing|undefined} */ (thing); let says;
  while (at && (says = reaches.get(at.id)) === undefined) { reaches.set(at.id, false); path.push(at.id); at = at.parent ? things.get(at.parent) : undefined; if (at && !inTree(at)) at = undefined; }
  // A loop, or a parent that is gone: the last one stepped on hangs under the central topic, and the rest follow it.
  if (!says && path.length) loose.add(path[path.length - 1]);
  for (const id of path) reaches.set(id, true);
 };
 const loose = new Set();
 for (const thing of things.values()) if (inTree(thing)) whole(thing);
 for (const thing of things.values()) {
  if (!inTree(thing) || thing.id === board.root) continue;
  const parent = loose.has(thing.id) || !thing.parent ? board.root : thing.parent;
  const list = found.get(parent); if (list) list.push(thing); else found.set(parent, [thing]);
 }
 for (const list of found.values()) list.sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1));
 return found;
}

/** A node with everything under it, the node first. @param {Map<string,Thing[]>} kids @param {string} id @returns {string[]} */
export function branchOf(kids, id) {
 const ids = [id];
 for (let at = 0; at < ids.length; at += 1) for (const kid of kids.get(ids[at]) ?? []) ids.push(kid.id);
 return ids;
}

/** The same as they are read, each node before what is under it and that before its next sibling. @param {Map<string,Thing[]>} kids @param {string} id @returns {string[]} */
export const inOrder = (kids, id) => [id, ...(kids.get(id) ?? []).flatMap(kid => inOrder(kids, kid.id))];

/** The nodes of a whole board that wait for a person's yes, in the order they are read. @param {Answer} answer @returns {string[]} */
export function proposedIn(answer) {
 const state = opened(answer);
 // The day only tells one agreed to from one to look at again.
 return inOrder(branches(state), state.board.root).filter(id => { const thing = state.things.get(id); return thing && agreementOf(thing, '')?.state === 'proposed'; });
}

/** Acts on their way to the server made fewer: a node's patches one after another are one, and a patch of a node being put
 * is part of the put. @param {Act[]} acts @returns {Act[]} */
export function squeeze(acts) {
 /** @type {Act[]} */ const few = [];
 for (const act of acts) {
  const last = few[few.length - 1];
  if (act.op === 'patch' && last?.op === 'patch' && last.id === act.id) few[few.length - 1] = { ...last, set: { ...last.set, ...act.set, ...last.set.data || act.set.data ? { data: { ...last.set.data, ...act.set.data } } : {} } };
  else if (act.op === 'patch' && last?.op === 'put' && last.id === act.id) few[few.length - 1] = { ...last, ...act.set, data: { ...last.data, ...act.set.data } };
  else if (act.op === 'board' && last?.op === 'board') few[few.length - 1] = { op: 'board', set: { ...last.set, ...act.set } };
  else few.push(act);
 }
 return few;
}
