import type { Node, NodeChange } from '@xyflow/react';
import { newId } from '@/lib/new-id';
import * as acts from '@/lib/whiteboards/acts.mjs';
import { safeActs } from '@/lib/whiteboards/clean-acts.mjs';
import { branchOf, type Act, type Answer, type State, type Thing } from '@/lib/whiteboards/doc.mjs';
import { arrange, type Placed, type Side, type Size } from '@/lib/whiteboards/layout.mjs';
import { listed } from '@/lib/whiteboards/paste.mjs';
import { boardSync, type Saving, type Sent } from '@/lib/whiteboards/sync.mjs';
import { deedOf, joined, reverse, type Deed } from '@/lib/whiteboards/undo.mjs';

// One open whiteboard (#5050): what is on it, where each node goes, which one is chosen or written in, and what this person
// did since they opened it. It is no React state: the parts of the page read what they draw from `get` (useMap in ./use-map),
// so writing in one node of five hundred draws that node. Every act of the toolbar, the keyboard and a drag goes through `act`.
export type FlowNode = Node<{ node: Placed }>;
export type View = {
 state: State; nodes: Map<string, Placed>; kids: Map<string, Thing[]>; flow: FlowNode[]; shift: { x: number, y: number };
 chosen: string | null; editing: string | null; target: string | null; dragging: ReadonlySet<string>; saving: Saving; undo: boolean; redo: boolean;
 /** Every node has been measured once: the map may be shown. */
 ready: boolean;
};
type Send = { first: Answer, send: (acts: Act[], since: number) => Promise<Sent>, read: () => Promise<Sent>, refused: (why: string) => void, whole: (what: Whole) => Promise<boolean>, wait?: number };
/** What is done to a board as one thing, and not to what is on it. */
export type Whole = 'share' | 'private' | 'restore';
type Then = { choose?: string | null, edit?: string, joins?: boolean, hold?: string };
const nobody: ReadonlySet<string> = new Set();
/** Where a node is held to: the edge its line comes to and its top, the middle of the central topic. */
const held = (node: Placed) => ({ x: node.depth === 0 ? node.x + node.w / 2 : node.side === 'right' ? node.x : node.x + node.w, y: node.y });

export function boardMap({ first, send, read, refused, whole, wait }: Send) {
 const listeners = new Set<() => void>(); const sizes = new Map<string, Size>(); const folds = new Map<string, boolean>();
 let done: { deed: Deed, stretch: number }[] = []; let undone: Deed[] = [];
 // One stretch of writing is one act to take back, the node it was made with among it.
 let stretch = 0; let fresh: string | null = null; let ended = false; let acting = false; let over = false; let home = () => {}; let settled = false;
 // What the map was last held by, for the sizes that come a moment after a node is drawn.
 let kept: string | undefined;
 // Saves the words being typed, before the pause that would.
 let typed: (() => void) | null = null;
 const sync = boardSync({ first, send, read, refused, wait, changed: () => { if (!acting) draw(); } });
 // An act is drawn once, by who did it, who knows what stays where it is.
 const commit = (list: Act[]) => { acting = true; try { sync.commit(list); } finally { acting = false; } };
 const mayEdit = () => sync.view().board.edits;
 // A reader folds for themselves alone; a person who may change the board folds it for everyone.
 const folded = (thing: Thing) => mayEdit() ? thing.data.folded === true : folds.get(thing.id) ?? thing.data.folded === true;
 const laid = arrange(sync.view(), sizes, folded);
 let view: View = { state: sync.view(), ...laid, flow: [], shift: { x: 0, y: 0 }, chosen: null, editing: null, target: null, dragging: nobody, saving: 'saved', undo: false, redo: false, ready: false };

 function set(next: Partial<View>) { view = { ...view, ...next }; if (!ended) listeners.forEach(listener => listener()); }
 function flowOf(nodes: Map<string, Placed>, shift: View['shift']) {
  const was = new Map(view.flow.map(one => [one.id, one])); const edits = mayEdit();
  return [...nodes.values()].map(node => {
   const old = was.get(node.id); const x = node.x + shift.x; const y = node.y + shift.y; const measured = sizes.get(node.id); const draggable = edits && node.depth > 0; const before = old?.data.node;
   // The same object for a node nothing changed on, so the canvas draws only what did.
   if (old && before && old.position.x === x && old.position.y === y && old.measured?.width === measured?.w && old.measured?.height === measured?.h && old.draggable === draggable && before.thing === node.thing
    && before.color === node.color && before.side === node.side && before.depth === node.depth && before.hides === node.hides && before.kids === node.kids) return old;
   return { id: node.id, type: node.thing.kind, position: { x, y }, data: { node }, draggable, selectable: false, focusable: false, initialWidth: node.w, initialHeight: node.h,
    ...measured ? { measured: { width: measured.w, height: measured.h } } : {}, domAttributes: { 'aria-roledescription': undefined } } as FlowNode;
  });
 }
 // The map arranged again. The node a person is at stays where it is on their screen, and the others make room around it.
 // `hold` names another to hold to, for a node that was itself put somewhere.
 function draw(near: string | null = null, more: Partial<View> = {}, hold?: string) {
  const state = sync.view(); const next = arrange(state, sizes, folded); const now = { ...view, ...more };
  const has = (id: string | null) => id && next.nodes.has(id) ? id : null;
  const chosen = has(now.chosen); const editing = has(now.editing);
  const anchor = (hold ? [hold] : [editing, chosen, near]).find(id => id && view.nodes.has(id) && next.nodes.has(id));
  if (!hold || hold !== kept) kept = anchor ?? undefined;
  let { shift } = view;
  if (anchor) { const was = held(view.nodes.get(anchor) as Placed); const is = held(next.nodes.get(anchor) as Placed); if (was.x !== is.x || was.y !== is.y) shift = { x: shift.x + was.x - is.x, y: shift.y + was.y - is.y }; }
  set({ ...more, state, ...next, shift, flow: flowOf(next.nodes, shift), chosen, editing, saving: sync.saving(), undo: done.length > 0, redo: undone.length > 0, ready: view.ready || settled && [...next.nodes.keys()].every(id => sizes.has(id)) });
 }

 /** What a person did, shown now and saved in a moment. `joins`: part of the writing under way, taken back with it.
  * `hold`: the node that stays where it is on the screen, when it is not the one chosen. */
 function act(asked: Act[], { choose, edit: write, joins = false, hold }: Then = {}) {
  if (!mayEdit()) return false;
  const before = sync.view(); const near = view.chosen;
  // Made safe here as the server makes it, so the page and this person's undo know what is kept.
  const list = safeActs(asked, id => before.things.get(id)?.kind) ?? [];
  if (!list.length) return false;
  commit(list);
  let deed: Deed = deedOf(before, sync.view(), list);
  // Which way the board grows is settled by its first node, and stays settled when that node is taken back.
  if (joins) deed = { ...deed, board: null };
  const last = done[done.length - 1];
  if (joins && last?.stretch === stretch) { deed = joined(last.deed, deed); done = [...done.slice(0, -1), ...deed.things.length || deed.board ? [{ deed, stretch }] : []]; }
  else if (deed.things.length || deed.board) done = [...done, { deed, stretch: joins ? stretch : -1 }];
  undone = [];
  draw(near, { ...choose !== undefined ? { chosen: choose } : {}, ...write !== undefined ? { chosen: write, editing: write } : {} }, hold);
  return true;
 }
 const nodeIs = (id: string | null): id is string => Boolean(id && view.state.things.has(id));

 const map = {
  get: () => view,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  act,
  choose(id: string | null) { if (view.editing && view.editing !== id) map.finish(); if (view.chosen !== id) { kept = undefined; set({ chosen: id }); } },
  /** Opens a node to write in. `typed`: by a letter, which takes the place of the words that are there. */
  edit(id: string | null = view.chosen, typed = false) { if (!mayEdit() || !nodeIs(id) || view.editing === id) return; map.finish(); stretch += 1; fresh = null; over = typed; set({ chosen: id, editing: id }); },
  typesOver: () => over,
  /** Gives the keyboard back to the map, which says where that is with `home`. */
  focus() { home(); },
  home(give: () => void) { home = give; },
  /** The words as they stand while a person writes them: saved a moment later, one act with the rest of the writing. */
  write(id: string, title: string) { if (nodeIs(id) && (view.state.things.get(id)?.data.title ?? '') !== title) act(acts.write(id, { title: title || null }), { joins: true }); },
  /** The field being written in says how its words are saved: they are asked for when the page is left. */
  writes(save: () => void) { typed = save; return () => { if (typed === save) typed = null; }; },
  /** The end of writing in a node. One just added and left empty goes again. */
  finish(of: string | null = view.editing) {
   const id = view.editing; if (!id || of !== id) return; typed?.();
   const thing = view.state.things.get(id); const empty = fresh === id && thing && !thing.data.title && !view.kids.get(id)?.length; const beside = view.nodes.get(id)?.parent ?? null;
   fresh = null;
   if (empty) act(acts.remove(view.state, id), { joins: true, choose: beside });
   set({ editing: null });
  },
  addChild(under = view.chosen ?? view.state.board.root) { map.finish(); if (!nodeIs(under)) return; const id = newId(); stretch += 1; over = false; if (act(acts.add(view.state, { id, parent: under }), { edit: id, joins: true })) fresh = id; },
  addBeside(next = view.chosen ?? view.state.board.root) { map.finish(); if (!nodeIs(next)) return; const id = newId(); stretch += 1; over = false; if (act(acts.addBeside(view.state, next, id), { edit: id, joins: true })) fresh = id; },
  remove(id = view.chosen) {
   if (!nodeIs(id)) return; map.finish(); const node = view.nodes.get(id); const list = node?.parent ? view.kids.get(node.parent) ?? [] : []; const at = list.findIndex(one => one.id === id);
   const next = [list[at + 1], list[at - 1]].find(one => one && view.nodes.get(one.id)?.side === node?.side)?.id ?? node?.parent ?? null;
   act(acts.remove(view.state, id), { choose: next });
  },
  fold(id = view.chosen) {
   if (!nodeIs(id) || id === view.state.board.root || !view.kids.get(id)?.length) return;
   const thing = view.state.things.get(id) as Thing; const shut = !folded(thing);
   map.finish();
   // What was chosen inside a branch being folded goes to the node that hides it.
   const inside = shut && view.chosen && branchOf(view.kids, id).includes(view.chosen) ? id : view.chosen;
   if (mayEdit()) act(acts.write(id, { folded: shut || null }), { choose: inside }); else { folds.set(id, shut); draw(id, { chosen: inside }); }
  },
  /** A pasted list added as a branch; false when the text is no list. */
  paste(text: string, under = view.chosen) {
   if (!mayEdit() || !nodeIs(under)) return false;
   const list = listed(text); if (!list.length) return false;
   const { acts: added, first: top } = acts.paste(view.state, under, list, newId); const writing = view.editing;
   act(added, writing ? {} : { choose: top }); if (writing) stretch += 1; return true;
  },
  undo() {
   map.finish(); let back: Act[] = [];
   // What another person changed since is theirs: an act with nothing of this person's left to take back is passed over.
   while (!back.length && done.length) { const { deed } = done[done.length - 1]; done = done.slice(0, -1); back = reverse(sync.view(), deed); }
   turn(back, deed => { undone = [...undone, deed]; });
  },
  redo() {
   map.finish(); let again: Act[] = [];
   while (!again.length && undone.length) { const deed = undone[undone.length - 1]; undone = undone.slice(0, -1); again = reverse(sync.view(), deed); }
   turn(again, deed => { done = [...done, { deed, stretch: -1 }]; });
  },
  /** The page's letters have come: what is measured from now on is how wide the words are. */
  settle() { settled = true; draw(); },
  /** The sizes the page drew the nodes at. */
  measured(changes: Iterable<NodeChange<FlowNode>>) {
   let changed = false;
   for (const change of changes) {
    if (change.type !== 'dimensions' || !change.dimensions) continue;
    const { width: w, height: h } = change.dimensions; const was = sizes.get(change.id);
    if (w && h && (was?.w !== w || was.h !== h)) { sizes.set(change.id, { w, h }); changed = true; }
   }
   if (changed) draw(view.state.board.root, {}, view.editing ? undefined : kept);
  },
  dragStart(id: string) { map.finish(); set({ chosen: id, dragging: new Set(branchOf(view.kids, id)) }); },
  dragOver(target: string | null) { if (view.target !== target) set({ target }); },
  /** The end of a drag: hung under the node it was dropped on, else put down `by` from its place. */
  dragEnd(id: string, by: { x: number, y: number } | null) {
   const { target, nodes, state } = view; view = { ...view, target: null, dragging: nobody };
   const hold = target ?? state.board.root;
   if (!by || !act(target ? acts.hang(state, id, target) : acts.place(state, nodes, id, by), { choose: id, hold })) draw();
  },
  whole,
  receive: sync.receive, since: sync.since,
  flush: () => { typed?.(); return sync.flush(); }, left: () => { typed?.(); return sync.left(); },
  /** The page has gone: nothing more is drawn or sent. */
  end() { ended = true; sync.end(); },
 };
 function turn(list: Act[], keep: (deed: Deed) => void) {
  if (!list.length) { draw(); return; }
  const before = sync.view(); const near = view.chosen; commit(list); keep(deedOf(before, sync.view(), list));
  // The person is shown what came back or changed.
  const seen = list.flatMap(one => one.op === 'put' || one.op === 'patch' ? [one.id] : []); const things = sync.view().things;
  // A node that goes back to where it was is seen to go: the map is held by the central topic, not by it.
  draw(near, near && things.has(near) ? {} : { chosen: seen.find(id => things.has(id)) ?? null }, near && seen.includes(near) ? sync.view().board.root : undefined);
 }
 view.flow = flowOf(view.nodes, view.shift);
 return map;
}
export type BoardMap = ReturnType<typeof boardMap>;
export type { Side };
