import type { ReactNode } from 'react';
import { firstLook, inTree } from '@/lib/whiteboards/kinds.mjs';
import type { Say } from '../words';
import type { BoardMap, View } from './store';
import type { Point } from './store-loose';

/** What an action's panel is given; `close` shuts it, the focus back on the map. */
export type PanelProps = { map: BoardMap, close: () => void, at?: Point };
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
 /** Whether it is on: a tool in the hand. */
 pressed?: (view: View) => boolean;
 /** Left out of the bar of a phone, where there is another way to it. */
 roomy?: (view: View) => boolean;
 /** Words beside the icon, where there is room for them. */
 words?: boolean;
 /** Not in the right-click menu of the empty board (./menu.tsx), which holds every other act of the lists it is drawn from. */
 barOnly?: boolean;
 /** Pressed, it does this, or opens `Panel`. With `atOnce`, as the keyboard presses it, it is done at once, no tool taken up; `at`: the point of the board the
  * right-click menu was opened at, where what it puts goes. */
 run?: (map: BoardMap, atOnce: boolean, at?: Point) => void;
 Panel?: (props: PanelProps) => ReactNode;
};
/** The node chosen, when there is one. */
export const chosenOf = (view: View) => view.chosen ? view.nodes.get(view.chosen) ?? null : null;
/** Whether what is chosen is of the mind map: a node of it, or nothing yet. */
export const onMap = (view: View) => view.picked.size < 2 && inTree(chosenOf(view)?.thing ?? { kind: 'topic' });
/** For a person who may change the board, with a node of the map chosen or nothing. */
export const mapOnly = (view: View) => view.state.board.edits && onMap(view);
/** For a person who may change the board, with things placed anywhere chosen, one or several. */
export const thingsOnly = (view: View) => view.state.board.edits && !onMap(view);
/** A tool that puts a thing down: picked up by a pointer it waits for a press on the board, by the keyboard it puts it at a point, or in the middle of what is in sight. */
export const takeUp = (map: BoardMap, atOnce: boolean, kind: string, at?: Point, data = firstLook(kind)) => { const { tool } = map.get(); if (atOnce) map.put(kind, at, data); else map.tool(tool?.is === 'put' && tool.kind === kind && tool.data?.shape === data.shape ? null : { is: 'put', kind, data }); };
/** The acts there are now, in their groups; what is `off` is there and cannot be pressed. */
export const offered = (groups: Action[][], view: View) => groups.map(group => group.filter(action => action.shown?.(view) ?? view.state.board.edits)).filter(group => group.length);
