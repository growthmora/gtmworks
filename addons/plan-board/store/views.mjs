import { visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { notFound, readBoard } from './access.mjs';

// A board's views (#1387, #1388, spec #1365 stories 68 to 72): the Board, Table, Calendar, Timeline and Dashboard views
// a person switches a board between, and the one they last left it in, theirs alone (plan_board.board_views.view), so
// the board opens in it again on any device. Each view draws the board's own read (page/views.js); only the Dashboard
// keeps something of its own, the board's tiles (store/dashboard.mjs).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The views a board is switched between, in the switcher's order; the first is the one a board opens in until another is chosen. */
export const views=Object.freeze(/** @type {const} */(['board','table','calendar','timeline','dashboard','map']));

/** The view the person last left a board in. @param {import('./frame.mjs').Connection} db @param {Asker} by @param {string} board */
export async function viewOf(db,by,board) {
 if(!by.person||by.role===visitor) return views[0];
 const [row]=await db.query('select view from plan_board.board_views where board_id=$1 and person_id=$2',[board,by.person]);
 return row?.view??views[0];
}

/** @param {StoreFrame} frame */
export const viewsStore=({inCompany})=>({
  /**
   * The view a person leaves a board they read in: theirs alone, kept for the next time they open it. It writes no
   * activity, as a star does not. A Drawer has the Board view alone. Chosen on a board whose page the person has not opened
   * (a call of the API alone), it is a board they looked at, among their recently viewed (store/home.mjs). @param {Asker} by @param {string} boardId @param {{view?:unknown}} body
   */
  chooseView:(by,boardId,body)=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor) throw notFound();
   const access=await readBoard(db,by,boardId);
   if(!views.includes(/** @type {any} */(body.view))||(access.drawer&&body.view!==views[0])) throw new Refused(400,'viewInvalid');
   const view=/** @type {string} */(body.view);
   await db.query(`insert into plan_board.board_views(company_id,board_id,person_id,view) values ($1,$2,$3,$4)
    on conflict (board_id,person_id) do update set view=excluded.view`,[by.company,access.id,by.person,view]);
   return {id:access.id,view};
  }),
});
