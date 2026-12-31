import type { Node, NodeChange } from '@xyflow/react';
import { toast } from '@/app/toast';
import { newId } from '@/lib/new-id';
import * as acts from '@/lib/whiteboards/acts.mjs';
import { safeActs } from '@/lib/whiteboards/clean-acts.mjs';
import { branchOf, type Act, play, type Answer, type State, type Thing } from '@/lib/whiteboards/doc.mjs';
import { inTree, isLoose } from '@/lib/whiteboards/kinds.mjs';
import { longestNote, noteOver } from '@/lib/whiteboards/kinds/topic.mjs';
import { arrange, type Placed, type Size } from '@/lib/whiteboards/layout.mjs';
import { becomes, carried, placed, removed, shifted } from '@/lib/whiteboards/loose.mjs';
import { listed } from '@/lib/whiteboards/paste.mjs';
import { boardSync, type Saving, type Sent } from '@/lib/whiteboards/sync.mjs';
import { changedSince, deedOf, joined, reverse, type Deed } from '@/lib/whiteboards/undo.mjs';
import { say } from '../words';
import { loose0, looseMap, type Loose } from './store-loose';

// One open whiteboard (#5050): what is on it, where each node goes, which one is chosen or written in, and what this person
// did since they opened it. It is no React state: the parts of the page read what they draw from `get` (useMap in ./use-map),
// so writing in one node of five hundred draws that node. Every act of the toolbar, the keyboard and a drag goes through `act`.
export type FlowNode = Node<{ node: Placed }>;
export type View = {
 state: State; nodes: Map<string, Placed>; kids: Map<string, Thing[]>; flow: FlowNode[]; shift: { x: number, y: number };
 /** Everything chosen, and the one thing when it is one alone. */
 picked: ReadonlySet<string>; chosen: string | null; editing: string | null; target: string | null; dragging: ReadonlySet<string>; saving: Saving; undo: boolean; redo: boolean;
 /** Every node has been measured once: the map may be shown. */
 ready: boolean;
} & Loose;
type Send = { first: Answer, send: (acts: Act[], since: number) => Promise<Sent>, read: () => Promise<Sent>, refused: (why: string) => void, whole: (what: Whole) => Promise<boolean>, wait?: number };
/** What is done to a board as one thing, and not to what is on it. */
export type Whole = 'share' | 'private' | 'restore';
export type Then = { choose?: string | null, pick?: Iterable<string>, edit?: string, joins?: boolean, hold?: string };
const nobody: ReadonlySet<string> = new Set();
const only = (id: string | null) => id ? new Set([id]) : nobody;
/** Which is over which: frames, the lines of the map and the arrows, what was sent to the back, the map, the rest. */
const over = { frames: 1, behind: 3000, map: 6000, front: 7000, arrows: 12000 };
/** Where a node is held to: the edge its line comes to and its top, the middle of the central topic. */
const held = (node: Placed) => ({ x: node.depth === 0 ? node.x + node.w / 2 : node.side === 'right' ? node.x : node.x + node.w, y: node.y });

export function boardMap({ first, send, read, refused, whole, wait }: Send) {
 const listeners = new Set<() => void>(); const sizes = new Map<string, Size>(); const folds = new Map<string, boolean>();
 let done: { deed: Deed, stretch: number }[] = []; let undone: Deed[] = [];
 // One stretch of writing is one act to take back, the node it was made with among it.
 let stretch = 0; let fresh: string | null = null; let ended = false; let acting = false; let typesOver = false; let home = () => {}; let settled = false;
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
 // A thing whose corner is being pulled is shown as large as it is now, before it is so for anyone else.
 let pulled: Act | null = null; const state = () => pulled ? play(sync.view(), [pulled]) : sync.view();
 const lay = (now: State) => { const map = arrange(now, sizes, folded); return { kids: map.kids, nodes: placed(now, map.nodes, sizes) }; };
 const laid = lay(sync.view());
 let view: View = { ...loose0, state: sync.view(), ...laid, flow: [], shift: { x: 0, y: 0 }, picked: nobody, chosen: null, editing: null, target: null, dragging: nobody, saving: 'saved', undo: false, redo: false, ready: false };

 function set(next: Partial<View>) {
  const was = view.chosen; view = { ...view, ...next }; const { opened, chosen, state } = view;
  // The panel beside the map shows the node a person goes to, stays with it while something else is chosen, and closes when it is gone.
  if (opened && !state.things.has(opened)) view = { ...view, opened: null };
  else if (opened && !('opened' in next) && chosen && chosen !== was && inTree(state.things.get(chosen) as Thing)) view = { ...view, opened: chosen };
  if (!ended) listeners.forEach(listener => listener());
 }
 function flowOf(nodes: Map<string, Placed>, shift: View['shift']) {
  const was = new Map(view.flow.map(one => [one.id, one])); const edits = mayEdit();
  const order = new Map([...nodes.values()].filter(node => isLoose(node.thing)).sort((a, b) => a.thing.rank - b.thing.rank || (a.id < b.id ? -1 : 1)).map((node, index) => [node.id, index]));
  return [...nodes.values()].map(node => {
   const old = was.get(node.id); const x = node.x + shift.x; const y = node.y + shift.y; const at = order.get(node.id) ?? 0; const kind = node.thing.kind;
   const measured = isLoose(node.thing) ? { w: node.w, h: node.h } : sizes.get(node.id); const draggable = edits && node.depth !== 0 && !node.ends; const before = old?.data.node;
   const zIndex = kind === 'frame' ? over.frames + at : node.ends ? over.arrows : !isLoose(node.thing) ? over.map : (node.thing.rank < 0 ? over.behind : over.front) + at;
   // The same object for a node nothing changed on, so the canvas draws only what did.
   if (old && before && old.position.x === x && old.position.y === y && old.measured?.width === measured?.w && old.measured?.height === measured?.h && old.draggable === draggable && old.zIndex === zIndex && before.thing === node.thing
    && before.color === node.color && before.side === node.side && before.depth === node.depth && before.hides === node.hides && before.kids === node.kids) return old;
   return { id: node.id, type: node.thing.kind, position: { x, y }, data: { node }, draggable, zIndex, selectable: false, focusable: false, initialWidth: node.w, initialHeight: node.h,
    ...measured ? { measured: { width: measured.w, height: measured.h } } : {}, domAttributes: { 'aria-roledescription': undefined } } as FlowNode;
  });
 }
 // The map arranged again. The node a person is at stays where it is on their screen, and the others make room around it.
 // `hold` names another to hold to, for a node that was itself put somewhere.
 function draw(near: string | null = null, more: Partial<View> = {}, hold?: string) {
  const all = state(); const next = lay(all); const now = { ...view, ...more, ...'chosen' in more && !more.picked ? { picked: only(more.chosen ?? null) } : {} };
  const has = (id: string | null) => id && next.nodes.has(id) ? id : null;
  const picked = [...now.picked].every(id => next.nodes.has(id)) ? now.picked : new Set([...now.picked].filter(id => next.nodes.has(id)));
  const chosen = picked.size === 1 ? [...picked][0] : null; const editing = has(now.editing);
  const anchor = (hold ? [hold] : [editing, chosen, near]).find(id => id && view.nodes.has(id) && next.nodes.has(id));
  if (!hold || hold !== kept) kept = anchor ?? undefined;
  let { shift } = view;
  // With things placed round it the map stays where it is, for they stand beside it.
  if (anchor && ![...next.nodes.values()].some(node => isLoose(node.thing))) { const was = held(view.nodes.get(anchor) as Placed); const is = held(next.nodes.get(anchor) as Placed); if (was.x !== is.x || was.y !== is.y) shift = { x: shift.x + was.x - is.x, y: shift.y + was.y - is.y }; }
  set({ ...more, state: all, ...next, shift, flow: flowOf(next.nodes, shift), picked, chosen, editing, saving: sync.saving(), undo: done.length > 0, redo: undone.length > 0, ready: view.ready || settled && [...next.nodes.values()].every(node => !inTree(node.thing) || sizes.has(node.id)) });
 }

 /** What a person did, shown now and saved in a moment. `joins`: part of the writing under way, taken back with it.
  * `hold`: the node that stays where it is on the screen, when it is not the one chosen. */
 function act(asked: Act[], { choose, pick, edit: write, joins = false, hold }: Then = {}) {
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
  draw(near, { ...choose !== undefined ? { chosen: choose } : {}, ...pick ? { picked: new Set(pick) } : {}, ...write !== undefined ? { chosen: write, editing: write } : {} }, hold);
  return true;
 }
 const nodeIs = (id: string | null): id is string => Boolean(id && view.state.things.has(id));

 const map = {
  get: () => view,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  act,
  choose(id: string | null) { if (view.editing && view.editing !== id) map.finish(); if (view.chosen !== id || view.picked.size > 1) { kept = undefined; set({ picked: only(id), chosen: id }); } else if (view.opened && id && view.opened !== id && inTree(view.state.things.get(id) as Thing)) set({ opened: id }); },
  /** A node's details opened beside the map (#5207). One in a folded branch is not on the map: the node that hides it is chosen there. */
  open(id: string | null = view.chosen) {
   if (!nodeIs(id) || !inTree(view.state.things.get(id) as Thing)) return; map.finish();
   let seen: string | null = id; while (seen && !view.nodes.has(seen)) seen = view.state.things.get(seen)?.parent ?? null;
   kept = undefined; set({ picked: only(seen), chosen: seen, opened: id, opens: view.opens + 1 });
  },
  shut() { if (view.opened) set({ opened: null }); },
  /** Several things at once. */
  pick(ids: Iterable<string>) { map.finish(); const picked = new Set([...ids].filter(id => view.nodes.has(id))); kept = undefined; set({ picked, chosen: picked.size === 1 ? [...picked][0] : null }); },
  /** One more, or one less. */
  toggle(id: string) { map.pick(view.picked.has(id) ? [...view.picked].filter(one => one !== id) : [...view.picked, id]); },
  /** Opens a node to write in. `typed`: by a letter, which takes the place of the words that are there. */
  edit(id: string | null = view.chosen, typed = false) { if (!mayEdit() || !nodeIs(id) || view.editing === id) return; map.finish(); stretch += 1; fresh = null; typesOver = typed; set({ picked: only(id), chosen: id, editing: id }); },
  typesOver: () => typesOver,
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
  addChild(under = view.chosen ?? view.state.board.root) { map.finish(); if (!nodeIs(under)) return; if (!inTree(view.state.things.get(under) as Thing)) return; const id = newId(); stretch += 1; typesOver = false; if (act(acts.add(view.state, { id, parent: under }), { edit: id, joins: true })) fresh = id; },
  addBeside(next = view.chosen ?? view.state.board.root) { map.finish(); if (!nodeIs(next)) return; const id = newId(); stretch += 1; typesOver = false; if (act(acts.addBeside(view.state, next, id), { edit: id, joins: true })) fresh = id; },
  remove(id = view.chosen) {
   if (!id && view.picked.size) { map.finish(); act(removed(view.state, view.picked), { choose: null }); return; }
   if (!nodeIs(id)) return; map.finish();
   if (!inTree(view.state.things.get(id) as Thing)) { act(removed(view.state, [id]), { choose: null }); return; }
   const node = view.nodes.get(id); const list = node?.parent ? view.kids.get(node.parent) ?? [] : []; const at = list.findIndex(one => one.id === id);
   const next = [list[at + 1], list[at - 1]].find(one => one && view.nodes.get(one.id)?.side === node?.side)?.id ?? node?.parent ?? null;
   act(removed(view.state, [id]), { choose: next });
  },
  fold(id = view.chosen) {
   if (!nodeIs(id) || id === view.state.board.root || !inTree(view.state.things.get(id) as Thing) || !view.kids.get(id)?.length) return;
   const thing = view.state.things.get(id) as Thing; const shut = !folded(thing);
   map.finish();
   // What was chosen inside a branch being folded goes to the node that hides it.
   const inside = shut && view.chosen && branchOf(view.kids, id).includes(view.chosen) ? id : view.chosen;
   if (mayEdit()) act(acts.write(id, { folded: shut || null }), { choose: inside }); else { folds.set(id, shut); draw(id, { chosen: inside }); }
  },
  /** A pasted list added as a branch; false when the text is no list. One whose details a node cannot hold is not cut: nothing is pasted, and it is said. */
  paste(text: string, under = view.chosen) {
   if (!mayEdit() || !nodeIs(under) || !inTree(view.state.things.get(under) as Thing)) return false;
   const list = listed(text); if (!list.length) return false;
   const { acts: added, first: top } = acts.paste(view.state, under, list, newId); const writing = view.editing;
   for (const one of added) { const over = one.op === 'put' ? noteOver(String(one.data.note ?? '')) : 0; if (one.op === 'put' && over) { toast(say(over === 1 ? 'pasteLongOne' : 'pasteLong', String(one.data.title), over.toLocaleString('en'), longestNote.toLocaleString('en')), { icon: 'x' }); return true; } }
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
    // A thing placed anywhere is as large as it was made; only plain words are as tall as they are.
    const thing = view.state.things.get(change.id); if (thing && isLoose(thing) && thing.kind !== 'text') continue;
    const { width: w, height: h } = change.dimensions; const was = sizes.get(change.id);
    if (w && h && (was?.w !== w || was.h !== h)) { sizes.set(change.id, { w, h }); changed = true; }
   }
   // Until the letters are here nothing is shown, so the map is arranged once, by all of its sizes, when they are.
   if (changed && settled) draw(view.state.board.root, {}, view.editing ? undefined : kept);
  },
  dragStart(id: string) { map.finish(); const picked = view.picked.has(id) ? view.picked : only(id); set({ picked, chosen: picked.size === 1 ? id : null, dragging: carried(view.nodes, view.kids, [...picked].filter(one => one !== view.state.board.root)) }); },
  dragOver(target: string | null) { if (view.target !== target) set({ target }); },
  /** The end of a drag: hung under the node it was dropped on, else put down `by` from its place. */
  dragEnd(id: string, by: { x: number, y: number } | null) {
   const { target, nodes, state: now, picked } = view; view = { ...view, target: null, dragging: nobody }; const thing = now.things.get(id);
   if (!by || !thing) { draw(); return; }
   const hold = target ?? now.board.root;
   if (picked.size > 1 || !inTree(thing) && !target) { if (!act(shifted(now, nodes, picked, by), { pick: picked, hold })) draw(); return; }
   if (!act(target ? inTree(thing) ? acts.hang(now, id, target) : becomes(now, id, target) : acts.place(now, nodes, id, by), { choose: id, hold })) draw();
  },
  whole,
  /** What an Agent did in one turn taken back, as one act of this person's: how many things stay, changed by someone since. */
  undoTurn(deeds: Deed[]) { map.finish(); if (!deeds.length) return 0; const deed = deeds.reduce(joined); const stay = changedSince(view.state, deed); act(reverse(view.state, deed), { choose: null, hold: view.state.board.root }); return stay; },
  ...looseMap({ view: () => view, set, act, mayEdit, finish: () => map.finish(), newId, writing: (id, kind) => { stretch += 1; typesOver = false; if (kind === 'text') fresh = id; }, pull: thing => { pulled = thing; draw(); } }),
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
