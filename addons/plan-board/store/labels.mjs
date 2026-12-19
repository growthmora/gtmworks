import { uuid } from '../contract.mjs';
import { isColour } from '../labels.mjs';
import { Refused } from '../refused.mjs';
import { idOf, lockedBoard, lockedCard, notFound } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { aboutCard, cardRead, labelColumns } from './rows.mjs';

// A board's labels and a Plan card's (#1372, #1646, #1701): made, changed and deleted on the board, put on and taken
// off a card.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * The boards with a mirror of a card carrying a label (#1379), told once a change of the label commits.
 * @param {Connection} db @param {string} label
 */
async function mirrorsOfLabel(db,label) {
 for(const {board} of await db.query(`select distinct m.board_id as board from plan_board.cards m join plan_board.card_labels x on x.card_id=m.mirror_of
  where x.label_id=$1`,[label])) db.mirrors.add(board);
}
/** A label's name: trimmed, its lines joined, at most 100 characters; it may be empty. @param {unknown} value */
function labelName(value) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s+/g,' ').trim();
 if([...name].length>100) throw new Refused(400,'nameTooLong');
 return name;
}
/** A label's colour: one of the thirty (labels.mjs), or `none` (#3704). @param {unknown} value */
function colourOf(value) {
 if(value!=='none'&&!isColour(value)) throw new Refused(400,'colourInvalid');
 return /** @type {string} */(value);
}
/** A label of a board of the Company, its board locked for the change. @param {Connection} db @param {Asker} by @param {string} id */
const lockedLabel=async(db,by,id)=>{
 const [found]=await db.query('select board_id as board from plan_board.labels where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 await lockedBoard(db,by,found.board);
 const [label]=await db.query(`select ${labelColumns},board_id as board from plan_board.labels where id=$1`,[idOf(id)]);
 if(!label) throw notFound();
 return label;
};

/** A label of the card's board put on a Plan card. Already on it, nothing is written. @param {Connection} db @param {Asker} by @param {string} cardId @param {{label?:unknown}} body */
export async function labelOn(db,by,cardId,body) {
 const card=await lockedCard(db,by,cardId);
 if(card.mirror_of) throw new Refused(400,'mirrorCard');
 if(typeof body.label!=='string'||!uuid.test(body.label)) throw new Refused(400,'labelInvalid');
 const [label]=await db.query(`select ${labelColumns} from plan_board.labels where id=$1 and board_id=$2`,[body.label.toLowerCase(),card.board]);
 if(!label) throw new Refused(400,'labelInvalid');
 const added=await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id) values ($1,$2,$3,$4)
  on conflict do nothing returning label_id`,[by.company,card.board,card.id,label.id]);
 if(added.length) await recordActivity(db,by,{...aboutCard(card),kind:'card.label_added',after:{label:label.id,name:label.name,colour:label.colour}});
 return cardRead(db,card.id);
}

/** A label taken off a Plan card. Not on it, nothing is written. @param {Connection} db @param {Asker} by @param {string} cardId @param {string} labelId */
export async function labelOff(db,by,cardId,labelId) {
 const card=await lockedCard(db,by,cardId);
 if(card.mirror_of) throw new Refused(400,'mirrorCard');
 const [label]=await db.query(`select ${labelColumns} from plan_board.labels l join plan_board.card_labels x on x.label_id=l.id where x.card_id=$1 and l.id=$2`,[card.id,idOf(labelId)]);
 if(label) {
  await db.query('delete from plan_board.card_labels where card_id=$1 and label_id=$2',[card.id,label.id]);
  await recordActivity(db,by,{...aboutCard(card),kind:'card.label_removed',before:{label:label.id,name:label.name,colour:label.colour}});
 }
 return cardRead(db,card.id);
}

/** @param {StoreFrame} frame */
export const labelsStore=({inCompany})=>({

  /** labelOn, above, in a transaction of its own. */
  addCardLabel:(by,cardId,body)=>inCompany(by,db=>labelOn(db,by,cardId,body)),
  /** labelOff, above, in a transaction of its own. */
  removeCardLabel:(by,cardId,labelId)=>inCompany(by,db=>labelOff(db,by,cardId,labelId)),

  /** A new label of a board: one of the thirty colours or none (#3704) and a name, which may be empty. @param {Asker} by @param {string} boardId @param {{name?:unknown,colour?:unknown}} body */
  makeLabel:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId);
   const name=labelName(body.name??''), colour=colourOf(body.colour);
   const [label]=await db.query(`insert into plan_board.labels(company_id,board_id,name,colour,created_by) values ($1,$2,$3,$4,$5) returning ${labelColumns}`,[by.company,board,name,colour,by.person]);
   await recordActivity(db,by,{board,kind:'label.created',after:{label:label.id,name,colour}});
   return label;
  }),
  /** A label's name or colour changed, on every card it is on. @param {Asker} by @param {string} labelId @param {{name?:unknown,colour?:unknown}} body */
  changeLabel:(by,labelId,body)=>inCompany(by,async db=>{
   const label=await lockedLabel(db,by,labelId);
   if(body.name===undefined&&body.colour===undefined) throw new Refused(400,'oneChange');
   const name=body.name===undefined?label.name:labelName(body.name), colour=body.colour===undefined?label.colour:colourOf(body.colour);
   if(name!==label.name||colour!==label.colour) {
    await db.query('update plan_board.labels set name=$2,colour=$3 where id=$1',[label.id,name,colour]);
    await mirrorsOfLabel(db,label.id);
    await recordActivity(db,by,{board:label.board,kind:'label.changed',before:{label:label.id,name:label.name,colour:label.colour},after:{label:label.id,name,colour}});
   }
   return {id:label.id,name,colour};
  }),
  /** A label deleted from its board and every card it was on. @param {Asker} by @param {string} labelId */
  deleteLabel:(by,labelId)=>inCompany(by,async db=>{
   const label=await lockedLabel(db,by,labelId);
   await mirrorsOfLabel(db,label.id);
   await db.query('delete from plan_board.labels where id=$1',[label.id]);
   await recordActivity(db,by,{board:label.board,kind:'label.deleted',before:{label:label.id,name:label.name,colour:label.colour}});
   return {id:label.id};
  }),
});
