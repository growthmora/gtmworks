import { roleOf } from '../public/card-role.mjs';
import { wordsOf } from '../pages.mjs';
import { reportOf } from '../reports.mjs';
import { addOne, changeOne } from './cards.mjs';

// A report a rule makes (#1393, spec #1365 story 80): the board read as its maker reads it, told as a Plan card at the top
// of the list the report names (../reports.mjs says what each report says), made and described by the maker as their
// own card and description are, so each is an activity entry naming the rule.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */

/**
 * One report of a board, made as a card by the rule's maker `by`, in their language, on the clock of the rule's `zone`.
 * @param {Connection} db @param {Asker} by @param {string} board @param {{what?:string,list?:string,days?:number,person?:string}} action
 * @param {string} zone @param {(card:string)=>string} link
 */
export async function reportOn(db,by,board,action,zone,link) {
 const lists=await db.query('select id,name from plan_board.lists where board_id=$1 and archived_at is null order by position,id',[board]);
 // Each open card of the board's open lists as its front shows it: no template, mirror, separator or link card.
 const cards=(await db.query(`select c.id,c.number,c.name,c.list_id as list,c.due_at as due,c.complete,
   coalesce((select array_agg(m.person_id) from plan_board.card_members m where m.card_id=c.id),'{}') as members
  from plan_board.cards c where c.board_id=$1 and c.archived_at is null and not c.template and c.mirror_of is null order by c.position,c.id`,[board]))
  .filter(card=>!roleOf(card.name)).map(card=>({...card,due:card.due?new Date(card.due).toISOString():null}));
 const person=action.what==='mine'?action.person??by.person:null;
 const [maker]=await db.query('select language from plan_board.people where person_id=$1',[by.person]);
 const [named]=person?await db.query('select name from plan_board.people where person_id=$1',[person]):[];
 const language=maker?.language==='ar'?'ar':'en';
 const {name,description}=reportOf({report:{what:/** @type {string} */(action.what),days:action.days,person:person??undefined},lists,cards,at:new Date(),zone,language,
  words:wordsOf(language),link,personName:named?.name??undefined});
 const made=await addOne(db,by,/** @type {string} */(action.list),{name,at:'top'});
 await changeOne(db,by,made.id,{description});
 return made;
}
