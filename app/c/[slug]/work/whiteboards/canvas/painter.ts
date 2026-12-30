import { lineOf, type Placed } from '@/lib/whiteboards/layout.mjs';
import { arrowOf } from '@/lib/whiteboards/loose.mjs';
import { prefersReducedMotion } from '@/lib/motion';
import type { View } from './store';

// What moves on the map (#5050). The canvas is told where each node ends; this paints where it is on the way there, the lines
// with it, by writing the two styles itself: a drag of a branch and an arrangement of five hundred nodes draw no React at all.
// A node is held by the edge its line comes to and its middle, so one that grows as it is written in never sways.
type Spot = { x: number, y: number };
/** How long anything on the map takes to move: `gw-dur` (design/whiteboard.md), which a canvas's own movement cannot read. */
export const lasts = 180;
const out = (t: number) => 1 - (1 - t) ** 3;
const spotOf = (node: Placed, shift: Spot): Spot => ({ x: (node.side === 'right' ? node.x : node.x + node.w) + shift.x, y: node.y + node.h / 2 + shift.y });

export function painter(home: () => HTMLElement | null) {
 let nodes = new Map<string, Placed>(); const at = new Map<string, Spot>(); let from = new Map<string, Spot>(); let to = new Map<string, Spot>(); const grows = new Set<string>();
 let held: { ids: ReadonlySet<string>, from: Map<string, Spot>, elements: Map<string, HTMLElement>, paths: Map<string, SVGPathElement>, arrows: Map<string, SVGGElement> } | null = null;
 let began = 0; let frame = 0; let ran = false;
 const boxes = () => { const found = new Map<string, HTMLElement>(); home()?.querySelectorAll<HTMLElement>('.react-flow__node').forEach(node => { if (node.dataset.id) found.set(node.dataset.id, node); }); return found; };
 const lines = () => { const found = new Map<string, SVGPathElement>(); home()?.querySelectorAll<SVGPathElement>('path[data-line]').forEach(line => { if (line.dataset.line) found.set(line.dataset.line, line); }); return found; };
 const joins = () => { const found = new Map<string, SVGGElement>(); home()?.querySelectorAll<SVGGElement>('g[data-arrow]').forEach(one => { if (one.dataset.arrow) found.set(one.dataset.arrow, one); }); return found; };
 const left = (node: Placed, spot: Spot) => node.side === 'right' ? spot.x : spot.x - node.w;
 const box = (node: Placed, spot: Spot) => ({ x: left(node, spot), y: spot.y - node.h / 2, w: node.w, h: node.h });
 function paintNode(id: string, element: HTMLElement | undefined, t = 1) {
  const node = nodes.get(id); const spot = at.get(id); if (!node || !spot || !element) return;
  element.style.transform = `translate(${left(node, spot)}px,${spot.y - node.h / 2}px)`; element.style.opacity = grows.has(id) && t < 1 ? String(t) : '';
 }
 function paintLine(id: string, line: SVGPathElement | undefined, t = 1) {
  const node = nodes.get(id); const spot = at.get(id); const parent = node?.parent ? nodes.get(node.parent) : undefined; const above = parent && at.get(parent.id); if (!node || !spot || !parent || !above || !line) return;
  line.setAttribute('d', lineOf(box(parent, above), box(node, spot), node.side, parent.depth === 0)); line.style.opacity = grows.has(id) && t < 1 ? String(t) : '';
 }
 /** An arrow is painted from where its two ends are painted, its label in its middle. */
 function paintArrow(id: string, group: SVGGElement | undefined, element: HTMLElement | undefined) {
  const node = nodes.get(id); const from = node?.ends && nodes.get(node.ends.from); const to = node?.ends && nodes.get(node.ends.to); const a = from && at.get(from.id); const b = to && at.get(to.id); if (!node || !from || !to || !a || !b) return;
  const { d, mid } = arrowOf({ ...box(from, a), thing: from.thing }, { ...box(to, b), thing: to.thing }); at.set(id, { x: mid.x - node.w / 2, y: mid.y });
  group?.querySelectorAll('path').forEach(path => path.setAttribute('d', d)); paintNode(id, element);
 }
 const arrowsAt = (moved: ReadonlySet<string>) => [...nodes.values()].filter(node => node.ends && (moved.has(node.ends.from) || moved.has(node.ends.to))).map(node => node.id);
 const followed = (moved: ReadonlySet<string>) => [...nodes.values()].filter(node => moved.has(node.id) || node.parent && moved.has(node.parent)).map(node => node.id);
 function tick(now: number) {
  frame = 0; const t = Math.min(1, (now - began) / lasts); const eased = out(t); const moved = new Set<string>();
  for (const [id, end] of to) {
   const start = from.get(id) ?? end; if (held?.ids.has(id) || start.x === end.x && start.y === end.y && !grows.has(id)) continue;
   at.set(id, { x: start.x + (end.x - start.x) * eased, y: start.y + (end.y - start.y) * eased }); moved.add(id);
  }
  const elements = boxes(); const paths = lines(); const arrows = joins();
  for (const id of moved) paintNode(id, elements.get(id), eased);
  for (const id of followed(moved)) paintLine(id, paths.get(id), eased);
  for (const id of arrowsAt(moved)) paintArrow(id, arrows.get(id), elements.get(id));
  if (t < 1) frame = requestAnimationFrame(tick); else { from = new Map(to); grows.clear(); for (const [id, node] of nodes) if (node.ends) paintArrow(id, arrows.get(id), elements.get(id)); }
 }
 return {
  /** Where every node goes now: each on its way from where it is painted, the one a person is at there at once. */
  aim(view: View) {
   if (view.nodes === nodes && ran === view.ready) return;
   nodes = view.nodes; const still = !view.ready || !ran || prefersReducedMotion(); ran = view.ready; to = new Map();
   for (const [id, node] of nodes) {
    if (node.ends) { if (!at.has(id)) at.set(id, spotOf(node, view.shift)); continue; }
    const end = spotOf(node, view.shift); to.set(id, end);
    if (still || (id === view.editing || id === view.pulling) && at.has(id)) at.set(id, end);
    else if (!at.has(id)) { const parent = node.parent ? nodes.get(node.parent) : undefined; const above = parent && at.get(parent.id); at.set(id, above && parent ? { x: above.x + (node.side === parent.side ? node.side === 'right' ? parent.w : -parent.w : 0), y: above.y } : end); grows.add(id); }
   }
   for (const id of [...at.keys()]) if (!nodes.has(id)) { at.delete(id); grows.delete(id); }
   for (const [id, node] of nodes) if (node.ends) paintArrow(id, undefined, undefined);
   from = new Map(at); began = performance.now();
   if (still) { grows.clear(); cancelAnimationFrame(frame); frame = 0; this.all(); } else if (!frame) frame = requestAnimationFrame(tick);
  },
  /** The canvas has just written where a node ends: it goes back to where it is on its way. */
  arrow(id: string, element: SVGGElement | null) { paintArrow(id, element ?? undefined, undefined); },
  node(id: string, element: HTMLElement | null) { paintNode(id, element?.closest<HTMLElement>('.react-flow__node') ?? undefined, frame && grows.has(id) ? 0.01 : 1); },
  line(id: string, element: SVGPathElement | null) { paintLine(id, element ?? undefined, frame && grows.has(id) ? 0.01 : 1); },
  all() { const elements = boxes(); const paths = lines(); for (const id of nodes.keys()) { paintNode(id, elements.get(id)); paintLine(id, paths.get(id)); } const arrows = joins(); for (const [id, node] of nodes) if (node.ends) paintArrow(id, arrows.get(id), elements.get(id)); },
  hold(ids: ReadonlySet<string>) { held = { ids, elements: boxes(), paths: lines(), arrows: joins(), from: new Map([...ids].flatMap(id => { const spot = at.get(id); return spot ? [[id, spot] as const] : []; })) }; },
  /** A branch under the pointer, moved `by` from where it was. */
  drag(by: Spot) {
   if (!held) return;
   for (const [id, start] of held.from) at.set(id, { x: start.x + by.x, y: start.y + by.y });
   for (const id of held.ids) { paintNode(id, held.elements.get(id)); paintLine(id, held.paths.get(id)); }
   for (const id of arrowsAt(held.ids)) paintArrow(id, held.arrows.get(id), held.elements.get(id));
  },
  /** How far a node is from where the map has it, once a drag ends. */
  drop(id: string): Spot | null { held = null; const spot = at.get(id); const end = to.get(id); return spot && end ? { x: spot.x - end.x, y: spot.y - end.y } : null; },
  end() { cancelAnimationFrame(frame); },
 };
}
export type Painter = ReturnType<typeof painter>;
