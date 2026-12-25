import { useEffect, useLayoutEffect, useRef, type MouseEvent as Press, type RefObject, type TouchEvent as Touched } from 'react';
import { Background, BackgroundVariant, MiniMap, ReactFlow, useReactFlow, type DimensionChange } from '@xyflow/react';
import type { Placed } from '@/lib/whiteboards/layout.mjs';
import { prefersReducedMotion } from '@/lib/motion';
import { drawings } from './kinds';
import { Lines } from './lines';
import { lasts, type Painter } from './painter';
import type { FlowNode, View } from './store';
import { useBoardMap, useMap } from './use-map';

// The canvas (#5050): React Flow pans, zooms and says where a node is being dragged. What a drag means is decided here: a
// node carries its whole branch, the node under the pointer is marked as where it would hang, and a branch never drops into itself.
const least = 0.1; const most = 2; const readable = 0.6;
/** How near the pointer has to be to a node to drop on it, and what the bars over the map take of its edges. */
const near = 8; const edge = { x: 24, top: 64, bottom: 80 };
const mark = (node: FlowNode) => node.data.node.color ? `var(--wb-${node.data.node.color})` : 'var(--gw-text-2)';
const pointOf = (event: Press | MouseEvent | TouchEvent | Touched) => 'touches' in event ? event.touches[0] ?? event.changedTouches[0] : event;

export function Flow({ paint, box, overview }: { paint: Painter, box: RefObject<HTMLElement | null>, overview: boolean }) {
 const map = useBoardMap(); const flow = useReactFlow<FlowNode>(); const nodes = useMap(view => view.flow); const ready = useMap(view => view.ready); const chosen = useMap(view => view.chosen); const laid = useMap(view => view.nodes);
 const start = useRef<{ x: number, y: number } | null>(null); const moving = useRef(false);
 useLayoutEffect(() => { paint.aim(map.get()); }, [paint, map, laid, ready]);
 useEffect(() => () => paint.end(), [paint]);
 // The sizes are told while the browser lays the page out: the map is arranged by them in the next frame, not inside it.
 const sizes = useRef(new Map<string, DimensionChange>()); const frame = useRef(0);
 const later = () => { frame.current ||= requestAnimationFrame(() => { frame.current = 0; const now = [...sizes.current.values()]; sizes.current.clear(); map.measured(now); }); };
 useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);
 // The map is shown once its letters are here: words measured in another font would move it as it opens.
 useEffect(() => {
  let over = false; let next = requestAnimationFrame(() => { next = requestAnimationFrame(() => { void Promise.race([document.fonts.ready, new Promise(done => setTimeout(done, 800))]).then(() => { if (!over) next = requestAnimationFrame(() => map.settle()); }); }); });
  return () => { over = true; cancelAnimationFrame(next); };
 }, [map]);

 // A board opens with all of it in sight, or, when that would be too small to read, on its central topic with the branches beside it.
 useEffect(() => {
  const home = box.current; if (!ready || !home) return;
  const view = map.get(); const all = [...view.nodes.values()]; const width = home.clientWidth; const height = home.clientHeight;
  const from = { x: Math.min(...all.map(node => node.x)), y: Math.min(...all.map(node => node.y)) }; const to = { x: Math.max(...all.map(node => node.x + node.w)), y: Math.max(...all.map(node => node.y + node.h)) };
  const wide = width - edge.x * 2; const high = height - edge.top - edge.bottom; const whole = Math.min(1, wide / (to.x - from.x), high / (to.y - from.y));
  if (whole >= readable) { void flow.setViewport({ x: edge.x + wide / 2 - (from.x + to.x) / 2 * whole - view.shift.x * whole, y: edge.top + high / 2 - (from.y + to.y) / 2 * whole - view.shift.y * whole, zoom: whole }); }
  else {
   const root = view.nodes.get(view.state.board.root) as Placed; const zoom = readable; const sides = new Set(all.filter(node => node.depth === 1).map(node => node.side)); const half = root.w / 2 * zoom;
   const x = sides.size > 1 || !sides.size ? width / 2 : sides.has('right') ? edge.x + half : width - edge.x - half;
   void flow.setViewport({ x: x - view.shift.x * zoom, y: edge.top + high / 2 - view.shift.y * zoom, zoom });
  }
  // A new board opens with its central topic ready to write in.
  if (view.state.board.edits && view.state.things.size === 1 && !view.state.things.get(view.state.board.root)?.data.title) map.edit(view.state.board.root);
 }, [ready, map, flow, box]);

 // The node a person goes to is brought into sight when it is out of it.
 useEffect(() => {
  const home = box.current; const view = map.get(); const node = chosen && view.nodes.get(chosen); if (!home || !ready || !node || moving.current) return;
  const { x, y, zoom } = flow.getViewport(); const left = (node.x + view.shift.x) * zoom + x; const top = (node.y + view.shift.y) * zoom + y; const right = left + node.w * zoom; const bottom = top + node.h * zoom;
  const by = { x: left < edge.x ? edge.x - left : right > home.clientWidth - edge.x ? Math.max(home.clientWidth - edge.x - right, edge.x - left) : 0, y: top < edge.top ? edge.top - top : bottom > home.clientHeight - edge.bottom ? home.clientHeight - edge.bottom - bottom : 0 };
  if (by.x || by.y) void flow.setViewport({ x: x + by.x, y: y + by.y, zoom }, { duration: prefersReducedMotion() ? 0 : lasts });
 }, [chosen, laid, ready, map, flow, box]);

 return <ReactFlow<FlowNode> className="wb-flow" nodes={nodes} nodeTypes={drawings} minZoom={least} maxZoom={most} data-ready={ready || undefined}
  onNodesChange={changes => { for (const change of changes.getByType('dimensions')) sizes.current.set(change.id, change); later(); }}
  onNodeClick={(_, node) => { map.choose(node.id); if (map.get().editing !== node.id) map.focus(); }} onNodeDoubleClick={(_, node) => map.edit(node.id)} onPaneClick={() => { map.choose(null); map.focus(); }}
  onNodeDragStart={(_, node) => { moving.current = true; map.dragStart(node.id); start.current = map.get().flow.find(one => one.id === node.id)?.position ?? node.position; paint.hold(map.get().dragging); }}
  onNodeDrag={(event, node) => {
   if (!start.current) return; paint.drag({ x: node.position.x - start.current.x, y: node.position.y - start.current.y });
   const point = pointOf(event); map.dragOver(point ? under(map.get(), flow.screenToFlowPosition({ x: point.clientX, y: point.clientY }), node.id) : null);
  }}
  onNodeDragStop={(_, node) => { start.current = null; moving.current = false; map.dragEnd(node.id, paint.drop(node.id)); map.focus(); }}
  nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} elementsSelectable={false} nodeDragThreshold={4} zoomOnDoubleClick={false} panOnScroll disableKeyboardA11y
  deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null} panActivationKeyCode={null} zoomActivationKeyCode={null} attributionPosition="bottom-left">
  <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} />
  <Lines />
  {overview && <MiniMap<FlowNode> className="wb-overview" pannable zoomable nodeColor={mark} nodeBorderRadius={8} ariaLabel={null} />}
 </ReactFlow>;
}

/** The node a dragged one would hang under: the one the pointer is on, never the branch being dragged nor what it hangs under now. */
function under({ nodes, shift, dragging }: View, { x, y }: { x: number, y: number }, id: string): string | null {
 const now = nodes.get(id)?.parent;
 for (const node of nodes.values()) {
  const left = node.x + shift.x - near; const top = node.y + shift.y - near;
  if (!dragging.has(node.id) && x >= left && x <= left + node.w + near * 2 && y >= top && y <= top + node.h + near * 2) return node.id === now ? null : node.id;
 }
 return null;
}
