import { mentionsIn } from '../comments.mjs';
import { guest, uuid } from '../contract.mjs';
import { withdrawMovedActs } from './acts.mjs';
import { isZone, nextDue, reminders, repeatFrom, repeats, startAlongside } from '../dates.mjs';
import { Refused } from '../refused.mjs';
import { agentOn, askedElsewhere, idOf, lockedBoard, lockedCard, lockedList, mayChoose, notFound, personReads, readsBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { labelsThere, notErasing } from './copies.mjs';
import { labelOn } from './labels.mjs';
import { neighbours, origin, positionOf, spreadAfter, step } from './positions.mjs';
import { aboutCard, cardColumns, cardRead, dateOf, iso, linked, nameOf, sameDate, locationColumns } from './rows.mjs';
import { refuseOff } from './features.mjs';
import { locationOf } from './map.mjs';
import { linksChecked } from './mention-links.mjs';

// A list's Plan cards (#1368, #1372, #1374, #1379, #1701): adding one, every change of an open card (its name, place,
// dates, description, cover, completion, archive and template), and its members.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * A card's description as a person wrote it (#1373): Markdown kept exactly as written, its line ends as \n, at most 16384
 * characters; one of nothing but spaces is no description, ''. @param {unknown} value
 */
function descriptionOf(value) {
 if(typeof value!=='string') throw new Refused(400,'descriptionInvalid');
 const description=value.replace(/\r\n?/g,'\n');
 if(!description.trim()) return '';
 if([...description].length>16384) throw new Refused(400,'descriptionTooLong');
 return description;
}

/**
 * A Plan card's dates as the dates popover saves them (#1372): start, due (with its time), repeat and reminder, all four
 * at once, each one that changed its own activity entry. A repeating rule, a reminder or a done due date needs a due
 * date, and the start is not after the due; a repeating rule keeps the time zone it was set in. A changed due date is
 * no longer done. A change made from the due date the person saw (`seen`) changes nothing when the card's due date is
 * no longer that (#1881): it was made for an occurrence a completion has moved on from, and the caller answers the card
 * as it is now. `seen` left out is a change read from the card locked in this transaction, which cannot have moved.
 * @param {Connection} db @param {Asker} by @param {any} card the card as read locked @param {unknown} dates @param {Date|null} [seen]
 */
export async function changeDates(db,by,card,dates,seen) {
 if(!dates||typeof dates!=='object'||Array.isArray(dates)) throw new Refused(400,'datesInvalid');
 const asked=/** @type {Record<string,unknown>} */(dates);
 for(const field of ['start','due','repeat','reminder']) if(!(field in asked)) throw new Refused(400,'datesInvalid');
 const start=dateOf(asked.start,'startInvalid'), due=dateOf(asked.due,'dueInvalid');
 const repeat=asked.repeat===null?null:repeats.includes(/** @type {string} */(asked.repeat))?/** @type {string} */(asked.repeat):(()=>{ throw new Refused(400,'repeatInvalid'); })();
 const reminder=asked.reminder===null?null:reminders.includes(/** @type {number} */(asked.reminder))?/** @type {number} */(asked.reminder):(()=>{ throw new Refused(400,'reminderInvalid'); })();
 if(!due&&(repeat||reminder!==null)) throw new Refused(400,'dueMissing');
 if(start&&due&&start>due) throw new Refused(400,'startAfterDue');
 // A repeat keeps the zone it was set in while it stays as it is: saving the dates from a browser elsewhere moves no
 // later due date to that browser's clock. A repeat set or changed takes the zone it is set in now.
 const kept=repeat!==null&&repeat===card.repeat&&card.repeat_zone;
 if(repeat&&!kept&&!isZone(asked.zone)) throw new Refused(400,'zoneInvalid');
 const zone=repeat?(kept?card.repeat_zone:/** @type {string} */(asked.zone)):null;
 // A change for an occurrence the card no longer has is ignored whole, as a completion for one is (changeOne).
 if(seen!==undefined&&!sameDate(seen,card.due_at)) return;
 const about=aboutCard(card);
 /** @type {Array<[string,string,unknown,unknown]>} each change's activity kind, field, value before and after */
 const changed=[];
 if(!sameDate(start,card.start_at)) changed.push(['card.start_changed','start',iso(card.start_at),iso(start)]);
 if(!sameDate(due,card.due_at)) changed.push(['card.due_changed','due',iso(card.due_at),iso(due)]);
 if(repeat!==card.repeat) changed.push(['card.repeat_changed','repeat',card.repeat,repeat]);
 if(reminder!==card.reminder) changed.push(['card.reminder_changed','reminder',card.reminder,reminder]);
 if(!changed.length&&zone===card.repeat_zone) return;
 // What the repeat counts from (dates.mjs repeatFrom): as it was while neither it nor the due date changes.
 const from=!repeat?null:kept&&sameDate(due,card.due_at)?card.repeat_from??null:repeatFrom(/** @type {Date} */(due),repeat,/** @type {string} */(zone),kept?card.repeat_from:null);
 const complete=sameDate(due,card.due_at)&&card.complete;
 await db.query('update plan_board.cards set start_at=$2,due_at=$3,repeat=$4,repeat_zone=$5,reminder=$6,complete=$7,repeat_from=$8 where id=$1',[card.id,start,due,repeat,zone,reminder,complete,from]);
 // A reminder set nearer to the due date than one that came already is still to come (#4192): the one that came is let go,
 // as each due date is reminded of once (store/reminders.mjs). One set further away changes nothing: its time has passed.
 if(due&&reminder!==null&&reminder!==card.reminder) await db.query('delete from plan_board.reminders where card_id=$1 and due_at=$2 and reminder>$3',[card.id,due,reminder]);
 for(const [kind,field,before,after] of changed) {
  // What undo needs to put back (#1391): the zone a repeat was set in, and a card's being done that a new due date
  // took away; and the zone a repeat is set in, which repeat (R) gives another card.
  const extra=kind==='card.repeat_changed'?{zone:card.repeat_zone}:kind==='card.due_changed'&&card.complete&&!complete?{complete:true}:{};
  const was=before===null&&!Object.values(extra).some(value=>value!==null)?null:{[field]:before,...extra};
  await recordActivity(db,by,{...about,kind,before:was,after:after===null?null:{[field]:after,...kind==='card.repeat_changed'?{zone}:{}}});
 }
}

/**
 * One change to a Plan card (#1368, #1372), each its own activity entry, and a change to what it already is writes
 * nothing:
 * - `{list?, position}`: moved to a position in its own list or in another open list of its board;
 * - `{name}`: its title;
 * - `{description, opened}`: its description (#1373), the Markdown as the person wrote it, one entry with before and after;
 *   `opened` the text the writer opened, refused 409 descriptionChanged with the card's text when that is newer (#3421);
 * - `{dates:{start, due, repeat, reminder, zone}, due?}`: its dates as the dates popover saves them, all four at once,
 *   each one that changed an entry (null takes one off); a repeating rule needs the time zone it was set in. `due`
 *   names the due date the person saw, as a mark does: a change made from a due date the card no longer has (a
 *   repeating card a completion has moved on from) changes nothing, and the answer is the card as it is now (#1881).
 * - `{complete, due}`: its due date marked done or not, naming the due date the person saw. A repeating card marked
 *   done is not left done: its due date (and its start, by as many days) moves to the next one, written as `card.repeated`.
 *   A mark sent for a due date the card no longer has (two people marking one occurrence, or a retry after a lost
 *   answer) changes nothing, so no occurrence is skipped.
 * - `{complete}` with no `due` (or `due` null), for a card with no due date (#1378): the card itself marked complete or
 *   not, as its front's checkbox does; one marked so that has since been given a due date is not changed.
 * A card in an archived list is out of the board, and is not changed. In the transaction given: a bulk act (#1378)
 * changes each card of its selection in one.
 * `onBoard`, the board the page showed the card on: a card on another board now is refused 409 cardMoved (#1674), a move
 * to another board too (#3074). `back`, an undo's, puts back what the card held.
 * @param {Connection} db @param {Asker} by @param {string} cardId @param {{list?:unknown,position?:unknown,name?:unknown,dates?:unknown,complete?:unknown,due?:unknown,description?:unknown,onBoard?:unknown}} body @param {{back?:boolean}} [how]
 */
export async function changeOne(db,by,cardId,body,{back=false}={}) {
 const asked=['position','name','dates','complete','description','archived','template'].filter(field=>body[/** @type {'name'} */(field)]!==undefined);
 if(body.opened!==undefined&&body.description===undefined) throw new Refused(400,'oneChange');
 const [field]=asked;
 // A move to another board (#1379) locks both boards, always in the same order, as a list's move does; a board to move
 // to that the person does not read is no board they may name. A move naming the board the card is on locks that board.
 const to=body.board===undefined||body.board===null?null:typeof body.board==='string'&&uuid.test(body.board)?body.board.toLowerCase():undefined;
 const archived=field==='archived'?'any':false;
 let card;
 if(to) {
  const [found]=await db.query('select c.board_id as board from plan_board.cards c where c.id=$1 and c.company_id=$2',[idOf(cardId),by.company]);
  if(!found) throw notFound();
  // Made from the board the page showed the card on (#3074), as every other change is (#1674): a card moved to another
  // board since is moved from nowhere the person saw it, and none of its boards is locked.
  if(askedElsewhere(body.onBoard,found.board)) throw new Refused(409,'cardMoved');
  if(to!==found.board) {
   for(const one of [found.board,to].sort()) {
    try { await lockedBoard(db,by,one); }
    catch(error) { throw one===to&&error instanceof Refused&&error.status===404?new Refused(400,'boardInvalid'):error; }
   }
  } else await lockedBoard(db,by,found.board);
  // Moved to another board by someone else between the read above and the lock: the page reads the board again (#1769).
  card=await lockedCard(db,by,cardId,{board:found.board,archived});
 }
 // Saved from the board the page showed it on, when it names one (#1674): a card on another board now is not written there.
 card??=await lockedCard(db,by,cardId,{archived,onBoard:body.onBoard});
 if(asked.length!==1||((body.list!==undefined||body.board!==undefined)&&field!=='position')||(body.due!==undefined&&field!=='complete'&&field!=='dates')) throw new Refused(400,'oneChange');
 if(to===undefined) throw new Refused(400,'boardInvalid');
 // A mirror card shows another card: its name, dates, description and template are that card's, never its own.
 if(card.mirror_of&&['name','dates','complete','description','template'].includes(field)) throw new Refused(400,'mirrorCard');
 const about=aboutCard(card);
 if(body.archived!==undefined) {
  if(typeof body.archived!=='boolean') throw new Refused(400,'archivedInvalid');
  if(body.archived!==Boolean(card.archived_at)) {
   await db.query(`update plan_board.cards set archived_at=${body.archived?'now()':'null'} where id=$1`,[card.id]);
   const change=await recordActivity(db,by,{...about,kind:body.archived?'card.archived':'card.restored',before:{archived:!body.archived},after:{archived:body.archived}});
   // Back at the place it left, where another card may stand since: one added at the list's end after its last was archived (#4263).
   const spreadOut=body.archived?null:await spreadAfter(db,change,'cards',card.list);
   if(spreadOut) return {...await cardRead(db,card.id),spreadOut};
  }
  return cardRead(db,card.id);
 }
 if(body.template!==undefined) {
  if(typeof body.template!=='boolean') throw new Refused(400,'templateInvalid');
  if(body.template!==card.template) {
   await db.query('update plan_board.cards set template=$2 where id=$1',[card.id,body.template]);
   await recordActivity(db,by,{...about,kind:'card.template',before:{template:card.template},after:{template:body.template}});
  }
  return cardRead(db,card.id);
 }
 if(body.name!==undefined) {
  const name=nameOf(body.name,16384);
  if(name!==card.name) {
   await db.query('update plan_board.cards set name=$2 where id=$1',[card.id,name]);
   await recordActivity(db,by,{...about,kind:'card.renamed',before:{name:card.name},after:{name}});
  }
  // Renamed to a board's address, it links to that board (#1378).
  return (await linked(db,by,[await cardRead(db,card.id)]))[0];
 }
 if(body.dates!==undefined) {
  const seen=body.due===undefined?undefined:dateOf(body.due,'dueInvalid');
  await changeDates(db,by,card,body.dates,seen);
  return cardRead(db,card.id);
 }
 if(body.description!==undefined) {
  // Nobody overwrites a description unseen (#3421, ADR 0068 item 7): a save names the text it opened, as the Add-on last
  // answered it, and one over a newer text is refused with that text. The person's or Agent's own is theirs to apply again.
  if(body.opened!==undefined&&(typeof body.opened!=='string'||body.opened.replace(/\r\n?/g,'\n')!==card.description))
   throw new Refused(409,'descriptionChanged',{description:card.description});
  // A Plan card or a board it mentions (#2455) is one the writer reads, kept without its title.
  const description=await linksChecked(db,by,descriptionOf(body.description),card.description);
  // A Guest newly mentions one of the board's members alone, the people their @ list offers (#4452).
  if(by.role===guest&&!back) {
   const was=mentionsIn(card.description);
   for(const person of mentionsIn(description)) if(!was.includes(person)&&!await mayChoose(db,by,card.board,person)) throw new Refused(400,'mentionInvalid');
  }
  if(description!==card.description) {
   await db.query('update plan_board.cards set description=$2 where id=$1',[card.id,description]);
   await recordActivity(db,by,{...about,kind:'card.described',before:{description:card.description},after:{description}});
  }
  return cardRead(db,card.id);
 }
 if(body.complete!==undefined) {
  if(typeof body.complete!=='boolean') throw new Refused(400,'completeInvalid');
  // The due date the person saw, or none on a card with no due date (#1378): a mark for a due date the card no longer
  // has, or for none on a card since given one, changes nothing. A card with a due date is marked naming it.
  if(card.due_at&&body.due===undefined) throw new Refused(400,'dueInvalid');
  const seen=body.due===undefined?null:dateOf(body.due,'dueInvalid');
  if(body.complete===card.complete||!sameDate(seen,card.due_at)) return cardRead(db,card.id);
  if(body.complete&&card.repeat) {
   const due=nextDue(card.due_at,card.repeat,card.repeat_zone,card.repeat_from);
   const start=card.start_at?startAlongside(card.start_at,card.due_at,due,card.repeat_zone):null;
   await db.query('update plan_board.cards set due_at=$2,start_at=$3,repeat_from=coalesce(repeat_from,$4) where id=$1',[card.id,due,start,card.due_at]);
   await recordActivity(db,by,{...about,kind:'card.repeated',before:{start:iso(card.start_at),due:iso(card.due_at)},after:{start:iso(start),due:iso(due),repeat:card.repeat}});
  } else {
   await db.query('update plan_board.cards set complete=$2 where id=$1',[card.id,body.complete]);
   await recordActivity(db,by,{...about,kind:'card.completed',before:{complete:card.complete},after:{complete:body.complete}});
  }
  return cardRead(db,card.id);
 }
 const position=positionOf(body.position);
 const board=to??card.board;
 const target=body.list===undefined&&board===card.board?card.list:typeof body.list==='string'&&uuid.test(body.list)?body.list.toLowerCase():(()=>{ throw new Refused(400,'listInvalid'); })();
 const [list]=await db.query('select id from plan_board.lists where id=$1 and board_id=$2 and archived_at is null',[target,board]);
 if(!list) throw new Refused(400,'listInvalid');
 /** @type {Array<{id:string,position:number}>|null} */
 let spreadOut=null;
 if(board!==card.board) {
  await notErasing(db,card.board,board);
  // To another board of the Company (#1379): with its dates, reminders, votes and checklists; its members who read that board stay
  // on it, and each of its labels becomes the one of the same name and colour there. Its number is the next of that
  // board's. Both boards' activity tells of the move.
  const labelled=await db.query(`delete from plan_board.card_labels x where x.card_id=$1
   returning x.card_id as card,x.label_id as label`,[card.id]);
  const gone=await db.query(`delete from plan_board.card_members m where m.card_id=$1 and not exists(select 1 from plan_board.people p
   where p.person_id=m.person_id and p.company_id=$3 and ${readsBoard}) and not ${agentOn('$2::uuid','m.person_id','$3::uuid')} returning m.person_id as person`,[card.id,board,by.company]);
  // Its checklists come with it (#1374); an item's member who does not read that board is taken off the item.
  const unassigned=await db.query(`update plan_board.checklist_items i set person_id=null from plan_board.checklists k,plan_board.checklist_items was
   where was.id=i.id and k.id=i.checklist_id and k.card_id=$1 and i.person_id is not null
   and not exists(select 1 from plan_board.people p where p.person_id=i.person_id and p.company_id=$3 and ${readsBoard})
   and not ${agentOn('$2::uuid','i.person_id','$3::uuid')}
   returning i.id as item,was.person_id as person`,[card.id,board,by.company]);
  // Its acts withdrawn before it moves: a Run that ended first keeps its offer, one that ends after offers nothing.
  if(board!==card.board) await withdrawMovedActs(db,{card:card.id});
  await db.query('update plan_board.cards set board_id=$2,list_id=$3,position=$4 where id=$1',[card.id,board,target,position]);
  await labelsThere(db,by,board,labelled);
  // Who was taken off it and its items is kept with the move, so undoing it puts back those who read this board (#1391).
  const taken=gone.length||unassigned.length?{members:gone.map(one=>one.person),items:unassigned}:{};
  const moved={before:{board:card.board,list:card.list,position:card.position,...taken},after:{board,list:target,position}};
  await recordActivity(db,by,{...about,kind:'card.moved',...moved});
  const change=await recordActivity(db,by,{board,list:target,card:card.id,kind:'card.moved',...moved});
  spreadOut=await spreadAfter(db,change,'cards',target);
 } else if(target!==card.list||position!==card.position) {
  // The cards it stood between go with what the move records, so its undo finds the place again after this move spreads
  // the list out (#1838).
  const around=await neighbours(db,card.list,card.id);
  await db.query('update plan_board.cards set list_id=$2,position=$3 where id=$1',[card.id,target,position]);
  const change=await recordActivity(db,by,{board:card.board,list:target,card:card.id,kind:'card.moved',before:{list:card.list,position:card.position,...around},after:{list:target,position}});
  spreadOut=await spreadAfter(db,change,'cards',target);
 }
 const moved=await cardRead(db,card.id);
 return spreadOut?{...moved,spreadOut}:moved;
}

/**
 * A new Plan card in an open list: at its end (the default), at its top, or at the position between two of its cards
 * that the composer below a card sends. Added on a day of the Calendar view (#1387), with its due date (`due`, an
 * instant with its offset), written in the card's one entry as a card made from a checklist item's is. In the transaction
 * it is given (addCard, below): a card emailed into a board (#1396) is made and given its description in one, and its
 * activity says it was emailed (`emailed`); an AI act's card the person adds (#1385) is made in the transaction that
 * decides it.
 * @param {Connection} db @param {Asker} by @param {string} listId @param {{name?:unknown,at?:unknown,position?:unknown,due?:unknown}} body
 * @param {{emailed?:boolean,onBoard?:string}} [how] `onBoard`: the board the list must still be on once it is locked (a report, #1393)
 */
export async function addOne(db,by,listId,body,{emailed=false,onBoard}={}) {
 const list=await lockedList(db,by,listId,onBoard);
 if(list.archivedAt) throw notFound();
 const name=nameOf(body.name,16384);
 if(body.at!==undefined&&body.at!=='top'&&body.at!=='end') throw new Refused(400,'atInvalid');
 if(body.at!==undefined&&body.position!==undefined) throw new Refused(400,'oneChange');
 const [{first,last}]=await db.query('select min(position) as first,max(position) as last from plan_board.cards where list_id=$1 and archived_at is null',[list.id]);
 const due=body.due===undefined?null:dateOf(body.due,'dueInvalid');
 const location=body.location===undefined?null:locationOf(body.location);
 if(location) await refuseOff(db,list.board,'map');
 const position=body.position!==undefined?positionOf(body.position):first===null?origin:body.at==='top'?first/2:last+step;
 const [card]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,due_at,${locationColumns},created_by)
  values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning ${cardColumns}`,[by.company,list.board,list.id,name,position,due,location?.name??null,location?.address??null,location?.lat??null,location?.lng??null,by.person]);
 const change=await recordActivity(db,by,{board:list.board,list:list.id,card:card.id,kind:'card.created',after:{name,list:list.id,position,...(due&&{due:iso(due)}),...(location&&{location}),...emailed?{emailed:true}:{}}});
 const spreadOut=await spreadAfter(db,change,'cards',list.id);
 // A link to a board comes with that board as the person may see it (#1378).
 if(!spreadOut) return (await linked(db,by,[card]))[0];
 const [made]=await linked(db,by,await db.query(`select ${cardColumns} from plan_board.cards c where c.id=$1`,[card.id]));
 return {...made,spreadOut};
}

/**
 * Undoing a move to another board (#1391): the members and checklist items' members the move took off the card, put
 * back where they read its board again; one who no longer does stays off. @param {Connection} db @param {Asker} by
 * @param {string} cardId @param {{members?:string[],items?:Array<{item:string,person:string}>}} taken
 */
export async function assignedBack(db,by,cardId,{members=[],items=[]}) {
 const card=await lockedCard(db,by,cardId);
 for(const person of members) if(await personReads(db,by.company,card.board,person)) await memberOn(db,by,card.id,{person},{back:true});
 for(const {item,person} of items) {
  if(!await personReads(db,by.company,card.board,person)) continue;
  const [put]=await db.query(`update plan_board.checklist_items i set person_id=$2 from plan_board.checklists k
   where k.id=i.checklist_id and k.card_id=$3 and i.id=$1 and i.person_id is null returning i.id`,[item,person,card.id]);
  if(put) await recordActivity(db,by,{...aboutCard(card),kind:'item.member_changed',before:{item,member:null},after:{item,member:person}});
 }
}

/**
 * A person made a member of a Plan card (#1372), in the transaction given (undo and repeat, #1391): one of the people of
 * the Company the board is in, and by a Guest one of the board's members (#4452, mayChoose). Already a member, nothing is
 * written. `back` puts back someone an act took off the card (its undo), whoever undoes it: they were on it.
 * @param {Connection} db @param {Asker} by @param {string} cardId @param {{person?:unknown}} body @param {{back?:boolean}} [how]
 */
export async function memberOn(db,by,cardId,body,{back=false}={}) {
 const card=await lockedCard(db,by,cardId);
 if(card.mirror_of) throw new Refused(400,'mirrorCard');
 if(typeof body.person!=='string'||!uuid.test(body.person)) throw new Refused(400,'personInvalid');
 const person=body.person.toLowerCase();
 // One who reads the board (#1370): a private board's cards are for its own people.
 if(!await (back?personReads(db,by.company,card.board,person):mayChoose(db,by,card.board,person))) throw new Refused(400,'personInvalid');
 const added=await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) values ($1,$2,$3,$4,$5)
  on conflict do nothing returning person_id`,[by.company,card.board,card.id,person,by.person]);
 if(added.length) await recordActivity(db,by,{...aboutCard(card),kind:'card.member_added',after:{person}});
 return cardRead(db,card.id);
}

/** A person taken off a Plan card, in the transaction given. Not on it, nothing is written. @param {Connection} db @param {Asker} by @param {string} cardId @param {string} person */
export async function memberOff(db,by,cardId,person) {
 const card=await lockedCard(db,by,cardId);
 if(card.mirror_of) throw new Refused(400,'mirrorCard');
 const gone=await db.query('delete from plan_board.card_members where card_id=$1 and person_id=$2 returning person_id',[card.id,idOf(person)]);
 if(gone.length) await recordActivity(db,by,{...aboutCard(card),kind:'card.member_removed',before:{person:gone[0].person_id}});
 return cardRead(db,card.id);
}

/** The people or labels a new card is made with, each once: an array of at most 50 ids, or none. @param {unknown} value @param {string} code its refusal's */
function namedOn(value,code) {
 if(value===undefined) return [];
 if(!Array.isArray(value)||value.length>50||value.some(id=>typeof id!=='string'||!uuid.test(id))) throw new Refused(400,code);
 return [...new Set(value.map(id=>id.toLowerCase()))];
}

/** @param {StoreFrame} frame */
export const cardsStore=({inCompany})=>({

  /**
   * A new Plan card in an open list (addOne, above), in a transaction of its own; added on the board's Map view
   * (#1389), with its location (store/map.mjs), while the board has the Map on; with the people and labels its title named
   * in the composer (#5153), each put on it as one pressed on the open card is; and with the description of an answer
   * pasted as a card (#5164).
   * @param {Asker} by @param {string} listId @param {{name?:unknown,at?:unknown,position?:unknown,due?:unknown,location?:unknown,members?:unknown,labels?:unknown,description?:unknown}} body
   */
  addCard:(by,listId,body)=>inCompany(by,async db=>{
   const people=namedOn(body.members,'personInvalid'), labels=namedOn(body.labels,'labelInvalid');
   const made=await addOne(db,by,listId,body);
   if(!people.length&&!labels.length&&!body.description) return made;
   for(const person of people) await memberOn(db,by,made.id,{person});
   for(const label of labels) await labelOn(db,by,made.id,{label});
   if(body.description) await changeOne(db,by,made.id,{description:body.description});
   // Each is a change of its own on the board, beside the card's (the page counts them, page/board.js write).
   return {...await cardRead(db,made.id),...(made.spreadOut&&{spreadOut:made.spreadOut}),entries:1+people.length+labels.length+(body.description?1:0)};
  }),

  /**
   * One change to a Plan card (changeOne, above), in a transaction of its own.
   * @param {Asker} by @param {string} cardId @param {{list?:unknown,position?:unknown,name?:unknown,dates?:unknown,complete?:unknown,due?:unknown,description?:unknown}} body
   */
  changeCard:(by,cardId,body)=>inCompany(by,db=>changeOne(db,by,cardId,body)),

  /**
   * A person made a member of a Plan card (#1372): one of the people of the Company the board is in. Already a member,
   * nothing is written.
   * @param {Asker} by @param {string} cardId @param {{person?:unknown}} body
   */
  addCardMember:(by,cardId,body)=>inCompany(by,db=>memberOn(db,by,cardId,body)),
  /** A member taken off a Plan card. Not a member, nothing is written. @param {Asker} by @param {string} cardId @param {string} person */
  removeCardMember:(by,cardId,person)=>inCompany(by,db=>memberOff(db,by,cardId,person)),
});
