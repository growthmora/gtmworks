import { addBeside } from './actions/add-beside';
import { addChild } from './actions/add-child';
import { align } from './actions/align';
import { archived } from './actions/archived';
import { arrow } from './actions/arrow';
import { color } from './actions/color';
import { details } from './actions/details';
import { duplicate } from './actions/duplicate';
import { edit } from './actions/edit';
import { fold } from './actions/fold';
import { frame } from './actions/frame';
import { grow } from './actions/grow';
import { image } from './actions/image';
import { move } from './actions/move';
import { note } from './actions/note';
import { order } from './actions/order';
import { picture } from './actions/picture';
import { redo } from './actions/redo';
import { remove } from './actions/remove';
import { select } from './actions/select';
import { shape } from './actions/shape';
import { share } from './actions/share';
import { text } from './actions/text';
import { tidy } from './actions/tidy';
import { undo } from './actions/undo';
import { work } from './actions/work';
import type { Action } from './action';

// Every button of an open whiteboard (#5050), in the order it is shown, each a file of its own in `actions/`. A new one is
// that file, its import above by its name, and its line here in the group it belongs to.

/** What is put on the board (#5052), in the bar beside the map. */
export const placeActions: Action[] = [
 // Several at once.
 select,

 // A thing where a person puts it.
 note,
 shape,
 text,
 frame,
 image,

 // What joins two.
 arrow,
];

/** What is done to what is chosen, in the bar under the map. */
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
 align,
 order,
 duplicate,

 // What it becomes.
 work,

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
 picture,
];
