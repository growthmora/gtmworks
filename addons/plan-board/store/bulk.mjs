import { uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { lockedBoard } from './access.mjs';
import { claimCopyRequest, copyOne, readCopyRequest, requestOf } from './card-actions.mjs';
import { changeOne } from './cards.mjs';
import { labelOff, labelOn } from './labels.mjs';
import { step } from './positions.mjs';
import { iso } from './rows.mjs';

// Plan cards selected together (#1378, spec #1365 story 35): up to 20 cards of one board moved, copied, labelled, marked
// complete or not, or archived in one write; archived ones are restored or deleted together from Archived items (#1381). The selection is changed in one transaction, so it all
// happens or none of it does, and each card's change is the same activity entry its own change makes, which reaches
// everyone on the board as it does. A mirror card (#1379) takes no label, mark or copy, since it has none of its own: it
// is left as it is, and the answer names it among those skipped.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The most Plan cards changed together, as recorded (story 35). */
const largestSelection=20;
const acts=Object.freeze(['move','copy','label','complete','archive']);
// What a copy of a selected card keeps: all of it, as a card copied alone keeps by default.
const everything=Object.freeze(['checklists','labels','members','attachments','comments','stickers','fields']);

/** The other board of a move or copy, locked; one the person cannot change or does not read is refused as invalid. */
const lockedAway=async(/** @type {Connection} */ db,/** @type {Asker} */ by,/** @type {string} */ to)=>{
 try { await lockedBoard(db,by,to,{cards:true}); }
 catch(error) { throw error instanceof Refused&&error.status===404?new Refused(400,'boardInvalid'):error; }
};

/**
 * The position right after a card in its list: halfway to the open card after it, leaving out the cards still to be
 * placed, or a step on when it is the last.
 * @param {Connection} db @param {string} cardId @param {string[]} pending
 */
async function rightAfter(db,cardId,pending) {
 const [{position,next}]=await db.query(`select p.position,(select min(n.position) from plan_board.cards n where n.list_id=p.list_id
  and n.archived_at is null and n.position>p.position and n.id<>all($2::uuid[])) as next from plan_board.cards p where p.id=$1`,[cardId,pending]);
 return next===null?position+step:(position+next)/2;
}

/** @param {StoreFrame} frame */
export const bulkStore=({inCompany})=>({
  /**
   * One act on a selection of a board's Plan cards (story 35), in the order the cards are named:
   * - `{act:'move', board?, list, positions}`: each to the position of its own in an open list of this board or of
   *   another the person may change, as a card is moved alone;
   * - `{act:'copy', board?, list, positions}`: a copy of each, by its name and with all of it, there;
   * - `{act:'label', label, on}`: a label of the board put on each, or taken off;
   * - `{act:'complete', complete, dues?}`: each marked complete or not, naming the due date the person saw on it
   *   (`dues`, one a card, null for none), or the one it has;
   * - `{act:'archive'}`: each archived.
   * Archived cards are sent back or deleted together from the board's Archived items (board-menu.mjs `archivedAct`, #1381).
   * The board is locked first (a Member or Admin changes it), and every card must be of it.
   * @param {Asker} by @param {string} boardId
   * @param {{cards?:unknown,act?:unknown,board?:unknown,list?:unknown,positions?:unknown,label?:unknown,on?:unknown,complete?:unknown,dues?:unknown,request?:unknown}} body
   */
  bulkCards:(by,boardId,body)=>inCompany(by,async db=>{
   if(typeof body.act!=='string'||!acts.includes(body.act)) throw new Refused(400,'actInvalid');
   const act=body.act;
   // A copy selection sent with a request key is made once (#1814): an earlier send of the key answers with its copies.
   // The key is held before any board is locked, as a single copy holds it, so two sends of it never wait on each other's
   // boards.
   const request=act==='copy'?requestOf(body.request):'';
   if(request===null) throw new Refused(400,'requestInvalid');
   if(request) {
    const before=await claimCopyRequest(db,by,request);
    if(before) return {cards:await readCopyRequest(db,by,before),skipped:[],entries:0};
   }
   // To another board, both are locked in their ids' order, as a card's own move locks them (cards.mjs), so a selection
   // and a single card moved between the same two boards never wait on each other.
   const across=(body.act==='move'||body.act==='copy')&&typeof body.board==='string'&&uuid.test(body.board)&&body.board.toLowerCase()!==String(boardId).toLowerCase()?body.board.toLowerCase():null;
   if(across&&across<String(boardId).toLowerCase()) await lockedAway(db,by,across);
   const board=await lockedBoard(db,by,boardId);
   const ids=Array.isArray(body.cards)&&body.cards.every(id=>typeof id==='string'&&uuid.test(id))?body.cards.map(id=>/** @type {string} */(id).toLowerCase()):null;
   if(!ids||!ids.length||new Set(ids).size!==ids.length) throw new Refused(400,'cardsInvalid');
   if(ids.length>largestSelection) throw new Refused(400,'tooManyCards');
   const cards=await db.query('select c.id,c.mirror_of,c.due_at,c.name from plan_board.cards c where c.id=any($1::uuid[]) and c.board_id=$2',[ids,board]);
   if(cards.length!==ids.length) throw new Refused(400,'cardsInvalid');
   const byId=new Map(cards.map(card=>[card.id,card]));
   const ordered=ids.map(id=>byId.get(id));
   /** @type {unknown[]} */
   const done=[];
   /** @type {string[]} */
   const skipped=[];
   /** @type {Array<{id:string,position:number}>} */
   const spreadOut=[];
   const keep=(/** @type {any} */ answer)=>{ if(answer?.spreadOut) spreadOut.push(...answer.spreadOut); done.push(answer); };
   if(act==='move'||act==='copy') {
    const positions=Array.isArray(body.positions)&&body.positions.length===ids.length?body.positions:null;
    if(!positions) throw new Refused(400,'positionInvalid');
    const to=body.board===undefined||body.board===null?board:typeof body.board==='string'&&uuid.test(body.board)?body.board.toLowerCase():null;
    if(!to) throw new Refused(400,'boardInvalid');
    if(to!==board&&!(across&&across<board)) await lockedAway(db,by,to);
    // Once a placement has spread the list out, the positions sent for the cards after it no longer stand where they
    // were meant to: each of those goes right after the card placed before it, so they keep the order selected. The
    // selected cards not yet moved are not in its way, as they leave; the ones copied stay, so a copy goes before them.
    /** @type {string|null} */
    let last=null;
    let spread=false;
    for(const [index,card] of ordered.entries()) {
     if(act==='copy'&&card.mirror_of) { skipped.push(card.id); continue; }
     const position=spread&&last?await rightAfter(db,last,act==='move'?ids.slice(index):[]):positions[index];
     const answer=act==='move'?await changeOne(db,by,card.id,{board:to,list:body.list,position})
      :await copyOne(db,by,card.id,{name:card.name,board:to,list:body.list,position,keep:everything});
     if(/** @type {any} */(answer)?.spreadOut) spread=true;
     last=/** @type {any} */(answer)?.id??card.id;
     keep(answer);
    }
   } else if(act==='label') {
    if(typeof body.on!=='boolean') throw new Refused(400,'onInvalid');
    const [label]=typeof body.label==='string'&&uuid.test(body.label)?await db.query('select id from plan_board.labels where id=$1 and board_id=$2',[body.label.toLowerCase(),board]):[];
    if(!label) throw new Refused(400,'labelInvalid');
    for(const card of ordered) {
     if(card.mirror_of) { skipped.push(card.id); continue; }
     keep(body.on?await labelOn(db,by,card.id,{label:label.id}):await labelOff(db,by,card.id,label.id));
    }
   } else if(act==='complete') {
    if(typeof body.complete!=='boolean') throw new Refused(400,'completeInvalid');
    // Each card's due date as the person saw it, as a card marked alone names it: one that has moved on since (a
    // repeating card already marked, by a write sent again) is left as it is, not marked a second time.
    const dues=body.dues===undefined?null:Array.isArray(body.dues)&&body.dues.length===ids.length&&body.dues.every(due=>due===null||typeof due==='string')?body.dues:undefined;
    if(dues===undefined) throw new Refused(400,'dueInvalid');
    for(const [index,card] of ordered.entries()) {
     if(card.mirror_of) { skipped.push(card.id); continue; }
     const due=dues?dues[index]:card.due_at?iso(card.due_at):undefined;
     keep(await changeOne(db,by,card.id,due===undefined||due===null&&!card.due_at?{complete:body.complete}:{complete:body.complete,due}));
    }
   } else {
    for(const card of ordered) keep(await changeOne(db,by,card.id,{archived:true}));
   }
   if(request) await db.query('update plan_board.copy_requests set cards=$4 where company_id=$1 and person_id=$2 and request_key=$3',
    [by.company,by.person,request,done.map(one=>/** @type {any} */(one).id)]);
   // How many changes this write sent on this board's socket, which the page that made it counts as its own; those on
   // another board a selection went to never come back to it.
   return {cards:done.map(card=>{ const rest={.../** @type {any} */(card)}; delete rest.spreadOut; return rest; }),skipped,entries:db.changes.filter(change=>change.entry.board===board).length,...(spreadOut.length?{spreadOut}:{})};
  }),
});
