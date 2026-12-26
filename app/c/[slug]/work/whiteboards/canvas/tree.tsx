import { takeAway } from './take-away';
import { useEffect, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { inward, outward, place, step } from '@/lib/whiteboards/acts.mjs';
import { firstLook, inTree } from '@/lib/whiteboards/kinds.mjs';
import type { Placed } from '@/lib/whiteboards/layout.mjs';
import { counted, say, type Say } from '../words';
import { nodeSaid } from './level-mark';
import { copyEvent, pasteEvent } from './clipboard';
import { commandOf, type Command } from './keys';
import { cameSaid, standingOf } from './standing';
import { stepTo } from './steps';
import type { BoardMap, View } from './store';
import { reading } from './store-loose';
import { useBoardMap, useMap } from './use-map';
import { workSaid } from './work-mark';

// The map as a nested list (#5050): what a screen reader reads, and where the keyboard is. The one element that takes the
// focus names the node chosen, so moving between nodes moves no focus, and Tab, which adds a child while one is chosen,
// goes on through the page once Escape has let it go. After the mind map come the things placed anywhere (#5052), frame by
// frame, and the arrows, each with its kind and its words.
export function Tree({ home }: { home: RefObject<HTMLDivElement | null> }) {
 const map = useBoardMap(); const nodes = useMap(view => view.nodes); const kids = useMap(view => view.kids); const root = useMap(view => view.state.board.root); const picked = useMap(view => view.picked); const chosen = useMap(view => view.chosen); const edits = useMap(view => view.state.board.edits);
 useEffect(() => { map.home(() => home.current?.focus({ preventScroll: true })); }, [map, home]);
 const keys = (event: KeyboardEvent<HTMLDivElement>) => {
  const command = commandOf(event.nativeEvent); if (!command) return;
  if (command === 'type') { if (!map.get().picked.size && edits) { if (press(map, event.code)) event.preventDefault(); return; } if (map.get().chosen && edits) flushSync(() => map.edit(undefined, true)); return; }
  if (run(map, command)) event.preventDefault();
 };
 const cut = (event: ClipboardEvent) => { if (copyEvent(map, event) && edits) takeAway(map); }; const board = useMap(view => view.nodes); const rest = reading(board); const tops = rest.filter(one => !one.within);
 return <div ref={home} className="wb-tree" role="tree" data-more-focus tabIndex={0} aria-multiselectable="true" aria-label={say('mapTree')} aria-describedby="wb-keys" aria-activedescendant={chosen ? `wb-item-${chosen}` : undefined} onKeyDown={keys} onCopy={event => { copyEvent(map, event); }} onCut={cut} onPaste={event => { pasteEvent(map, event); }}>
  <Item id={root} nodes={nodes} kids={kids} picked={picked} level={1} />
  {tops.map(one => <Thing key={one.id} id={one.id} rest={rest} nodes={nodes} picked={picked} level={1} />)}
  <p id="wb-keys" hidden>{say(edits ? 'keysHelp' : 'keysHelpRead')}</p>
 </div>;
}

/** A thing placed anywhere, or an arrow; in a frame, what lies in it. */
function Thing({ id, rest, nodes, picked, level }: { id: string, rest: ReturnType<typeof reading>, nodes: View['nodes'], picked: View['picked'], level: number }) {
 const node = nodes.get(id); if (!node) return null; const inside = node.thing.kind === 'frame' ? rest.filter(one => one.within === id) : [];
 return <div role="treeitem" id={`wb-item-${id}`} aria-level={level} aria-selected={picked.has(id)} aria-label={saidOf(node, nodes)}>
  {inside.length > 0 && <div role="group">{inside.map(one => <Thing key={one.id} id={one.id} rest={rest} nodes={nodes} picked={picked} level={level + 1} />)}</div>}
 </div>;
}
/** A thing in words: its kind and what is written on it. */
function saidOf({ thing, ends }: Placed, nodes: View['nodes']): string {
 const words = String(thing.data.title ?? '').replace(/\s+/g, ' ').trim(); const kind = say((thing.kind === 'shape' ? `shape_${thing.data.shape ?? 'rectangle'}` : `kind_${thing.kind}`) as Parameters<Say>[0]);
 const named = (id: string) => { const end = nodes.get(id); return end ? String(end.thing.data.title ?? '').slice(0, 80) || (inTree(end.thing) ? say(end.parent ? 'untitledNode' : 'centralTopic') : say((end.thing.kind === 'shape' ? `shape_${end.thing.data.shape ?? 'rectangle'}` : `kind_${end.thing.kind}`) as Parameters<Say>[0])) : ''; };
 const is = ends ? say('arrowFromTo', named(ends.from), named(ends.to)) : kind; return words ? `${is}: ${words}` : is;
}

function Item({ id, nodes, kids, picked, level, at = 1, of = 1 }: { id: string, nodes: View['nodes'], kids: View['kids'], picked: View['picked'], level: number, at?: number, of?: number }) {
 const node = nodes.get(id); const join = node?.thing.data.join as string | undefined; const work = useMap(view => join ? view.works.get(join) : undefined); const state = useMap(view => node && stateSaid(view, node)); if (!node) return null;
 const list = node.hides ? [] : kids.get(id) ?? [];
 return <div role="treeitem" id={`wb-item-${id}`} aria-level={level} aria-posinset={at} aria-setsize={of} aria-selected={picked.has(id)} aria-expanded={node.kids && node.parent ? !node.hides : undefined} aria-label={said(node, state, join && workSaid(join, work))}>
  {list.length > 0 && <div role="group">{list.map((kid, index) => <Item key={kid.id} id={kid.id} nodes={nodes} kids={kids} picked={picked} level={level + 1} at={index + 1} of={list.length} />)}</div>}
 </div>;
}
/** Where a node stands, and why it needs a look when work came back to it. */
function stateSaid(view: View, node: Placed) { const now = standingOf(view, node.thing); return now ? [say(`state_${now.state}`), ...now.back.length ? [cameSaid(now.back)] : []].join(': ') : undefined; }
/** A node in words: its level and its title, whether it is agreed to, the work it is joined to, its note, its link, and how many nodes it hides. */
const said = (node: Placed, state?: string, work?: string) => [nodeSaid(node.thing, !node.parent), state, work, node.thing.data.note && say('hasNote', node.thing.data.note.slice(0, 300)), node.thing.data.link && say('hasLink', node.thing.data.link), node.hides && counted('hidesOne', 'hidesMany', node.hides)].filter(Boolean).join('. ');

const across = { moveLeft: 'left', moveRight: 'right' } as const;
const nudges = { nudgeLeft: { x: -20, y: 0 }, nudgeRight: { x: 20, y: 0 }, nudgeUp: { x: 0, y: -20 }, nudgeDown: { x: 0, y: 20 }, sizeLeft: { x: -20, y: 0 }, sizeRight: { x: 20, y: 0 }, sizeUp: { x: 0, y: -20 }, sizeDown: { x: 0, y: 20 }, moveLeft: { x: -20, y: 0 }, moveRight: { x: 20, y: 0 }, moveUp: { x: 0, y: -20 }, moveDown: { x: 0, y: 20 } } as const;
/** With nothing chosen, the first letter of a tool takes it up, and puts its thing in the middle of what is in sight. */
const letters: Record<string, string> = { KeyN: 'note', KeyS: 'shape', KeyT: 'text', KeyF: 'frame' };
function press(map: BoardMap, code: string) { if (code === 'KeyA') { map.startJoin(); return true; } const kind = letters[code]; if (!kind) return false; flushSync(() => map.put(kind, undefined, firstLook(kind))); return true; }
/** Does what a key says; false leaves the key to the browser. */
function run(map: BoardMap, command: Exclude<Command, 'type'>): boolean {
 const view = map.get(); const { chosen, state } = view; const node = chosen ? view.nodes.get(chosen) : undefined;
 switch (command) {
  case 'undo': map.undo(); return true;
  case 'redo': map.redo(); return true;
  case 'next': case 'before': { const all = [...view.nodes.values()].filter(one => inTree(one.thing)).map(one => one.id).concat(reading(view.nodes).map(one => one.id)); const at = chosen ? all.indexOf(chosen) : -1; map.choose(all[command === 'next' ? Math.min(all.length - 1, at + 1) : Math.max(0, at - 1)]); return true; }
  case 'left': case 'right': case 'up': case 'down': { const to = stepTo(view, command); if (to) map.choose(to); return true; }
 }
 if (command === 'leave' && view.tool) { map.tool(null); return true; }
 if (command === 'leave' && view.opened) { map.shut(); return true; }
 if (view.tool?.is === 'join' && command === 'beside' && chosen) { map.joinTo(chosen); return true; }
 if (!view.state.board.edits && command === 'all') return false;
 if (command === 'all') { map.all(); return true; }
 if (view.picked.size && (!node || !inTree(node.thing))) return onThings(map, command);
 if (!node) return false;
 const hold = { hold: node.parent ?? undefined };
 switch (command) {
  case 'leave': map.choose(null); return true;
  case 'fold': map.fold(); return true;
  case 'open': map.open(); return true;
 }
 if (!state.board.edits) return false;
 switch (command) {
  case 'duplicate': map.duplicate(); return true;
  case 'sizeLeft': case 'sizeRight': case 'sizeUp': case 'sizeDown': return false;
  case 'child': map.addChild(); return true;
  case 'beside': map.addBeside(); return true;
  case 'edit': map.edit(); return true;
  case 'remove': takeAway(map); return true;
  case 'moveUp': map.act(step(state, node.id, -1), hold); return true;
  case 'moveDown': map.act(step(state, node.id, 1), hold); return true;
  // Out along the branch is under the node before it, back towards the central topic is out of its branch.
  case 'moveLeft': case 'moveRight': map.act(across[command] === node.side ? inward(state, node.id) : outward(state, node.id), hold); return true;
  default: map.act(place(state, view.nodes, node.id, nudges[command]), hold); return true;
 }
}
/** The same keys with a thing placed anywhere chosen, or several things. */
function onThings(map: BoardMap, command: Exclude<Command, 'type'>): boolean {
 const view = map.get(); if (command === 'leave') { map.choose(null); return true; }
 if (!view.state.board.edits) return false;
 switch (command) {
  case 'remove': takeAway(map); return true;
  case 'duplicate': map.duplicate(); return true;
  case 'edit': case 'beside': if (!view.chosen) return false; map.edit(); return true;
  case 'sizeLeft': case 'sizeRight': case 'sizeUp': case 'sizeDown': return map.resizeBy(nudges[command]);
  case 'moveLeft': case 'moveRight': case 'moveUp': case 'moveDown': case 'nudgeLeft': case 'nudgeRight': case 'nudgeUp': case 'nudgeDown': map.shift(nudges[command]); return true;
  default: return false;
 }
}
