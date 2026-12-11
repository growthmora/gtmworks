import { dateOn, later } from '../dates.mjs';
import { Refused } from '../refused.mjs';
import { addOne } from './cards.mjs';
import { checklistOn, itemOff, itemOn, itemSet } from './checklists.mjs';
import { valueSet } from './custom-fields.mjs';
import { refuseOff } from './features.mjs';
import { iso } from './rows.mjs';

// What a rule's new actions do to a card (#2594, spec #2350, ADR 0045 item 5), each through the very write a person's own
// act goes through, as the rule's maker, so it is refused as theirs would be: add a checklist, set or clear a Custom Field
// (while the board has Custom Fields on), and act on the checklist items of a title. Create a card is its own (`cardMade`).
// store/rule-runs.mjs runs them in a rule's actions.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('../rules.mjs').Action} Action */

/** What an item action answers when no item of that title was there: the run did nothing, and says so (rule-runs.mjs). */
export const nothingMatched=Symbol('nothingMatched');

/**
 * A new Plan card made by a rule, in the list it names or `list` (the card's own, a calendar rule's, a list's own rule's),
 * at the top or the bottom, as a person adds one. @param {Connection} db @param {Asker} by @param {Action} action @param {string} list @param {string} board the rule's board
 */
export async function cardMade(db,by,action,list,board) {
 // A list moved to another board since the rule was saved is not this board's: refused before its own board is locked.
 const [found]=await db.query('select board_id from plan_board.lists where id=$1 and company_id=$2',[list,by.company]);
 if(!found||found.board_id!==board) throw new Refused(404,'listGone');
 return addOne(db,by,list,{name:action.name,at:action.at==='top'?'top':'end'},{onBoard:board});
}

/**
 * The item actions: the items of that title on the card (of the checklist of that title, if the action names one), each
 * checked, unchecked, removed, given a person or a due date; or a new item in the checklist of that title. Nothing of that
 * title, and the run does nothing and says so. @param {Connection} db @param {Asker} by @param {any} card @param {Action} action
 */
async function itemAction(db,by,card,action) {
 if(card.mirror_of) throw new Refused(400,'mirrorCard');
 if(action.op==='add') {
  const [checklist]=await db.query('select id from plan_board.checklists where card_id=$1 and name=$2 order by position,id limit 1',[card.id,action.checklist]);
  if(!checklist) return nothingMatched;
  await itemOn(db,by,card,checklist,/** @type {string} */(action.item));
  return null;
 }
 const items=await db.query(`select i.id,i.name,i.checked,i.person_id as member,i.due_at as due,i.checklist_id as checklist
  from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id
  where k.card_id=$1 and i.name=$2 and ($3::text is null or k.name=$3) order by k.position,k.id,i.position,i.id`,[card.id,action.item,action.checklist??null]);
 for(const item of items) {
  switch(action.op) {
   case 'check': case 'uncheck': await itemSet(db,by,card,item,'checked',action.op==='check'); break;
   case 'remove': await itemOff(db,by,card,item); break;
   case 'assign': await itemSet(db,by,card,item,'member',action.person); break;
   default: {
    const at=action.on==='later'||!action.on?later(new Date(),/** @type {number} */(action.amount),/** @type {string} */(action.unit),/** @type {string} */(action.zone)):dateOn(/** @type {any} */(action),new Date());
    await itemSet(db,by,card,item,'due',iso(at));
   }
  }
 }
 return items.length?null:nothingMatched;
}

/**
 * One of the new actions on a locked card: a checklist added, a Custom Field set or cleared, a checklist item acted on.
 * @param {Connection} db @param {Asker} by @param {any} card @param {Action} action @returns {Promise<unknown>}
 */
export async function contentOn(db,by,card,action) {
 switch(action.do) {
  case 'addChecklist':
   // A mirror has no checklists of its own: it shows its card's (#1379).
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   return checklistOn(db,by,card,/** @type {string} */(action.title));
  case 'setField': case 'clearField': {
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   await refuseOff(db,card.board,'customFields');
   const [field]=await db.query('select id,name,kind from plan_board.custom_fields where id=$1 and board_id=$2',[action.field,card.board]);
   if(!field) throw new Refused(400,'fieldInvalid');
   return valueSet(db,by,card,field,action.do==='setField'?action.value:null);
  }
  default: return itemAction(db,by,card,action);
 }
}
