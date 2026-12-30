import { write } from '@/lib/whiteboards/acts.mjs';
import type { Act } from '@/lib/whiteboards/doc.mjs';
import { inTree, isLoose } from '@/lib/whiteboards/kinds.mjs';
import type { Join } from '@/lib/whiteboards/joins.mjs';
import type { Placed } from '@/lib/whiteboards/layout.mjs';
import type { Level } from '@/lib/whiteboards/levels.mjs';
import type { Work as Read } from '@/lib/whiteboards/works.mjs';
import { aligned, copied, insideOf, join, notes, put, putCopy, raised, shifted, spaced, type Clip, type Edge } from '@/lib/whiteboards/loose.mjs';
import type { Then, View } from './store';

// What a person does with things placed anywhere on an open board (#5052): puts one down, joins two, pulls a corner, and works
// with several at once. Part of the board's one store (./store.ts), which gives it `act`.
export type Point = { x: number, y: number };
/** What the next press on the board does: puts a thing down, joins two with an arrow, or draws a box round several. */
export type Tool = { is: 'put', kind: string, data?: Record<string, unknown> } | { is: 'join', from: string | null } | { is: 'select' } | null;
/** How a joined piece of work is going (#5053), as the asking person may read it. */
export type Work = Exclude<Read, { state: 'found' }> | Omit<Extract<Read, { state: 'found' }>, 'came'> & { href: string, /** What came of a finished Task, as far as a page draws it (#5243). */ came?: { words: string, more?: boolean, print?: string } };
export type Loose = {
 /** The node whose details are open beside the map (#5207, ./node-panel.tsx), and how often a person opened one: each time the keyboard goes there. */
 opened: string | null; opens: number;
 tool: Tool; pulling: string | null;
 /** The node whose details or link a person is writing: an Agent leaves it alone. */
 noting: string | null;
 /** Pasted lines waiting for a word on what becomes of them. */
 offer: { lines: string[], at: Point } | null;
 /** The Agents changing the board now. */
 working: readonly string[];
 /** The work nodes are joined to, by the join a node keeps; none until it was read. */
 works: ReadonlyMap<string, Work>;
 /** Which of the two the person may make. */
 may: { task: boolean, card: boolean };
 /** The window that makes a Task or a Plan card of a node. */
 making: { kind: Join['kind'], node: string } | null;
 /** What was chosen when the window that turns a branch into Tasks was opened (./tasks-window.tsx). */
 branch: readonly string[] | null;
 /** The board is being walked through (#5244, ./walk.tsx). */
 walking: boolean;
 /** The right-click menu that is open (./menu.tsx): of what is chosen, or of the empty board. */
 menu: 'things' | 'board' | null;
 /** The day it is where the reader is, which says whether a node's day to look again has come (#5241). */
 today: string;
};
export const loose0: Loose = { opened: null, opens: 0, tool: null, pulling: null, noting: null, offer: null, working: [], works: new Map(), may: { task: false, card: false }, making: null, branch: null, walking: false, menu: null, today: '' };

type On = {
 view: () => View; set: (next: Partial<View>) => void; act: (acts: Act[], then?: Then) => boolean; mayEdit: () => boolean; finish: () => void; newId: () => string;
 /** Writing in a thing just made begins: one act with its making. */
 writing: (id: string, kind: string) => void;
 pull: (act: Act | null) => void;
};

export function looseMap({ view, set, act, mayEdit, finish, newId, writing, pull }: On) {
 let where = (_: boolean | Point): Point => ({ x: 0, y: 0 });
 let asked = () => {}; let whole = () => {}; const chosen = () => [...view().picked];
 const loose = {
  /** The canvas says where the middle of what is in sight is, and where the pointer is. */
  sight(says: (at: boolean | Point) => Point) { where = says; },
  /** Where a point of the screen is on the board. */
  at: (screen: Point) => where(screen),
  /** Where a paste goes: under the pointer when it is on the board. */
  here: () => where(true), middle: () => where(false),
  /** All of the board in sight: the canvas says how. */
  fits(how: () => void) { whole = how; }, fit: () => whole(),
  /** The right-click menu opens, which puts the tool in the hand away, or closes. */
  menu(menu: Loose['menu']) { if (view().menu !== menu || menu && view().tool) set({ menu, ...menu ? { tool: null } : {} }); },
  walk(walking: boolean) { finish(); set({ walking, tool: null }); },
  day(today: string) { if (view().today !== today) set({ today }); },
  tool(tool: Tool) { finish(); set({ tool: mayEdit() ? tool : null }); },
  /** A thing put down with its middle at a point, or in the middle of what is in sight, ready to write in. */
  put(kind: string, at: Point = where(false), data: Record<string, unknown> = {}) {
   finish(); const id = newId(); const writes = kind !== 'image'; writing(id, kind); set({ tool: null });
   act(put(view().state, { id, kind, at, data }), writes ? { edit: id, joins: true } : { choose: id }); return id;
  },
  /** An arrow's next end: the first is remembered, the second makes it. */
  joinTo(id: string) {
   const { tool, state } = view(); if (tool?.is !== 'join') return; const thing = state.things.get(id); if (!thing || thing.kind === 'arrow') return;
   if (!tool.from) { set({ tool: { is: 'join', from: id }, picked: new Set([id]), chosen: id }); return; }
   if (tool.from === id) return;
   const made = newId(); set({ tool: null }); act(join(state, { id: made, from: tool.from, to: id }), { choose: made });
  },
  /** The arrow's button: between the two things chosen, or from the one chosen to the next one pressed. */
  startJoin() {
   const { tool, chosen: one, state } = view(); if (tool?.is === 'join') { set({ tool: null }); return; }
   const ends = chosen().filter(id => state.things.get(id)?.kind !== 'arrow');
   if (ends.length === 2) { const made = newId(); act(join(state, { id: made, from: ends[0], to: ends[1] }), { choose: made }); return; }
   finish(); set({ tool: { is: 'join', from: one && ends.length ? one : null } });
  },
  /** A corner pulled: shown as it goes, kept when it ends. */
  resize(id: string, box: { x: number, y: number, w: number, h: number }, done: boolean) {
   const thing = view().state.things.get(id); if (!thing || !isLoose(thing) || !mayEdit()) return;
   const to: Act = { op: 'patch', id, set: { x: Math.round(box.x), y: Math.round(box.y), data: { w: Math.round(box.w), h: Math.round(box.h) } } };
   if (!done) { set({ pulling: id }); pull(to); return; }
   pull(null); act([to], { choose: id }); set({ pulling: null });
  },
  resizeBy(by: Point) {
   const { chosen: id, nodes } = view(); const node = id && nodes.get(id); if (!node || !isLoose(node.thing)) return false;
   loose.resize(node.id, { x: node.x, y: node.y, w: Math.max(40, node.w + by.x), h: Math.max(32, node.h + by.y) }, true); return true;
  },
  /** Everything chosen moved a little, by the keyboard. */
  shift(by: Point) { const { state, nodes, picked } = view(); return act(shifted(state, nodes, picked, by), { pick: picked, hold: state.board.root }); },
  align(edge: Edge) { const { state, nodes, picked } = view(); act(aligned(state, nodes, chosen(), edge), { pick: picked }); },
  space(way: 'x' | 'y') { const { state, nodes, picked } = view(); act(spaced(state, nodes, chosen(), way), { pick: picked }); },
  raise(way: 'front' | 'back') { const { state, picked } = view(); act(raised(state, chosen(), way), { pick: picked }); },
  /** One colour, or the one it had, for everything chosen. */
  color(color: string | null) { const { state, picked } = view(); act(chosen().filter(id => (state.things.get(id)?.data.color ?? null) !== color).flatMap(id => write(id, { color })), { pick: picked }); },
  /** One level, or none, for every node of these (#5239); what is chosen stays chosen. */
  level(level: Level | null, of: Iterable<string> = chosen()) { const { state, picked } = view(); act([...of].filter(id => { const thing = state.things.get(id); return thing && inTree(thing) && (thing.data.level ?? null) !== level; }).flatMap(id => write(id, { level })), { pick: picked }); },
  all() { const { nodes, state } = view(); finish(); set({ picked: new Set([...nodes.keys()].filter(id => id !== state.board.root)), chosen: null }); },
  copy: (): Clip | null => { const { state, nodes, picked } = view(); return copied(state, nodes, picked); },
  /** A copy put on this board: beside the thing it is a copy of, or round a point. `pins`: its nodes stand at the point too,
   * whatever they hang under. */
  putCopy(clip: Clip, at?: Point, pins = false) {
   if (!mayEdit()) return; finish(); const { state, chosen: one } = view(); const under = one && inTree(state.things.get(one) ?? { kind: '' }) && !clip.things.some(thing => thing.id === one) ? one : null;
   const top = clip.things.find(thing => thing.kind === 'topic' && !thing.parent); const beside = top && state.things.get(top.id)?.parent;
   const on = under ?? beside ?? state.board.root;
   const { acts, made } = putCopy(state, clip, { at, under: on, newId, pins: pins ? view().nodes.get(on) ?? view().nodes.get(state.board.root) : undefined }); act(acts, { pick: made.filter((_, index) => clip.things[index].kind !== 'arrow' && !clip.things.some(thing => thing.id === clip.things[index].parent)) });
  },
  duplicate() { const clip = loose.copy(); if (clip) loose.putCopy(clip); },
  offerLines(lines: string[], at = where(true)) { if (mayEdit()) set({ offer: { lines, at } }); },
  /** What becomes of the pasted lines: a note each, one note, or nothing. */
  takeOffer(how: 'each' | 'one' | null) {
   const { offer, state } = view(); set({ offer: null }); if (!offer || !how) return;
   const acts = notes(state, how === 'each' ? offer.lines : [offer.lines.join('\n')], offer.at, newId); act(acts, { pick: acts.flatMap(one => one.op === 'put' ? [one.id] : []) });
  },
  noting(id: string | null) { if (view().noting !== id) set({ noting: id }); },
  working(agents: readonly string[]) { if (agents.join() !== view().working.join()) set({ working: agents }); },
  /** What was read of the joined work, and how it is asked for again. */
  works(works: ReadonlyMap<string, Work>, may?: Loose['may']) { set({ works, ...may ? { may } : {} }); },
  asks(how: () => void) { asked = how; }, askWorks: () => asked(),
  make(making: Loose['making']) { finish(); set({ making }); },
  branch(branch: Loose['branch']) { finish(); set({ branch }); },
  /** The work a node became, or none again. Which it was is kept, so a Task made of it later is another one (lib/whiteboards/tasks.mjs). */
  joinWork(id: string, work: string | null) { act(write(id, { join: work, ...work ? {} : { past: view().state.things.get(id)?.data.join ?? null } })); },
 };
 return loose;
}

/** Everything on the board in the order it is read (#5052): the mind map, then frame by frame with what is in it, what is in no
 * frame, and the arrows. `within`: the frame a thing is read in. */
export function reading(nodes: ReadonlyMap<string, Placed>): { id: string, within: string | null }[] {
 const all = [...nodes.values()].filter(node => isLoose(node.thing)).sort((a, b) => a.y - b.y || a.x - b.x); const map = nodes as Map<string, Placed>;
 const frames = all.filter(node => node.thing.kind === 'frame').sort((a, b) => a.w * a.h - b.w * b.h); const within = new Map<string, string>();
 // A thing in a frame in a frame is read in the smaller one.
 for (const frame of frames) for (const id of insideOf(map, frame.id)) if (!within.has(id)) within.set(id, frame.id);
 const list: { id: string, within: string | null }[] = [];
 const add = (frame: string | null) => { for (const node of all) if ((within.get(node.id) ?? null) === frame) { list.push({ id: node.id, within: frame }); if (node.thing.kind === 'frame') add(node.id); } };
 const tops = all.filter(node => !within.has(node.id)); for (const node of [...tops.filter(one => one.thing.kind === 'frame'), ...tops.filter(one => one.thing.kind !== 'frame')]) { list.push({ id: node.id, within: null }); if (node.thing.kind === 'frame') add(node.id); }
 return [...list, ...[...nodes.values()].filter(node => node.ends).map(node => ({ id: node.id, within: null }))];
}
