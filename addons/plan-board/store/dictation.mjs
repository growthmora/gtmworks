import { Refused } from '../refused.mjs';
import { idOf, mayComment, readBoard } from './access.mjs';

// Dictation in a board's text boxes (#3421, spec #3414 "Dictation"): gtmworks's gate turns a recording into words on the
// Company's Engine (lib/plan-board-dictation.mjs), and asks the Add-on first whether the person may write in that box on
// that board, so a recording of one who may not is never read. A comment's box is the board's commenting setting's; every
// other box (a card's name, its description, a checklist item, a list's name) is a board Member's.
/** @typedef {import('./frame.mjs').Asker} Asker @typedef {import('./frame.mjs').StoreFrame} StoreFrame */

/** The boxes a person dictates into: a comment, or a box of a card or list. */
export const dictationBoxes=Object.freeze(['comment','card']);

/** @param {StoreFrame} frame */
export const dictationStore=({inCompany})=>({
 /**
  * Whether the person may write in the box on the board: nothing when they may, refused as the write would be when not.
  * @param {Asker} by @param {string} boardId @param {unknown} box
  */
 mayDictate:(by,boardId,box)=>inCompany(by,async db=>{
  if(!dictationBoxes.includes(/** @type {string} */(box))) throw new Refused(400,'boxInvalid');
  const access=await readBoard(db,by,idOf(boardId));
  if(access.closed) throw new Refused(409,'boardClosed');
  const may=box==='comment'?mayComment(access,by):access.role==='admin'||access.role==='member';
  if(!may) throw new Refused(403,'readOnly');
 },{snapshot:true}),
});
