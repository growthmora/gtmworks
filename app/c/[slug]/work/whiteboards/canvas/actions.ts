import { addBeside } from './actions/add-beside';
import { addChild } from './actions/add-child';
import { archived } from './actions/archived';
import { color } from './actions/color';
import { details } from './actions/details';
import { edit } from './actions/edit';
import { fold } from './actions/fold';
import { grow } from './actions/grow';
import { move } from './actions/move';
import { redo } from './actions/redo';
import { remove } from './actions/remove';
import { share } from './actions/share';
import { tidy } from './actions/tidy';
import { undo } from './actions/undo';
import type { Action } from './action';

// Every button of an open whiteboard (#5050), in the order it is shown, each a file of its own in `actions/`. A new one is
// that file, its import above by its name, and its line here in the group it belongs to.

/** What is done to the node chosen, in the bar under the map. */
export const nodeActions: Action[] = [
 // What is added.
 addChild,
 addBeside,

 // What the node holds.
 edit,
 details,
 color,

 // Where it is.
 fold,
 move,

 // What it becomes.

 // The end of it.
 remove,
];

/** What is done to the whole board, in the bar over the map. */
export const boardActions: Action[] = [
 // What a person did.
 undo,
 redo,

 // How the map is arranged.
 grow,
 tidy,

 // Who sees it.
 archived,
 share,

 // What it is saved as.
];
