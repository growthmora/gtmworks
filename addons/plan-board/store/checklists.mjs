import { uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { idOf, lockedCard, notFound, personReads } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { ordered, origin, positionOf, spreadAfter, step } from './positions.mjs';
import { aboutCard, cardRead, dateOf, iso, nameOf, sameDate } from './rows.mjs';

// A Plan card's checklists and their items (#1374, #1701): added, renamed, moved, checked, given a member or a date,
// deleted, and an item turned into a card.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
// As many as the reference product holds (#1664): a card's checklists, and a checklist's items. Each path that adds one
// refuses past them; a card's or a board's copy keeps a source already within them.
export const mostChecklists=500, mostChecklistItems=200;
/** Each kind's limit, and the reason one more is refused with. */
const limits=Object.freeze({checklists:{most:mostChecklists,reason:'tooManyChecklists'},items:{most:mostChecklistItems,reason:'checklistFull'}});
/**
 * Refused when a card already holds its most checklists, or a checklist its most items: one more would pass the limit.
 * Its board is locked, so no other write adds one meanwhile. @param {Connection} db @param {'checklists'|'items'} kind @param {string} owner
 */
export async function roomFor(db,kind,owner) {
 const {table,owner:column}=ordered[kind];
 const [{count}]=await db.query(`select count(*)::int as count from ${table} where ${column}=$1`,[owner]);
 if(count>=limits[kind].most) throw new Refused(400,limits[kind].reason);
}
/** A checklist's or an item's position, from a body or after the last of its kind there. @param {Connection} db @param {'checklists'|'items'} kind @param {string} owner @param {unknown} asked */
async function endOf(db,kind,owner,asked) {
 if(asked!==undefined) return positionOf(asked);
 const {table,owner:column}=ordered[kind];
 const [{last}]=await db.query(`select max(position) as last from ${table} where ${column}=$1`,[owner]);
 return last===null?origin:last+step;
}
/**
 * A checklist of an open Plan card (#1374), its board locked for the change and its card read once it is.
 * @param {Connection} db @param {Asker} by @param {string} id
 */
/**
 * A checklist taken off its card with its items, an activity entry: as a person deletes it, and as a rule's "remove
 * checklists" does (#1392). @param {Connection} db @param {Asker} by @param {any} card @param {{id:string,name:string}} checklist
 */
export async function checklistOff(db,by,card,checklist) {
 await db.query('delete from plan_board.checklists where id=$1',[checklist.id]);
 await recordActivity(db,by,{...aboutCard(card),kind:'checklist.deleted',before:{checklist:checklist.id,name:checklist.name}});
}
/**
 * A new checklist at the end of a Plan card, empty or with a copy of the items of another (`source`), an activity entry: as a
 * person adds one, and as a rule's "add a checklist" does (#2594). Refused when the card holds its most (400
 * tooManyChecklists) or the source holds more items than one may (400 checklistFull).
 * @param {Connection} db @param {Asker} by @param {any} card @param {string} name @param {{id:string}|null} [source]
 */
export async function checklistOn(db,by,card,name,source=null) {
 await roomFor(db,'checklists',card.id);
 // A checklist from before the limits may hold more items than one may: its copy would pass the limit at once.
 if(source) {
  const [{count}]=await db.query('select count(*)::int as count from plan_board.checklist_items where checklist_id=$1',[source.id]);
  if(count>mostChecklistItems) throw new Refused(400,'checklistFull');
 }
 const position=await endOf(db,'checklists',card.id,undefined);
 const [made]=await db.query(`insert into plan_board.checklists(company_id,board_id,card_id,name,position,created_by) values ($1,$2,$3,$4,$5,$6) returning id`,
  [by.company,card.board,card.id,name,position,by.person]);
 // Each copy with the item it was copied from, so the page pairs its own drawn copies by that, not by their place (#1663).
 const items=source?await db.query(`with copied as (select gen_random_uuid() as id,i.id as source,i.company_id,i.board_id,i.name,i.position
   from plan_board.checklist_items i where i.checklist_id=$1),
  made as (insert into plan_board.checklist_items(id,company_id,board_id,checklist_id,name,position,created_by)
   select id,company_id,board_id,$2,name,position,$3 from copied returning id)
  select c.id,c.source,c.name,c.position from copied c order by c.position,c.id`,[source.id,made.id,by.person]):[];
 await recordActivity(db,by,{...aboutCard(card),kind:'checklist.added',
  after:{checklist:made.id,name,position,...source?{copiedFrom:source.id}:{},items:items.map(item=>({item:item.id,name:item.name,position:item.position}))}});
 return {made,items};
}
/**
 * A new item at the end of a checklist of a Plan card (or at `position`), not ticked, an activity entry: as a person adds
 * one, and as a rule's "add an item" does (#2594). Refused when the checklist holds its most (400 checklistFull).
 * @param {Connection} db @param {Asker} by @param {any} card @param {{id:string}} checklist @param {string} name @param {unknown} [position]
 */
export async function itemOn(db,by,card,checklist,name,position) {
 await roomFor(db,'items',checklist.id);
 const at=await endOf(db,'items',checklist.id,position);
 const [made]=await db.query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,created_by) values ($1,$2,$3,$4,$5,$6) returning id`,
  [by.company,card.board,checklist.id,name,at,by.person]);
 const change=await recordActivity(db,by,{...aboutCard(card),kind:'item.added',after:{checklist:checklist.id,item:made.id,name,position:at}});
 await spreadAfter(db,change,'items',checklist.id);
 return made;
}
/**
 * One field of a checklist item set, an activity entry; what it already is writes nothing: its text (`name`), ticked or not
 * (`checked`), its member (a person who reads the board, or null for none) or its due date. As a person sets it, and as a
 * rule's item actions do (#2594). @param {Connection} db @param {Asker} by @param {any} card
 * @param {{id:string,name:string,checked:boolean,member:string|null,due:Date|null}} item @param {'name'|'checked'|'member'|'due'} field @param {unknown} value
 */
export async function itemSet(db,by,card,item,field,value) {
 const about=aboutCard(card);
 /** @param {string} column @param {unknown} value @param {string} kind @param {string} name @param {unknown} before @param {unknown} [after] */
 const set=async(column,value,kind,name,before,after=value)=>{
  await db.query(`update plan_board.checklist_items set ${column}=$2 where id=$1`,[item.id,value]);
  return recordActivity(db,by,{...about,kind,before:{item:item.id,[name]:before},after:{item:item.id,[name]:after}});
 };
 if(field==='name') {
  const name=nameOf(value,16384);
  if(name!==item.name) await set('name',name,'item.renamed','name',item.name);
 } else if(field==='checked') {
  if(typeof value!=='boolean') throw new Refused(400,'checkedInvalid');
  if(value!==item.checked) await set('checked',value,value?'item.checked':'item.unchecked','checked',item.checked);
 } else if(field==='member') {
  let member=null;
  if(value!==null) {
   if(typeof value!=='string'||!uuid.test(value)) throw new Refused(400,'personInvalid');
   member=value.toLowerCase();
   // One who reads the board (#1370), as a card's members are.
   if(!await personReads(db,by.company,card.board,member)) throw new Refused(400,'personInvalid');
  }
  if(member!==item.member) await set('person_id',member,'item.member_changed','member',item.member);
 } else {
  const due=dateOf(value,'dueInvalid');
  if(!sameDate(due,item.due)) await set('due_at',due,'item.due_changed','due',iso(item.due),iso(due));
 }
}
/** An item taken off its checklist, an activity entry: as a person deletes it, and as a rule's "remove an item" does (#2594). @param {Connection} db @param {Asker} by @param {any} card @param {{id:string,name:string,checklist:string}} item */
export async function itemOff(db,by,card,item) {
 await db.query('delete from plan_board.checklist_items where id=$1',[item.id]);
 await recordActivity(db,by,{...aboutCard(card),kind:'item.deleted',before:{item:item.id,checklist:item.checklist,name:item.name}});
}
const lockedChecklist=async(db,by,id)=>{
 const [found]=await db.query('select card_id as card from plan_board.checklists where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 const card=await lockedCard(db,by,found.card);
 const [checklist]=await db.query('select id,name,position,card_id as card from plan_board.checklists where id=$1',[idOf(id)]);
 if(!checklist) throw notFound();
 return {card,checklist};
};
/**
 * An item of a checklist of an open Plan card (#1374), its board locked for the change and its card read once it is.
 * With `cards`, the change makes a card of it (#1811): a Drawer about to be erased takes none.
 * @param {Connection} db @param {Asker} by @param {string} id @param {{cards?:boolean}} [options]
 */
const lockedItem=async(db,by,id,{cards=false}={})=>{
 const items=`select i.id,i.name,i.position,i.checked,i.person_id as member,i.due_at as due,i.checklist_id as checklist,k.card_id as card
  from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id where i.id=$1`;
 const [found]=await db.query(`${items} and i.company_id=$2`,[idOf(id),by.company]);
 if(!found) throw notFound();
 const card=await lockedCard(db,by,found.card,{cards});
 const [item]=await db.query(items,[idOf(id)]);
 // Moved to another card while the lock was waited for: the page reads the board again.
 if(!item) throw notFound();
 if(item.card!==card.id) throw new Refused(409,'changed');
 return {card,item};
};
/** A card as the page draws it, with what a write made. @param {Connection} db @param {string} card @param {unknown} made */
const cardWith=async(db,card,made)=>({...await cardRead(db,card),made});

/** @param {StoreFrame} frame */
export const checklistsStore=({inCompany})=>({

  // ---------- a Plan card's checklists (#1374, spec #1365 stories 43 and 44) ----------
  // Each write answers with the card as the page draws it, checklists and all, and with what it made, if anything; each
  // change is an activity entry of the card, carrying what the page puts on the board from the board's socket.

  /**
   * A new checklist at the end of an open Plan card, by its name, empty or with a copy of the items of another checklist
   * of the board (their names, none ticked, with no member or due date).
   * @param {Asker} by @param {string} cardId @param {{name?:unknown,copyFrom?:unknown}} body
   */
  addChecklist:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   // A mirror has no checklists of its own: it shows its card's (#1379).
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   const name=nameOf(body.name,512);
   let source=null;
   if(body.copyFrom!==undefined&&body.copyFrom!==null) {
    if(typeof body.copyFrom!=='string'||!uuid.test(body.copyFrom)) throw new Refused(400,'checklistInvalid');
    // A checklist of an open card of the same board.
    [source]=await db.query(`select k.id from plan_board.checklists k join plan_board.cards c on c.id=k.card_id join plan_board.lists l on l.id=c.list_id
     where k.id=$1 and k.board_id=$2 and c.archived_at is null and l.archived_at is null`,[body.copyFrom.toLowerCase(),card.board]);
    if(!source) throw new Refused(400,'checklistInvalid');
   }
   const {made,items}=await checklistOn(db,by,card,name,source);
   return cardWith(db,card.id,{id:made.id,items:items.map(item=>item.id),copies:Object.fromEntries(items.map(item=>[item.source,item.id]))});
  }),

  /**
   * One change to a checklist: its name, or its position among its card's checklists. A change to what it already is
   * writes nothing. @param {Asker} by @param {string} checklistId @param {{name?:unknown,position?:unknown}} body
   */
  changeChecklist:(by,checklistId,body)=>inCompany(by,async db=>{
   const {card,checklist}=await lockedChecklist(db,by,checklistId);
   if((body.name===undefined)===(body.position===undefined)) throw new Refused(400,'oneChange');
   const about={...aboutCard(card)};
   if(body.name!==undefined) {
    const name=nameOf(body.name,512);
    if(name!==checklist.name) {
     await db.query('update plan_board.checklists set name=$2 where id=$1',[checklist.id,name]);
     await recordActivity(db,by,{...about,kind:'checklist.renamed',before:{checklist:checklist.id,name:checklist.name},after:{checklist:checklist.id,name}});
    }
   } else {
    const position=positionOf(body.position);
    if(position!==checklist.position) {
     await db.query('update plan_board.checklists set position=$2 where id=$1',[checklist.id,position]);
     const change=await recordActivity(db,by,{...about,kind:'checklist.moved',before:{checklist:checklist.id,position:checklist.position},after:{checklist:checklist.id,position}});
     await spreadAfter(db,change,'checklists',card.id);
    }
   }
   return cardRead(db,card.id);
  }),

  /** A checklist deleted with its items. @param {Asker} by @param {string} checklistId */
  deleteChecklist:(by,checklistId)=>inCompany(by,async db=>{
   const {card,checklist}=await lockedChecklist(db,by,checklistId);
   await checklistOff(db,by,card,checklist);
   return cardRead(db,card.id);
  }),

  /**
   * A new item of a checklist, not ticked: at its end, or at the position the page sends.
   * @param {Asker} by @param {string} checklistId @param {{name?:unknown,position?:unknown}} body
   */
  addItem:(by,checklistId,body)=>inCompany(by,async db=>{
   const {card,checklist}=await lockedChecklist(db,by,checklistId);
   const name=nameOf(body.name,16384);
   const made=await itemOn(db,by,card,checklist,name,body.position);
   return cardWith(db,card.id,{id:made.id});
  }),

  /**
   * One change to a checklist item, each its own activity entry, and a change to what it already is writes nothing:
   * - `{name}`: its text;
   * - `{checked}`: ticked or not;
   * - `{checklist?, position}`: moved within its checklist or to another checklist of its card;
   * - `{member}`: its own member, a person who reads the board, or null for none;
   * - `{due}`: its due date, an instant with its offset, or null for none.
   * @param {Asker} by @param {string} itemId @param {Record<string,unknown>} body
   */
  changeItem:(by,itemId,body)=>inCompany(by,async db=>{
   const {card,item}=await lockedItem(db,by,itemId);
   const asked=['name','checked','position','member','due'].filter(field=>body[field]!==undefined);
   if(asked.length!==1||(body.checklist!==undefined&&asked[0]!=='position')) throw new Refused(400,'oneChange');
   const about=aboutCard(card);
   const [field]=asked;
   if(field==='name'||field==='checked'||field==='member'||field==='due') await itemSet(db,by,card,item,field,body[field]);
   else if(field==='position') {
    const position=positionOf(body.position);
    const target=body.checklist===undefined?item.checklist:typeof body.checklist==='string'&&uuid.test(body.checklist)?body.checklist.toLowerCase():null;
    // To another checklist of the same card alone.
    const [there]=target?await db.query('select id from plan_board.checklists where id=$1 and card_id=$2',[target,card.id]):[];
    if(!there) throw new Refused(400,'checklistInvalid');
    if(target!==item.checklist) await roomFor(db,'items',target);
    if(target!==item.checklist||position!==item.position) {
     await db.query('update plan_board.checklist_items set checklist_id=$2,position=$3 where id=$1',[item.id,target,position]);
     const change=await recordActivity(db,by,{...about,kind:'item.moved',before:{item:item.id,checklist:item.checklist,position:item.position},after:{item:item.id,checklist:target,position}});
     await spreadAfter(db,change,'items',target);
    }
   }
   return cardRead(db,card.id);
  }),

  /** An item deleted from its checklist. @param {Asker} by @param {string} itemId */
  deleteItem:(by,itemId)=>inCompany(by,async db=>{
   const {card,item}=await lockedItem(db,by,itemId);
   await itemOff(db,by,card,item);
   return cardRead(db,card.id);
  }),

  /**
   * An item turned into a Plan card (story 44): a new card named as the item, at the end of the same list, with the
   * item's member as its member and the item's due date as its own; the item goes from its checklist. Two entries: the
   * item turned into the card, on its card, and the card made, which carries its member and due date.
   * @param {Asker} by @param {string} itemId
   */
  convertItem:(by,itemId)=>inCompany(by,async db=>{
   const {card,item}=await lockedItem(db,by,itemId,{cards:true});
   const [{last}]=await db.query('select max(position) as last from plan_board.cards where list_id=$1 and archived_at is null',[card.list]);
   const position=last===null?origin:last+step;
   const [made]=await db.query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,due_at,created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [by.company,card.board,card.list,item.name,position,item.due,by.person]);
   // Its member goes on the card only while they read its board, as addCardMember asks (#1663): one taken off a private
   // board keeps the item, not a way back onto it.
   const members=item.member&&await personReads(db,by.company,card.board,item.member)?[item.member]:[];
   if(members.length) await db.query('insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) values ($1,$2,$3,$4,$5)',[by.company,card.board,made.id,item.member,by.person]);
   await db.query('delete from plan_board.checklist_items where id=$1',[item.id]);
   await recordActivity(db,by,{...aboutCard(card),kind:'item.converted',before:{item:item.id,checklist:item.checklist,name:item.name},after:{card:made.id}});
   const change=await recordActivity(db,by,{board:card.board,list:card.list,card:made.id,kind:'card.created',
    after:{name:item.name,list:card.list,position,fromItem:item.id,members,due:iso(item.due)}});
   await spreadAfter(db,change,'cards',card.list);
   return cardWith(db,card.id,await cardRead(db,made.id));
  }),
});
