import { Refused } from '../refused.mjs';
import { lockedBoard, lockedCard, personReads } from './access.mjs';
import { coverNow, coverSet } from './attachments.mjs';
import { voteOn } from './card-actions.mjs';
import { assignedBack, changeDates, changeOne, memberOff, memberOn } from './cards.mjs';
import { recordActivity } from './activity.mjs';
import { watchOne } from './comments.mjs';
import { labelOff, labelOn } from './labels.mjs';
import { stoodAt, step } from './positions.mjs';
import { aboutCard, iso } from './rows.mjs';
import { dateKinds, repeatable, undoable } from '../public/page/undo-kinds.js';

// Undo (Z), redo (Shift+Z) and repeat (R) (#1391, spec #1365 story 77), read from the activity record. An act is a
// person's entries of one transaction on a board: the same person, board and `at` (the transaction's own time), so a
// selection changed together (#1378) or the dates popover saved at once are one act each. Undo writes the change that
// reverses the person's newest act not undone yet, redo the change that reverses their newest undo not redone yet (a
// new act of theirs ends what is left to redo), and repeat does their newest act again to another Plan card. Each
// writes its change through the same store a person's own change goes through (who may change what, a mirror card's
// limits, the board's lock), so it is an activity entry like any other and reaches everyone on the board as it does;
// an undo's entries are marked `undo` and a redo's `redo`, each naming the act it reverses. Only the acts the page made
// since it was opened are read (`since`, the board's last change as the page first read it): a page reloaded starts
// with nothing to undo, as recorded for this ticket (the pull request names it).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {{id:number,kind:string,stamp:string,list:string|null,card:string|null,before:any,after:any,undo:'undo'|'redo'|null,reverses:number|null}} Row */
/** @typedef {{key:number,undo:'undo'|'redo'|null,entries:Row[]}} Act */

/** How many entries of the person's acts are read at a time, and how many acts tried before there is nothing to undo or redo. */
const entriesPage=500, largestTries=20;

/**
 * The acts of a person's entries, newest first, each whole: the entries are read a page at a time (`page(before)`, those of
 * smaller ids) as long as the caller goes on, and an act that a page's end cuts waits for the rest of it. An act on every card
 * of a long list is one act of more entries than a page.
 * @param {(before:number|null)=>Promise<Row[]>} page @returns {AsyncGenerator<Act>}
 */
export async function* wholeActs(page) {
 /** @type {Act|null} */
 let act=null;
 for(let before=/** @type {number|null} */(null);;) {
  const rows=await page(before);
  for(const row of rows) {
   if(act&&act.entries[0].stamp===row.stamp) { act.entries.push(row); continue; }
   if(act) yield finished(act);
   act={key:row.id,undo:row.undo,entries:[row]};
  }
  const last=rows.at(-1);
  if(!last) break;
  before=last.id;
 }
 if(act) yield finished(act);
}
/** An act with its entries in the order they were written, known by its first. @param {Act} act @returns {Act} */
const finished=act=>{ act.entries.reverse(); return {...act,key:act.entries[0].id}; };

/**
 * The person's own acts on the board since the page opened, newest first: what a rule they made did as them, or an Agent for
 * them (its entry names it), is not their last act, which Z would take back on a card they never touched (#4179). @param {Connection} db @param {Asker} by @param {string} board @param {number} since */
const actsOf=(db,by,board,since)=>wholeActs(before=>db.query(`select a.id,a.kind,a.at::text as stamp,a.list_id as list,a.card_id as card,a.before,a.after,a.undo,a.reverses
  from plan_board.activity a where a.board_id=$1 and a.person_id=$2 and a.rule_id is null and a.agent_id is null and a.id>$3 and ($4::bigint is null or a.id<$4)
  order by a.id desc limit ${entriesPage}`,[board,by.person,since,before]));

/** The dates a card has now, as the dates popover sends them, with some of them given. @param {any} card the card as read locked @param {Record<string,unknown>} given */
const datesWith=(card,given)=>({start:iso(card.start_at),due:iso(card.due_at),repeat:card.repeat,reminder:card.reminder,...given,zone:given.zone??card.repeat_zone??'UTC'});

/**
 * One act's entries written the other way, its newest first: each change made back to its value before. The dates of
 * one card are put back at once, as the popover saved them. An undo finds a moved card's old place between its
 * neighbours, which the move may have spread out (stoodAt, #1838); a redo puts it at the position the undo recorded,
 * which its card left again and no one else has taken.
 * @param {Connection} db @param {Asker} by @param {Row[]} entries @param {'undo'|'redo'} how
 */
async function reverse(db,by,entries,how) {
 /** @type {Map<string,Record<string,unknown>>} */
 const dates=new Map();
 /** What the act left each of those dates as, which each must still be. @type {Map<string,Record<string,unknown>>} */
 const left=new Map();
 for(const entry of [...entries].reverse()) {
  const {kind,card,before,after}=entry;
  if(!card) continue;
  if(kind in dateKinds) {
   const field=dateKinds[/** @type {keyof typeof dateKinds} */(kind)];
   // A repeat goes back to the zone it was set in, and a due date to the card's being done that its change took away.
   left.set(card,{[field]:after?.[field]??null,...left.get(card)});
   dates.set(card,{...dates.get(card),[field]:before?.[field]??null,...before?.zone?{zone:before.zone}:{},...before?.complete?{complete:true}:{}});
   continue;
  }
  switch(kind) {
   // A title, a description, a date, a place or a cover changed by someone since is theirs: it is not written over, and the
   // act is passed over (#4179).
   case 'card.renamed': await unlessChanged(db,card,'name',after.name); await changeOne(db,by,card,{name:before.name}); break;
   case 'card.described': await unlessChanged(db,card,'description',after.description); await changeOne(db,by,card,{description:before.description},{back:true}); break;
   case 'card.moved':
    await unlessMoved(db,by,card,entry.id);
    await changeOne(db,by,card,{...before.board?{board:before.board}:{},list:before.list,position:how==='redo'?before.position:await stoodAt(db,before)});
    if(before.board) await assignedBack(db,by,card,before);
    break;
   // Only an undo's own entry (assignedBack): a redo takes the item's member off again.
   case 'item.member_changed': {
    const locked=await lockedCard(db,by,card);
    // Someone who no longer reads the board is not put back on its items, as a move does not (assignedBack).
    if(before?.member&&!await personReads(db,by.company,locked.board,before.member)) break;
    const [put]=await db.query(`update plan_board.checklist_items i set person_id=$2 from plan_board.checklists k
     where k.id=i.checklist_id and k.card_id=$3 and i.id=$1 and i.person_id is not distinct from $4 returning i.id`,[after.item,before.member,card,after.member]);
    if(put) await recordActivity(db,by,{...aboutCard(locked),kind,before:after,after:before});
    break;
   }
   case 'card.archived': await changeOne(db,by,card,{archived:false}); break;
   case 'card.restored': await changeOne(db,by,card,{archived:true}); break;
   case 'card.template': await changeOne(db,by,card,{template:before.template}); break;
   case 'card.completed': await markComplete(db,by,card,before.complete); break;
   case 'card.repeated': { const locked=await lockedCard(db,by,card); datesStill(locked,{start:after.start,due:after.due}); await changeDates(db,by,locked,datesWith(locked,{start:before.start,due:before.due})); break; }
   case 'card.label_added': await labelOff(db,by,card,after.label); break;
   case 'card.label_removed': await labelOn(db,by,card,{label:before.label}); break;
   case 'card.member_added': await memberOff(db,by,card,after.person); break;
   case 'card.member_removed': {
    // Someone who no longer reads the board is not put back on its card: the entry is passed over, as in assignedBack.
    const locked=await lockedCard(db,by,card);
    if(await personReads(db,by.company,locked.board,before.person)) await memberOn(db,by,card,{person:before.person},{back:true});
    break;
   }
   case 'card.voted': await voteOn(db,by,card,false); break;
   case 'card.unvoted': await voteOn(db,by,card,true); break;
   case 'card.watched': case 'card.unwatched': await watchOne(db,by,card,{watching:before.watching}); break;
   case 'card.cover_changed': {
    // A cover of an image deleted since cannot be put back: the act is passed over.
    if(before?.cover?.attachment&&!(await db.query('select 1 from plan_board.attachments where id=$1',[before.cover.attachment])).length) throw new Refused(409,'cannotUndo');
    const locked=await lockedCard(db,by,card);
    if(coverKey(coverNow(locked))!==coverKey(after?.cover)) throw new Refused(409,'cannotUndo');
    await coverSet(db,by,locked,before.cover);
    break;
   }
   default: throw new Refused(400,'cannotUndo');
  }
 }
 for(const [card,{complete,...given}] of dates) {
  const locked=await lockedCard(db,by,card);
  datesStill(locked,left.get(card)??{});
  await changeDates(db,by,locked,datesWith(locked,given));
  if(complete) await markComplete(db,by,card,true);
 }
}

/** Refused when the card's title or description is no longer what the act made it. @param {Connection} db @param {string} card @param {'name'|'description'} field @param {unknown} value */
async function unlessChanged(db,card,field,value) {
 const [found]=await db.query(`select ${field} as value from plan_board.cards where id=$1`,[card]);
 if(found&&found.value!==value) throw new Refused(409,'cannotUndo');
}

/** Refused when one of a card's dates is no longer what the act made it. @param {any} card the card as read locked @param {Record<string,unknown>} left */
function datesStill(card,left) {
 const now=/** @type {Record<string,unknown>} */({start:iso(card.start_at),due:iso(card.due_at),repeat:card.repeat,reminder:card.reminder});
 if(Object.entries(left).some(([field,value])=>now[field]!==(value??null))) throw new Refused(409,'cannotUndo');
}
/** Refused when someone else, or a rule or an Agent, moved the card after the move `since`. @param {Connection} db @param {Asker} by @param {string} card @param {number} since */
async function unlessMoved(db,by,card,since) {
 const [later]=await db.query(`select 1 from plan_board.activity where card_id=$1 and kind='card.moved' and id>$2
  and (person_id<>$3 or rule_id is not null or agent_id is not null) limit 1`,[card,since,by.person]);
 if(later) throw new Refused(409,'cannotUndo');
}
/** A cover as text that is the same whenever the cover is. @param {any} cover */
const coverKey=cover=>cover?JSON.stringify([cover.attachment??null,cover.colour??null,cover.photo?.id??null,cover.size??null]):null;

/** A card marked complete or not, naming the due date it has now. @param {Connection} db @param {Asker} by @param {string} card @param {boolean} complete */
async function markComplete(db,by,card,complete) {
 const [found]=await db.query('select due_at from plan_board.cards where id=$1',[card]);
 await changeOne(db,by,card,found?.due_at?{complete,due:iso(found.due_at)}:{complete});
}

/**
 * One act done again to another Plan card of the board: the changes it made to its first card, made to this one. A
 * move goes to the end of the same list of this board; a cover of a colour is repeated, one of another card's image is not.
 * @param {Connection} db @param {Asker} by @param {string} board @param {Row[]} entries @param {string} target
 */
async function repeatOn(db,by,board,entries,target) {
 const first=entries.find(entry=>entry.card)?.card;
 /** @type {Record<string,unknown>} */
 const dates={};
 /** @type {string|undefined} the zone the repeat was set in, as its entry recorded it */
 let zone;
 for(const {kind,card,before,after} of entries) {
  if(card!==first) continue;
  if(kind in dateKinds) { const field=dateKinds[/** @type {keyof typeof dateKinds} */(kind)]; dates[field]=after?.[field]??null; zone??=after?.zone; continue; }
  switch(kind) {
   case 'card.moved': {
    if(after.board&&after.board!==board) break;
    const [end]=await db.query('select max(position) as at from plan_board.cards where list_id=$1 and archived_at is null and id<>$2',[after.list,target]);
    const [now]=await db.query('select list_id as list,position from plan_board.cards where id=$1',[target]);
    // Already the last card of that list, it is nothing to repeat.
    if(now?.list!==after.list||(end?.at!==null&&end?.at!==undefined&&now.position<end.at)) await changeOne(db,by,target,{list:after.list,position:end?.at===null||end?.at===undefined?2**47:end.at+step});
    break;
   }
   case 'card.archived': await changeOne(db,by,target,{archived:true}); break;
   case 'card.template': await changeOne(db,by,target,{template:after.template}); break;
   case 'card.completed': await markComplete(db,by,target,after.complete); break;
   case 'card.label_added': await labelOn(db,by,target,{label:after.label}); break;
   case 'card.label_removed': await labelOff(db,by,target,before.label); break;
   case 'card.member_added': await memberOn(db,by,target,{person:after.person}); break;
   case 'card.member_removed': await memberOff(db,by,target,before.person); break;
   case 'card.voted': await voteOn(db,by,target,true); break;
   case 'card.unvoted': await voteOn(db,by,target,false); break;
   case 'card.watched': case 'card.unwatched': await watchOne(db,by,target,{watching:after.watching}); break;
   case 'card.cover_changed': if(!after.cover?.attachment) await coverSet(db,by,await lockedCard(db,by,target),after.cover); break;
   default: break;
  }
 }
 if(Object.keys(dates).length) {
  const locked=await lockedCard(db,by,target);
  // A repeat goes on the target in the zone it was set in, as its entry recorded it, not the target's own; an entry
  // made before the zone was recorded takes the one the card it was set on has now.
  const [source]=dates.repeat&&!zone?await db.query('select repeat_zone as zone from plan_board.cards where id=$1',[first]):[];
  zone??=source?.zone;
  await changeDates(db,by,locked,datesWith(locked,{...dates,...zone?{zone}:{}}));
 }
}

/**
 * One try in a savepoint: what it wrote is kept when it wrote something, and taken back when it wrote nothing or was
 * refused (the card is gone, its list archived, the board's voting off), so the next act is tried.
 * @param {Connection} db @param {() => Promise<unknown>} work @returns {Promise<import('./frame.mjs').Change[]|null>}
 */
async function tried(db,work) {
 const mark=db.changes.length, noted=db.notes.length, turns=new Set(db.turns.keys());
 await db.query('savepoint undo_try');
 try {
  await work();
  const made=db.changes.slice(mark);
  if(made.length) { await db.query('release savepoint undo_try'); return made; }
 } catch(error) { if(!(error instanceof Refused)) throw error; }
 await db.query('rollback to savepoint undo_try');
 db.changes.length=mark;
 // The notifications it made are rolled back with it (#1377).
 db.notes.length=noted;
 // A board the try locked is unlocked by the rollback: its place in the board's line goes too, so a change made on it
 // meanwhile is not sent after this transaction's.
 for(const board of db.turns.keys()) if(!turns.has(board)) db.gaveBack(board);
 return null;
}

/** An undo's or a redo's entries marked so, naming the act they reverse. @param {Connection} db @param {import('./frame.mjs').Change[]} made @param {'undo'|'redo'} undo @param {number} key */
async function mark(db,made,undo,key) {
 await db.query('update plan_board.activity set undo=$2,reverses=$3 where id=any($1::bigint[])',[made.map(change=>change.entry.id),undo,key]);
 for(const change of made) Object.assign(change.entry,{undo,reverses:key});
}

/** The board's last change the page read it at; nothing before it is undone, redone or repeated. @param {unknown} since */
const sinceOf=since=>{ if(!Number.isSafeInteger(since)||/** @type {number} */(since)<0) throw new Refused(400,'sinceInvalid'); return /** @type {number} */(since); };

/** @param {StoreFrame} frame */
export const undoStore=({inCompany})=>({
  /**
   * Z: the person's newest act on the board since `since` that is not undone yet, and is all of kinds undone, written
   * the other way. An act that can no longer be undone is passed over for the one before it. Nothing to undo is refused.
   * @param {Asker} by @param {string} boardId @param {{since?:unknown}} body
   */
  undo:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId);
   // What an undo or a redo reversed is older than it is, so it is known before its act is read.
   const reversed=new Set();
   let tries=0;
   for await(const act of actsOf(db,by,board,sinceOf(body.since))) {
    for(const entry of act.entries) reversed.add(entry.reverses);
    // A redo of a move between boards also takes its checklist items' members off again (item.member_changed), which is
    // undone with it; a person's own change to an item is not.
    if(act.undo==='undo'||reversed.has(act.key)||!act.entries.every(entry=>undoable.includes(entry.kind)||(act.undo==='redo'&&entry.kind==='item.member_changed'))) continue;
    if(++tries>largestTries) break;
    const made=await tried(db,()=>reverse(db,by,act.entries,'undo'));
    if(made) { await mark(db,made,'undo',act.key); return {act:'undo',entries:made.filter(change=>change.entry.board===board).length}; }
   }
   throw new Refused(409,'nothingToUndo');
  }),
  /**
   * Shift+Z: the person's newest undo on the board that is not redone yet, written the other way, so the act it undid
   * is made again. An act of theirs made after it (not an undo or a redo) leaves nothing to redo.
   * @param {Asker} by @param {string} boardId @param {{since?:unknown}} body
   */
  redo:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId);
   // What an undo or a redo reversed is older than it is, so it is known before its act is read.
   const reversed=new Set();
   let tries=0;
   for await(const act of actsOf(db,by,board,sinceOf(body.since))) {
    for(const entry of act.entries) reversed.add(entry.reverses);
    // Any new act of theirs ends what is left to redo, of a kind undone or not.
    if(act.undo===null) break;
    if(act.undo==='redo'||reversed.has(act.key)) continue;
    if(++tries>largestTries) break;
    const made=await tried(db,()=>reverse(db,by,act.entries,'redo'));
    if(made) { await mark(db,made,'redo',act.key); return {act:'redo',entries:made.filter(change=>change.entry.board===board).length}; }
   }
   throw new Refused(409,'nothingToRedo');
  }),
  /**
   * R: the person's newest act on the board (not an undo) of kinds repeated, done again to the Plan card named.
   * @param {Asker} by @param {string} boardId @param {{since?:unknown,card?:unknown}} body
   */
  repeat:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId);
   const target=await lockedCard(db,by,typeof body.card==='string'?body.card:'');
   if(target.board!==board) throw new Refused(400,'cardInvalid');
   // Their newest act that is not an undo: one of a kind that is not repeated (a rename), or that gives this card
   // nothing new (it has the label already), is nothing to repeat, never an older act in its place.
   /** @type {Act|undefined} */
   let act;
   for await(const one of actsOf(db,by,board,sinceOf(body.since))) if(one.undo!=='undo') { act=one; break; }
   const made=act?.entries.some(entry=>repeatable.includes(entry.kind))&&await tried(db,()=>repeatOn(db,by,board,/** @type {Act} */(act).entries,target.id));
   if(made) return {act:'repeat',entries:made.filter(change=>change.entry.board===board).length};
   throw new Refused(409,'nothingToRepeat');
  }),
});
