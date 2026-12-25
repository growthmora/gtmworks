import { useContext, useLayoutEffect, useRef } from 'react';
import { ViewportPortal } from '@xyflow/react';
import type { Placed } from '@/lib/whiteboards/layout.mjs';
import { PainterContext, useBoardMap, useMap } from './use-map';

/** The lines of the map, under its nodes, and the free arrows (#5052): one drawing, each line painted where its two nodes are painted (./painter.ts). */
export function Lines() {
 const nodes = useMap(view => view.nodes);
 return <ViewportPortal><svg className="wb-lines" aria-hidden="true">{[...nodes.values()].map(node => node.parent && <Line key={node.id} node={node} />)}</svg>
  <svg className="wb-arrows" aria-hidden="true">{[...nodes.values()].map(node => node.ends && <Arrow key={node.id} node={node} />)}</svg></ViewportPortal>;
}
function Line({ node }: { node: Placed }) {
 const painter = useContext(PainterContext); const line = useRef<SVGPathElement>(null);
 useLayoutEffect(() => { painter?.line(node.id, line.current); }, [painter, node]);
 return <path ref={line} data-line={node.id} data-color={node.color ?? undefined} data-main={node.depth === 1 || undefined} />;
}
/** An arrow with a wider line nobody sees, for a finger or a pointer to press. */
function Arrow({ node }: { node: Placed }) {
 const painter = useContext(PainterContext); const map = useBoardMap(); const group = useRef<SVGGElement>(null); const chosen = useMap(view => view.picked.has(node.id));
 useLayoutEffect(() => { painter?.arrow(node.id, group.current); }, [painter, node]);
 return <g ref={group} data-arrow={node.id} data-color={node.color ?? undefined} data-chosen={chosen || undefined}><path className="wb-arrow__press" onClick={event => { event.stopPropagation(); if (event.shiftKey || event.ctrlKey || event.metaKey) map.toggle(node.id); else map.choose(node.id); map.focus(); }} onDoubleClick={event => { event.stopPropagation(); map.edit(node.id); }} /><path /></g>;
}
