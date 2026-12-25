import type { Placed } from '@/lib/whiteboards/layout.mjs';
import type { View } from './store';

const middle = (node: Placed) => node.y + node.h / 2;
/** The node an arrow key leads to: out along the branch, in to what it hangs under, or the one above or below in the same
 * column. With none chosen, the central topic. */
export function stepTo({ nodes, kids, chosen, state }: View, way: 'left' | 'right' | 'up' | 'down'): string | null {
 const at = chosen ? nodes.get(chosen) : null; if (!at) return state.board.root;
 if (way === 'up' || way === 'down') {
  const column = [...nodes.values()].filter(node => node.depth === at.depth && node.side === at.side).sort((a, b) => middle(a) - middle(b));
  return column[column.indexOf(at) + (way === 'down' ? 1 : -1)]?.id ?? null;
 }
 if (at.parent && way !== at.side) return at.parent;
 const out = (kids.get(at.id) ?? []).flatMap(kid => { const node = nodes.get(kid.id); return node && node.parent === at.id && (at.parent || node.side === way) ? [node] : []; });
 return out.reduce<Placed | null>((best, node) => !best || Math.abs(middle(node) - middle(at)) < Math.abs(middle(best) - middle(at)) ? node : best, null)?.id ?? null;
}
