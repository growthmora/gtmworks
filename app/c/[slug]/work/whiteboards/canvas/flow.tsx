import { useEffect, useLayoutEffect, useRef, type MouseEvent as Press, type RefObject, type TouchEvent as Touched } from 'react';
import { Background, BackgroundVariant, MiniMap, ReactFlow, useOnViewportChange, useReactFlow, type DimensionChange } from '@xyflow/react';
import { useSearchParams } from 'next/navigation';
import { inTree } from '@/lib/whiteboards/kinds.mjs';
import type { Placed } from '@/lib/whiteboards/layout.mjs';
import { sizesToldLate } from '@/lib/client-errors';
import { prefersReducedMotion } from '@/lib/motion';
import { pickImages } from './images';
import { drawings } from './kinds';
import { Lines } from './lines';
import { Marquee } from './marquee';
import { lasts, type Painter } from './painter';
import { allOf, centred, edges, least, leaveSight, middleOf, most, sightLeft, sizeOf } from './sight';
import type { FlowNode, View } from './store';
import { useDragToBox } from './use-drag-to-box';
import { useBoardMap, useMap } from './use-map';

// The canvas (#5050): React Flow pans, zooms and says where a node is being dragged. What a drag means is decided here: a
// node carries its whole branch, the node under the pointer is marked as where it would hang, and a branch never drops into itself.
// With a tool in the hand (#5052) a press puts a thing down or joins two.
const readable = 0.6;
/** How near the pointer has to be to a node to drop on it. */
const near = 8;
const mark = (node: FlowNode) => node.data.node.color ? `var(--wb-${node.data.node.color})` : 'var(--gw-text-2)';
const pointOf = (event: Press | MouseEvent | TouchEvent | Touched) => 'touches' in event ? event.touches[0] ?? event.changedTouches[0] : event;

/** The chosen node brought into sight when it is out of it, but for one chosen by a right-click, whose menu is open at it. */
function reveal(home: HTMLElement, map: ReturnType<typeof useBoardMap>, flow: ReturnType<typeof useReactFlow<FlowNode>>) {
 const view = map.get(); const node = view.chosen && view.nodes.get(view.chosen); if (!home.clientWidth || !view.ready || !node || view.menu) return;
 const { x, y, zoom } = flow.getViewport(); const edge = edges(view.state.board.edits); const left = (node.x + view.shift.x) * zoom + x; const top = (node.y + view.shift.y) * zoom + y; const right = left + node.w * zoom; const bottom = top + node.h * zoom;
 const by = { x: left < edge.left ? edge.left - left : right > home.clientWidth - edge.right ? Math.max(home.clientWidth - edge.right - right, edge.left - left) : 0, y: top < edge.top ? edge.top - top : bottom > home.clientHeight - edge.bottom ? home.clientHeight - edge.bottom - bottom : 0 };
 if (by.x || by.y) void flow.setViewport({ x: x + by.x, y: y + by.y, zoom }, { duration: prefersReducedMotion() ? 0 : lasts });
}

/** `own`: the board is a page with a tab, which comes back where it was left; beside a chat and on a phone it opens whole each time. `node`: the one a board beside a chat opens on (#5242), whose address is the chat's. */
export function Flow({ paint, box, overview, own, node: first }: { paint: Painter, box: RefObject<HTMLElement | null>, overview: boolean, own: boolean, node?: string }) {
 const map = useBoardMap(); const flow = useReactFlow<FlowNode>(); const nodes = useMap(view => view.flow); const ready = useMap(view => view.ready); const chosen = useMap(view => view.chosen); const laid = useMap(view => view.nodes);
 const tool = useMap(view => view.tool); const pointer = useRef<{ x: number, y: number } | null>(null);
 const start = useRef<{ x: number, y: number } | null>(null); const moving = useRef(false);
 useLayoutEffect(() => { paint.aim(map.get()); }, [paint, map, laid, ready]);
 useEffect(() => () => paint.end(), [paint]);
 // The sizes are told while the browser lays the page out: the map is arranged by them in the next frame, not inside it.
 const sizes = useRef(new Map<string, DimensionChange>()); const frame = useRef(0);
 const later = () => { frame.current ||= requestAnimationFrame(() => { frame.current = 0; const now = [...sizes.current.values()]; sizes.current.clear(); map.measured(now); }); };
 useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);
 // React Flow reads a node's size as the browser tells it, and what it draws from it is told a frame later: about one load in thirty said so.
 useLayoutEffect(() => sizesToldLate(), []);
 // The map is shown once its letters are here: words measured in another font would move it as it opens.
 useEffect(() => {
  let over = false; let next = requestAnimationFrame(() => { next = requestAnimationFrame(() => { void Promise.race([document.fonts.ready, new Promise(done => setTimeout(done, 800))]).then(() => { if (!over) next = requestAnimationFrame(() => map.settle()); }); }); });
  return () => { over = true; cancelAnimationFrame(next); };
 }, [map]);

 // Where a thing goes: under the pointer, or in the middle of what is in sight.
 useEffect(() => {
  map.sight(asked => {
   const home = box.current; const frame = home?.getBoundingClientRect(); if (!frame) return { x: 0, y: 0 }; const { shift } = map.get();
   const at = flow.screenToFlowPosition(typeof asked === 'object' ? asked : asked && pointer.current || { x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 }); return { x: at.x - shift.x, y: at.y - shift.y };
  });
 }, [map, flow, box]);
 const pressed = (event: Press) => { const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }); const { shift } = map.get(); return { x: at.x - shift.x, y: at.y - shift.y }; };
 const putDown = (event: Press) => { const held = map.get().tool; if (held?.is !== 'put') return false; const at = pressed(event);
  if (held.kind === 'image') { map.tool(null); pickImages(map, at); } else map.put(held.kind, at, held.data); return true; };

 // A board opened again in this window is where it was left, in this window alone (#5171, ./sight.ts). Else it opens with all of it in sight, or, when that would be too small to read, on its central topic with the branches beside it.
 useEffect(() => {
  const home = box.current; if (!ready || !home) return;
  const view = map.get(); const all = [...view.nodes.values()]; const whole = allOf(view, home); const edge = edges(view.state.board.edits);
  const left = own && sightLeft(view.state.board.id);
  if (left) void flow.setViewport(centred(left, view, home));
  else if (whole.zoom >= readable) void flow.setViewport(whole);
  else {
   const root = view.nodes.get(view.state.board.root) as Placed; const zoom = readable; const sides = new Set(all.filter(node => node.depth === 1).map(node => node.side)); const half = root.w / 2 * zoom; const width = home.clientWidth;
   const x = sides.size > 1 || !sides.size ? width / 2 : sides.has('right') ? edge.left + half : width - edge.right - half;
   void flow.setViewport({ x: x - view.shift.x * zoom, y: edge.top + (home.clientHeight - edge.top - edge.bottom) / 2 - view.shift.y * zoom, zoom });
  }
  // A new board opens with its central topic ready to write in.
  if (view.state.board.edits && view.state.things.size === 1 && !view.state.things.get(view.state.board.root)?.data.title) map.edit(view.state.board.root);
 }, [ready, map, flow, box, own]);

 // Where it is left: what is in the middle of it and how near, kept as the board closes and as the page goes. Measured as
 // the canvas last stood: by the time it goes, the page's head may be gone already and the canvas taller.
 useLayoutEffect(() => {
  const home = box.current; if (!own || !ready || !home) return;
  let size = sizeOf(home); const watch = new ResizeObserver(() => { if (home.clientWidth) size = sizeOf(home); }); watch.observe(home);
  const leave = () => leaveSight(map.get().state.board.id, middleOf(flow.getViewport(), map.get(), size));
  window.addEventListener('pagehide', leave); return () => { watch.disconnect(); window.removeEventListener('pagehide', leave); leave(); };
 }, [ready, map, flow, box, own]);

 useEffect(() => { if (box.current && !moving.current) reveal(box.current, map, flow); }, [map, flow, box, chosen, laid, ready]);

 // A node asked for by the address (#5173), as a sent message's chip opens it: chosen, in the middle. The address lets go of it, so the
 // same one asked for again is found again. One in a folded branch is where the node that hides it is.
 const named = useSearchParams()?.get('node'); const came = useRef(first);
 useEffect(() => {
  const home = box.current; const asked = came.current ?? named; if (!asked || !ready || !home) return; came.current = undefined;
  const view = map.get(); let id: string | null = asked; while (id && !view.nodes.has(id)) id = view.state.things.get(id)?.parent ?? null;
  if (asked === named) { const left = new URL(location.href); left.searchParams.delete('node'); history.replaceState(null, '', left); }
  const node = id && view.nodes.get(id); if (!node) return;
  map.choose(node.id); const zoom = Math.max(readable, flow.getZoom()); void flow.setViewport(centred({ x: node.x + node.w / 2, y: node.y + node.h / 2, zoom }, view, home)); map.focus();
 }, [named, ready, map, flow, box]);

 const toBox = useDragToBox({ map, paint, box, moving, start });

 // A board made wider or narrower keeps its zoom and what is in the middle of it (#5146); when a node was opened beside it (#5207), that node stays in sight.
 useEffect(() => {
  const home = box.current; if (!ready || !home) return;
  let was = home.clientWidth; let { opened } = map.get();
  const watch = new ResizeObserver(() => {
   const now = home.clientWidth; if (!now || now === was) return; const { x, y, zoom } = flow.getViewport(); void flow.setViewport({ x: x + (now - was) / 2, y, zoom }); was = now;
   const { opened: open } = map.get(); if (open && !opened) reveal(home, map, flow); opened = open;
  });
  watch.observe(home); return () => watch.disconnect();
 }, [ready, map, flow, box]);

 return <ReactFlow<FlowNode> className="wb-flow" nodes={nodes} nodeTypes={drawings} minZoom={least} maxZoom={most} data-ready={ready || undefined}
  // Ctrl and a press is a right-click on a Mac and one more chosen elsewhere: never a drag.
  onMouseDownCapture={event => { if (event.ctrlKey) event.stopPropagation(); }}
  onNodesChange={changes => { for (const change of changes.getByType('dimensions')) sizes.current.set(change.id, change); later(); }}
  onNodeClick={(event, node) => {
   if (putDown(event)) return; if (tool?.is === 'join') { map.joinTo(node.id); map.focus(); return; }
   if (event.ctrlKey || event.metaKey || event.shiftKey) map.toggle(node.id); else map.choose(node.id);
   if (map.get().editing !== node.id) map.focus();
  }} onNodeDoubleClick={(_, node) => map.edit(node.id)} onPaneClick={event => { if (putDown(event)) return; map.choose(null); map.focus(); }}
  onPointerMove={event => { pointer.current = { x: event.clientX, y: event.clientY }; }} onPointerLeave={() => { pointer.current = null; }} data-tool={tool?.is}
  autoPanOnNodeDrag={!toBox.over} onNodeDragStart={(_, node) => { moving.current = true; map.dragStart(node.id); toBox.begin(); start.current = map.get().flow.find(one => one.id === node.id)?.position ?? node.position; paint.hold(map.get().dragging); }}
  onNodeDrag={(event, node) => {
   if (!start.current) return; paint.drag({ x: node.position.x - start.current.x, y: node.position.y - start.current.y });
   const point = pointOf(event); const over = toBox.move(point);
   map.dragOver(point && !over ? under(map.get(), flow.screenToFlowPosition({ x: point.clientX, y: point.clientY }), node.id) : null);
  }}
  onNodeDragStop={(event, node) => {
   start.current = null; moving.current = false; const end = toBox.end(pointOf(event)); const by = paint.drop(node.id); if (end !== 'board') map.dragOver(null);
   map.dragEnd(node.id, end === 'board' ? by : null); if (end !== 'message') map.focus();
  }}
  nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} elementsSelectable={false} nodeDragThreshold={4} zoomOnDoubleClick={false} panOnScroll disableKeyboardA11y
  deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null} panActivationKeyCode={null} zoomActivationKeyCode={null} attributionPosition="bottom-left">
  <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} />
  <Lines />
  <Marquee />
  <Far box={box} />
  {overview && <MiniMap<FlowNode> className="wb-overview" pannable zoomable nodeColor={mark} nodeBorderRadius={8} ariaLabel={null} />}
 </ReactFlow>;
}

/** Too far out for a card's summary to be read (#5239), the board says so once, and ./canvas.css draws none of them: each keeps its
 * room, so no node moves, and no node is drawn again. Said once the map is at rest: painting every card anew in the middle of a zoom
 * is a frame a person sees. */
function Far({ box }: { box: RefObject<HTMLElement | null> }) {
 const { getZoom } = useReactFlow(); const tell = (zoom: number) => { box.current?.toggleAttribute('data-far', zoom < readable); };
 useOnViewportChange({ onEnd: ({ zoom }) => tell(zoom) }); useLayoutEffect(() => { tell(getZoom()); }); return null;
}

/** The node a dragged one would hang under: the one the pointer is on, never the branch being dragged nor what it hangs under now. */
function under({ nodes, shift, dragging, picked }: View, { x, y }: { x: number, y: number }, id: string): string | null {
 const now = nodes.get(id)?.parent; const dragged = nodes.get(id)?.thing;
 // Only a node of the map, and a sticky note, hangs under one.
 if (picked.size > 1 || !dragged || !inTree(dragged) && dragged.kind !== 'note') return null;
 for (const node of nodes.values()) {
  const left = node.x + shift.x - near; const top = node.y + shift.y - near;
  if (inTree(node.thing) && !dragging.has(node.id) && x >= left && x <= left + node.w + near * 2 && y >= top && y <= top + node.h + near * 2) return node.id === now ? null : node.id;
 }
 return null;
}
