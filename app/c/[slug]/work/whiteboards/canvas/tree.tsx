import { useEffect, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { inward, outward, place, step } from '@/lib/whiteboards/acts.mjs';
import type { Placed } from '@/lib/whiteboards/layout.mjs';
import { counted, say } from '../words';
import { commandOf, type Command } from './keys';
import { stepTo } from './steps';
import type { BoardMap, View } from './store';
import { useBoardMap, useMap } from './use-map';

// The map as a nested list (#5050): what a screen reader reads, and where the keyboard is. The one element that takes the
// focus names the node chosen, so moving between nodes moves no focus, and Tab, which adds a child while one is chosen,
// goes on through the page once Escape has let it go.
export function Tree({ home }: { home: RefObject<HTMLDivElement | null> }) {
 const map = useBoardMap(); const nodes = useMap(view => view.nodes); const kids = useMap(view => view.kids); const root = useMap(view => view.state.board.root); const chosen = useMap(view => view.chosen); const edits = useMap(view => view.state.board.edits);
 useEffect(() => { map.home(() => home.current?.focus({ preventScroll: true })); }, [map, home]);
 const keys = (event: KeyboardEvent<HTMLDivElement>) => {
  const command = commandOf(event.nativeEvent); if (!command) return;
  if (command === 'type') { if (map.get().chosen && edits) flushSync(() => map.edit(undefined, true)); return; }
  if (run(map, command)) event.preventDefault();
 };
 const paste = (event: ClipboardEvent) => { if (map.paste(event.clipboardData.getData('text/plain'))) event.preventDefault(); };
 return <div ref={home} className="wb-tree" role="tree" tabIndex={0} aria-label={say('mapTree')} aria-describedby="wb-keys" aria-activedescendant={chosen ? `wb-item-${chosen}` : undefined} onKeyDown={keys} onPaste={paste}>
  <Item id={root} nodes={nodes} kids={kids} chosen={chosen} level={1} />
  <p id="wb-keys" hidden>{say(edits ? 'keysHelp' : 'keysHelpRead')}</p>
 </div>;
}

function Item({ id, nodes, kids, chosen, level, at = 1, of = 1 }: { id: string, nodes: View['nodes'], kids: View['kids'], chosen: string | null, level: number, at?: number, of?: number }) {
 const node = nodes.get(id); if (!node) return null;
 const list = node.hides ? [] : kids.get(id) ?? [];
 return <div role="treeitem" id={`wb-item-${id}`} aria-level={level} aria-posinset={at} aria-setsize={of} aria-selected={chosen === id} aria-expanded={node.kids && node.parent ? !node.hides : undefined} aria-label={said(node)}>
  {list.length > 0 && <div role="group">{list.map((kid, index) => <Item key={kid.id} id={kid.id} nodes={nodes} kids={kids} chosen={chosen} level={level + 1} at={index + 1} of={list.length} />)}</div>}
 </div>;
}
/** A node in words: its title, its note, its link, and how many nodes it hides. */
const said = (node: Placed) => [node.thing.data.title || say(node.parent ? 'untitledNode' : 'centralTopic'), node.thing.data.note && say('hasNote', node.thing.data.note.slice(0, 300)), node.thing.data.link && say('hasLink', node.thing.data.link), node.hides && counted('hidesOne', 'hidesMany', node.hides)].filter(Boolean).join('. ');

const across = { moveLeft: 'left', moveRight: 'right' } as const;
const nudges = { nudgeLeft: { x: -20, y: 0 }, nudgeRight: { x: 20, y: 0 }, nudgeUp: { x: 0, y: -20 }, nudgeDown: { x: 0, y: 20 } } as const;
/** Does what a key says; false leaves the key to the browser. */
export function run(map: BoardMap, command: Exclude<Command, 'type'>): boolean {
 const view = map.get(); const { chosen, state } = view; const node = chosen ? view.nodes.get(chosen) : undefined;
 switch (command) {
  case 'undo': map.undo(); return true;
  case 'redo': map.redo(); return true;
  case 'left': case 'right': case 'up': case 'down': { const to = stepTo(view, command); if (to) map.choose(to); return true; }
 }
 if (!node) return false;
 const hold = { hold: node.parent ?? undefined };
 switch (command) {
  case 'leave': map.choose(null); return true;
  case 'fold': map.fold(); return true;
 }
 if (!state.board.edits) return false;
 switch (command) {
  case 'child': map.addChild(); return true;
  case 'beside': map.addBeside(); return true;
  case 'edit': map.edit(); return true;
  case 'remove': map.remove(); return true;
  case 'moveUp': map.act(step(state, node.id, -1), hold); return true;
  case 'moveDown': map.act(step(state, node.id, 1), hold); return true;
  // Out along the branch is under the node before it, back towards the central topic is out of its branch.
  case 'moveLeft': case 'moveRight': map.act(across[command] === node.side ? inward(state, node.id) : outward(state, node.id), hold); return true;
  default: map.act(place(state, view.nodes, node.id, nudges[command]), hold); return true;
 }
}
