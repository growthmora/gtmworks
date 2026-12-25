import { useContext, useLayoutEffect, useRef } from 'react';
import { ViewportPortal } from '@xyflow/react';
import type { Placed } from '@/lib/whiteboards/layout.mjs';
import { PainterContext, useMap } from './use-map';

/** The lines of the map, under its nodes: one drawing, each line painted where its two nodes are painted (./painter.ts). */
export function Lines() {
 const nodes = useMap(view => view.nodes);
 return <ViewportPortal><svg className="wb-lines" aria-hidden="true">{[...nodes.values()].map(node => node.parent && <Line key={node.id} node={node} />)}</svg></ViewportPortal>;
}
function Line({ node }: { node: Placed }) {
 const painter = useContext(PainterContext); const line = useRef<SVGPathElement>(null);
 useLayoutEffect(() => { painter?.line(node.id, line.current); }, [painter, node]);
 return <path ref={line} data-line={node.id} data-color={node.color ?? undefined} data-main={node.depth === 1 || undefined} />;
}
