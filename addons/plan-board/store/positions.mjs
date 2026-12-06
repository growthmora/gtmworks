import { Refused } from '../refused.mjs';

// Where lists, Plan cards, checklists and their items stand (#1368, #1374, #1701): a number each, the first at 2^47, the
// next at the end 16384 on, one between two at the number between them, and neighbours spread out again when they come
// too close.
/** @typedef {import('./frame.mjs').Change} Change */
/** @typedef {import('./frame.mjs').Connection} Connection */
// Where lists and Plan cards stand, as the REA reading records it (data-model.md): a number, the first at 2^47 and each
// added at the end at the end's number plus 16384; one moved or added between two stands at the number between them.
/** The position of the first list of a board, or the first Plan card of a list. */
export const origin=2**47;
/** The step after the last one a list or Plan card added at the end is given. */
export const step=16384;
/** Two neighbours closer than this are spread again: a double at 2^47 still tells apart numbers 1/32 apart. */
const closest=1;
/** A position a move sends: a number above nothing. @param {unknown} value */
export function positionOf(value) {
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0) throw new Refused(400,'positionInvalid');
 return value;
}
/** Where positions are counted: a board's lists (archived ones keep their place to come back to), or a list's open Plan cards. */
export const ordered=Object.freeze({
 lists:{table:'plan_board.lists',owner:'board_id',open:'true'},
 cards:{table:'plan_board.cards',owner:'list_id',open:'archived_at is null'},
 // A card's checklists, and a checklist's items (#1374).
 checklists:{table:'plan_board.checklists',owner:'card_id',open:'true'},
 items:{table:'plan_board.checklist_items',owner:'checklist_id',open:'true'},
 // A board's Custom Fields, and a dropdown's options (#1386).
 fields:{table:'plan_board.custom_fields',owner:'board_id',open:'true'},
 options:{table:'plan_board.custom_field_options',owner:'field_id',open:'true'},
});
/**
 * After a list or a Plan card took a position, the ones beside it are spread out again, in the same order, when two came
 * too close to tell apart (after many dropped into the same gap, or added at the top). It is not a person's change, so it
 * writes no activity; the answer carries where each one stands now, for the page to put them there.
 * @param {Connection} db @param {keyof typeof ordered} kind @param {string} owner the board or the list
 * @returns {Promise<Array<{id:string,position:number}>|null>} each one's new position, or null when none moved
 */
export async function spread(db,kind,owner) {
 const {table,owner:column,open}=ordered[kind];
 const order='order by position,created_at,id';
 const positions=(await db.query(`select position from ${table} where ${column}=$1 and ${open} ${order}`,[owner])).map(row=>row.position);
 if(!positions.some((position,index)=>index===0?position<closest:position-positions[index-1]<closest)) return null;
 return db.query(`update ${table} t set position=$2::float8+(s.n-1)*$3::float8
  from (select id,row_number() over (${order}) as n from ${table} where ${column}=$1 and ${open}) s where t.id=s.id
  returning t.id,t.position`,[owner,origin,step]);
}
/**
 * The neighbours spread out after a change (spread), told with that change to everyone on the board.
 * @param {Connection} db @param {Change} change @param {keyof typeof ordered} kind @param {string} owner
 */
export async function spreadAfter(db,change,kind,owner) {
 const spreadOut=await spread(db,kind,owner);
 if(spreadOut) change.spreadOut=spreadOut;
 return spreadOut;
}
