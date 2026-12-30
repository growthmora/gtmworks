import { about } from './actions/about';
import { addBeside } from './actions/add-beside';
import { addChild } from './actions/add-child';
import { align } from './actions/align';
import { all } from './actions/all';
import { archived } from './actions/archived';
import { arrow } from './actions/arrow';
import { branchTasks } from './actions/branch-tasks';
import { color } from './actions/color';
import { duplicate } from './actions/duplicate';
import { edit } from './actions/edit';
import { fit } from './actions/fit';
import { fold } from './actions/fold';
import { frame } from './actions/frame';
import { grow } from './actions/grow';
import { hand } from './actions/hand';
import { image } from './actions/image';
import { level } from './actions/level';
import { look } from './actions/look';
import { message } from './actions/message';
import { move } from './actions/move';
import { note } from './actions/note';
import { open } from './actions/open';
import { order } from './actions/order';
import { paste } from './actions/paste';
import { picture } from './actions/picture';
import { redo } from './actions/redo';
import { remove } from './actions/remove';
import { select } from './actions/select';
import { shape } from './actions/shape';
import { share } from './actions/share';
import { text } from './actions/text';
import { tidy } from './actions/tidy';
import { undo } from './actions/undo';
import { walk } from './actions/walk';
import { work } from './actions/work';
import type { Action } from './action';

// Every button of an open whiteboard (#5050), in the order it is shown, each a file of its own in `actions/`. A new one is
// that file, its import above by its name, and its line here in the group it belongs to. The right-click
// menu (./menu.tsx) is drawn from the same lists, a line between two groups.

/** What is put on the board (#5052), in the bar beside the map. */
export const placeActions: Action[][] = [[
 // Several at once.
 select,
], [
 // A thing where a person puts it.
 note,
 shape,
 text,
 frame,
 image,
], [
 // What joins two.
 arrow,
]];

/** What is done to what is chosen, in the bar under the map. */
export const nodeActions: Action[][] = [[
 // What is added.
 addChild,
 addBeside,
], [
 // What the node holds.
 edit,
 open,
 about,
 level,
 color,
], [
 // Where it is.
 fold,
 move,
 align,
 order,
 duplicate,
], [
 // What it becomes.
 work,
 branchTasks,
 // Who takes it on.
 hand,
 message,
], [
 // The end of it.
 remove,
]];

/** What is done to the whole board, in the bar over the map. */
export const boardActions: Action[][] = [[
 // What waits for somebody.
 look,
], [
 // How it is read by who did not build it.
 walk,
], [
 // What a person did.
 undo,
 redo,
], [
 // How the map is arranged.
 grow,
 tidy,
], [
 // Who sees it.
 archived,
 share,
], [
 // What it is saved as.
 picture,
]];

/** What the right-click menu of the empty board holds: what the lists above do there, and three acts that have a key or a button of
 * their own elsewhere. */
export const emptyActions: Action[][] = [...placeActions, [
 // What has a key.
 paste,
 all,
], ...boardActions, [
 // What is in the zoom bar.
 fit,
]].map(group => group.filter(action => !action.barOnly));
