import type { Placed } from '@/lib/whiteboards/layout.mjs';
import { inTree } from '@/lib/whiteboards/kinds.mjs';
import type { View } from './store';

const middle = (node: Placed) => node.y + node.h / 2;
type Way = 'left' | 'right' | 'up' | 'down';
/** The nearest thing on the board that way, those straight ahead first. */
function nearest(nodes: View['nodes'], at: Placed, way: Way): string | null {
 let best: string | null = null; let least = Infinity; const across = way === 'left' || way === 'right'; const sign = way === 'right' || way === 'down' ? 1 : -1;
 for (const node of nodes.values()) {
  if (node.id === at.id || node.ends) continue; const x = node.x + node.w / 2 - at.x - at.w / 2; const y = middle(node) - middle(at);
  const ahead = (across ? x : y) * sign; const beside = Math.abs(across ? y : x); if (ahead <= 1 || beside > ahead * 2) continue;
  if (ahead + beside * 2 < least) { least = ahead + beside * 2; best = node.id; }
 }
 return best;
}
/** The thing an arrow key leads to: on the map as its branches go, and from a thing placed anywhere, or past the map's edge, the nearest. */
export function stepTo(view: View, way: Way): string | null {
 const at = view.chosen ? view.nodes.get(view.chosen) : null; if (!at) return view.state.board.root;
 return inTree(at.thing) && stepOnMap(view, way) || nearest(view.nodes, at, way);
}
/** The node an arrow key leads to: out along the branch, in to what it hangs under, or the one above or below in the same
 * column. With none chosen, the central topic. */
function stepOnMap({ nodes, kids, chosen, state }: View, way: Way): string | null {
 const at = chosen ? nodes.get(chosen) : null; if (!at) return state.board.root;
 if (way === 'up' || way === 'down') {
  const column = [...nodes.values()].filter(node => inTree(node.thing) && node.depth === at.depth && node.side === at.side).sort((a, b) => middle(a) - middle(b));
  return column[column.indexOf(at) + (way === 'down' ? 1 : -1)]?.id ?? null;
 }
 if (at.parent && way !== at.side) return at.parent;
 const out = (kids.get(at.id) ?? []).flatMap(kid => { const node = nodes.get(kid.id); return node && node.parent === at.id && (at.parent || node.side === way) ? [node] : []; });
 return out.reduce<Placed | null>((best, node) => !best || Math.abs(middle(node) - middle(at)) < Math.abs(middle(best) - middle(at)) ? node : best, null)?.id ?? null;
}
