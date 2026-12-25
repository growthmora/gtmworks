import { around } from '@/lib/whiteboards/loose.mjs';
import type { View } from './store';

/** What the bars over the map take of its edges: the tools to place things stand at its left for who may use them. */
export const edges = (edits: boolean) => ({ left: edits ? 68 : 24, right: 24, top: 64, bottom: 80 });
/** How near and how far the canvas goes. */
export const least = 0.1; export const most = 2;
/** Where the canvas stands with all that is on the board in sight, clear of the bars and never larger than it is. React Flow's own
 * `fitView` waits for the next change of the nodes. */
export function allOf({ nodes, shift, state }: View, { clientWidth, clientHeight }: HTMLElement) {
 const { x, y, w, h } = around([...nodes.values()]); const { left, right, top, bottom } = edges(state.board.edits); const wide = clientWidth - left - right; const high = clientHeight - top - bottom;
 const zoom = Math.max(least, Math.min(1, wide / w, high / h));
 return { x: left + wide / 2 - (x + w / 2 + shift.x) * zoom, y: top + high / 2 - (y + h / 2 + shift.y) * zoom, zoom };
}
