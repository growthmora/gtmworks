import type { BoardCarried } from '@/lib/carried-boards.mjs';
import type { View } from './store';

/** What is chosen as a message carries it (#5173): each thing by its id and its own words, an arrow's between two left out. */
export const carriedOf = ({ picked, nodes, state: { board } }: View): BoardCarried[] => [...picked].flatMap(id => { const node = nodes.get(id); return node && !node.ends ? [{ board: { kind: 'whiteboard' as const, id: board.id, name: board.title ?? '' }, thing: { id, words: String(node.thing.data.title ?? '') } }] : []; });
