import type { ReactNode } from 'react';
import type { Say } from '../words';
import type { BoardMap, View } from './store';

/** What an action's panel is given; `close` shuts it, the focus back on the map. */
export type PanelProps = { map: BoardMap, close: () => void };
/** One button of an open whiteboard: a file of its own in `actions/`, named in ./actions.ts. */
export type Action = {
 key: string;
 label: (view: View, say: Say) => string;
 /** The key that does the same with a node chosen, shown beside the label. */
 keys?: string;
 icon: (view: View) => ReactNode;
 /** Whether the button is there at all; one that is not said is there for a person who may change the board. */
 shown?: (view: View) => boolean;
 /** Whether it can be pressed now. */
 off?: (view: View) => boolean;
 /** Words beside the icon, where there is room for them. */
 words?: boolean;
 /** Pressed, it does this, or opens `Panel`. */
 run?: (map: BoardMap) => void;
 Panel?: (props: PanelProps) => ReactNode;
};
/** The node chosen, when there is one. */
export const chosenOf = (view: View) => view.chosen ? view.nodes.get(view.chosen) ?? null : null;
