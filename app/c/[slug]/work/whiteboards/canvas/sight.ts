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

/** What of a board is in sight (#5171): the point of the board in the middle of the canvas, and how near it is. */
export type Sight = { x: number, y: number, zoom: number };
type Stands = { x: number, y: number, zoom: number }; type Size = { clientWidth: number, clientHeight: number };
export const sizeOf = ({ clientWidth, clientHeight }: HTMLElement): Size => ({ clientWidth, clientHeight });
export const middleOf = ({ x, y, zoom }: Stands, { shift }: View, { clientWidth, clientHeight }: Size): Sight => ({ x: (clientWidth / 2 - x) / zoom - shift.x, y: (clientHeight / 2 - y) / zoom - shift.y, zoom });
export const centred = ({ x, y, zoom }: Sight, { shift }: View, { clientWidth, clientHeight }: Size): Stands => ({ x: clientWidth / 2 - (x + shift.x) * zoom, y: clientHeight / 2 - (y + shift.y) * zoom, zoom });
// Kept in this window's own storage, so for as long as it is open, a reload included: another window has its own place on the board.
const nameOf = (board: string) => `gtmworks.whiteboard-sight.${board}`;
export function sightLeft(board: string): Sight | null {
 try { const kept = JSON.parse(sessionStorage.getItem(nameOf(board)) ?? 'null'); return [kept?.x, kept?.y, kept?.zoom].every(Number.isFinite) ? { x: kept.x, y: kept.y, zoom: Math.max(least, Math.min(most, kept.zoom)) } : null; } catch { return null; }
}
export function leaveSight(board: string, sight: Sight) { try { sessionStorage.setItem(nameOf(board), JSON.stringify(sight)); } catch { /* the browser's to refuse: the board opens with all of it in sight */ } }
