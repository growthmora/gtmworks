import { roleOf } from '../public/card-role.mjs';
import { Refused } from '../refused.mjs';
import { reportOf } from '../reports.mjs';
import { addOne, changeOne } from './cards.mjs';

// A report a rule makes (#1393, spec #1365 story 80): the board read as its maker reads it, told as a Plan card at the top
// of the list the report names (../reports.mjs says what each report says), made and described by the maker as their
// own card and description are, so each is an activity entry naming the rule.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./frame.mjs').Words} Words */

/**
 * A board's open lists, and each open card of them as its front shows it: no template, mirror, separator or link card;
 * what a report reads (../reports.mjs), made by a rule or sent by email (store/report-emails.mjs).
 * @param {Connection} db @param {string} board
 */
export async function reportRows(db,board) {
 const lists=await db.query('select id,name from plan_board.lists where board_id=$1 and archived_at is null order by position,id',[board]);
 // Each open card of the board's open lists as its front shows it: no template, mirror, separator or link card.
 const cards=(await db.query(`select c.id,c.number,c.name,c.list_id as list,c.due_at as due,c.complete,
   coalesce((select array_agg(m.person_id) from plan_board.card_members m where m.card_id=c.id),'{}') as members
  from plan_board.cards c where c.board_id=$1 and c.archived_at is null and not c.template and c.mirror_of is null order by c.position,c.id`,[board]))
  .filter(card=>!roleOf(card.name)).map(card=>({...card,due:card.due?new Date(card.due).toISOString():null}));
 return {lists,cards};
}

/**
 * One report of a board, made as a card by the rule's maker `by`, on the clock of the rule's `zone`.
 * @param {Connection} db @param {Asker} by @param {string} board @param {{what?:string,list?:string}} action
 * @param {{zone:string,link:(card:string)=>string,words:Words}} how the rule's zone, the address of a card the report names,
 * and the Add-on's words. The report is made only on the rule's own board: its list moved to another board since, the run
 * fails with listGone, so a board's cards are never told on a board whose people may not read them.
 */
export async function reportOn(db,by,board,action,{zone,link,words}) {
 const [destination]=await db.query('select board_id as board from plan_board.lists where id=$1',[action.list]);
 if(destination?.board!==board) throw new Refused(404,'listGone');
 const {lists,cards}=await reportRows(db,board);
 const [maker]=await db.query('select name from plan_board.people where person_id=$1 and company_id=$2',[by.person,by.company]);
 // "My cards" are the cards the maker was added to.
 const {name,description}=reportOf({report:{what:/** @type {string} */(action.what),...action.what==='mine'?{person:by.person}:{}},lists,cards,at:new Date(),zone,
  words:words(),link,personName:maker?.name??undefined});
 // Still on the rule's board once that board is locked, or the run fails as above.
 const made=await addOne(db,by,/** @type {string} */(action.list),{name,at:'top'},{onBoard:board}).catch(error=>{
  throw error instanceof Refused&&error.reason==='changed'?new Refused(404,'listGone'):error;
 });
 await changeOne(db,by,made.id,{description});
 return made;
}
