import { mentionsIn } from '../comments.mjs';
import { uuid } from '../contract.mjs';
import { browserKeys, pushAddress } from '../push.mjs';
import { Refused } from '../refused.mjs';
import { askerReads, idOf, readsBoardOf } from './access.mjs';

// The Plan board's notifications (#1377, spec #1365 story 89, #1701): what reaches a person about what someone else did
// on a board they read, made from the board's activity in the transaction that made the change, and a Plan card's due
// date coming (the reminders, store/reminders.mjs). Each reaches its person once its transaction has committed: the bell
// of every page they have open (live.mjs) and the browsers they allowed to show it (the push, ../push.mjs).
//
// Who is told of what (the reading's types the built features raise; the pull request of #1377 says which scenario each
// was written from):
// - `mentioned`: the people a comment mentions, or a card's description newly mentions;
// - `addedToCard`, `removedFromCard`: the person put on or taken off a card; `itemAssigned`: the person a checklist
//   item is given to; `reacted`: who wrote a comment someone reacted to;
// - `commented`, `cardRenamed`, `cardDescribed`, `cardMoved` (to another list), `cardArchived`, `cardRestored`,
//   `cardCompleted`, `dueChanged` (a due date set), `dueRemoved`, `memberAddedToCard`, `memberRemovedFromCard` (someone
//   else), `itemChecked`, `itemUnchecked`, `itemDueChanged` (and the item's own member), `attachmentAdded`: who follows the
//   card, its members and whoever watches it, its list or its board;
// - `cardAdded`: whoever watches the list a card is added to, or its board; `listAdded`: whoever watches the board;
//   `listArchived`, `listRestored`: whoever watches the list or the board;
// - `addedToBoard`, `boardRole`, `removedFromBoard`: the person put on a board, given another role on it or taken off it;
// - `joinAsked`, `memberJoined`: the board's Admins, of a person asking to join it or joining it;
// - `boardClosed`, `boardReopened`, `boardVisibility`: the board's members;
// - `agentAnswered`: the Member who mentioned an Agent, of the comment it wrote for them (#1846), whether or not they
//   follow the card; the one change they are told of that they are recorded as making.
// - `dueSoon`, `itemDueSoon`: a reminder of a card's or a checklist item's due date, to whom it is for.
// Never the person who did it (but for `agentAnswered`), and only people who read the board; each person once for each change, the first kind
// above that is theirs. A person reads their own notifications alone, and only those of boards they still read.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./frame.mjs').Entry} Entry */
/** @typedef {import('./frame.mjs').Note} Note */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** Every kind of notification, as the database checks them (migrations/0017_notifications.sql). */
export const noteKinds=Object.freeze(['mentioned','addedToCard','removedFromCard','itemAssigned','commented','cardAdded','cardMoved',
 'cardArchived','cardRestored','cardCompleted','dueChanged','attachmentAdded','addedToBoard','boardRole','dueSoon','itemDueSoon',
 'reacted','cardRenamed','cardDescribed','dueRemoved','memberAddedToCard','memberRemovedFromCard','itemChecked','itemUnchecked',
 'itemDueChanged','listAdded','listArchived','listRestored','removedFromBoard','joinAsked','memberJoined','boardClosed','boardReopened',
 'boardVisibility','agentAnswered']);
/** The bell's filter: each choice and the kinds it shows; none shows them all. */
export const noteFilters=Object.freeze({
 mentions:Object.freeze(['mentioned']),
 comments:Object.freeze(['commented','reacted','agentAnswered']),
 assigned:Object.freeze(['addedToCard','removedFromCard','itemAssigned']),
 dates:Object.freeze(['dueSoon','itemDueSoon','dueChanged','dueRemoved','itemDueChanged']),
 cards:Object.freeze(['cardAdded','cardMoved','cardArchived','cardRestored','cardCompleted','attachmentAdded','cardRenamed','cardDescribed',
  'memberAddedToCard','memberRemovedFromCard','itemChecked','itemUnchecked']),
 boards:Object.freeze(['addedToBoard','boardRole','removedFromBoard','joinAsked','memberJoined','listAdded','listArchived','listRestored',
  'boardClosed','boardReopened','boardVisibility']),
});
/**
 * The events a person chooses whether they are emailed of (#1396), as the REA reading records them (Comments, Due
 * dates, You're removed from a card, Attachments added, Cards created, Cards moved, Cards archived), and Mentions, the
 * Plan board's own; each with the kinds of notification it is. A notification of any other kind (added to a card or a
 * board, a role, a checklist item given to them) is emailed whenever the person is emailed at all.
 */
export const emailEventKinds=Object.freeze({
 mentions:Object.freeze(['mentioned']),
 comments:Object.freeze(['commented','agentAnswered']),
 dueDates:Object.freeze(['dueSoon','itemDueSoon','dueChanged','dueRemoved','itemDueChanged']),
 removedFromCard:Object.freeze(['removedFromCard']),
 attachments:Object.freeze(['attachmentAdded']),
 cardsCreated:Object.freeze(['cardAdded']),
 cardsMoved:Object.freeze(['cardMoved']),
 cardsArchived:Object.freeze(['cardArchived','cardRestored']),
});
/** The event each kind is, as a person chooses which they are emailed of. */
const eventOfKind=Object.freeze(Object.fromEntries(Object.entries(emailEventKinds).flatMap(([event,kinds])=>kinds.map(kind=>[kind,event]))));
/** The most a page of the bell reads at once. */
const longestPage=100;

/**
 * A notification as its person's bell reads it: its kind, when, whether it was read, the board and card it is about with
 * their names now, who did it with their name now, and what else it says (a comment's text as it is now, while it is
 * there). With the Company and person it is for, which the bell leaves out. A change an Agent made for a Member (its
 * activity entry's `agent_id`, #1846) was done by the Agent: its name and colour, and the Member's name as `for`.
 */
/** The name of the person who did it (for an Agent's act, the Member it acted for), as it is now. A member Agent acting as itself (#3421) is `itself`, for nobody. */
const actorName='(select p.name from plan_board.people p where p.company_id=n.company_id and p.person_id=n.actor_id)';
export const noteColumns=`n.id,n.kind,n.made_at as at,n.read_at is not null as read,n.company_id as company,n.person_id as person,
 json_build_object('id',b.id,'name',b.name) as board,
 case when c.id is null then null else json_build_object('id',c.id,'name',c.name,'number',c.number) end as card,
 case when n.actor_id is null then null when g.agent_id is not null then json_build_object('id',g.agent_id,'agent',true,'name',g.name,'colour',g.colour,'for',${actorName},'itself',n.actor_id=g.agent_id)
  else json_build_object('id',n.actor_id,'name',${actorName}) end as actor,
 n.about||case when n.about ? 'comment' then jsonb_build_object('text',(select left(m.body,600) from plan_board.comments m where m.id=(n.about->>'comment')::uuid)) else '{}'::jsonb end as about`;
export const noteFrom=`plan_board.notifications n join plan_board.boards b on b.id=n.board_id left join plan_board.cards c on c.id=n.card_id
 left join lateral (select a.agent_id,x.name,x.colour from plan_board.activity a
  left join plan_board.agents x on x.agent_id=a.agent_id and x.company_id=a.company_id where a.id=n.activity_id and a.agent_id is not null) g on true`;
/** Whether the notification's person still reads its board (access.mjs). */
export const stillReads=`exists(select 1 from plan_board.people p where p.company_id=n.company_id and p.person_id=n.person_id and ${readsBoardOf('n.board_id')})`;
/**
 * Whether the notification's person is still emailed its event (store/email.mjs): their choice, or until they make one,
 * every event. A kind that is no event of its own (added to a card or a board, a checklist item given to them) is emailed
 * whenever they are emailed at all (#2003), even when they chose no event: the kind's absence is tested first, since
 * membership of an empty list is false rather than unknown.
 */
const eventOfKindJson=`'${JSON.stringify(eventOfKind)}'::jsonb`;
export const emailsKind=`coalesce((select s.frequency<>'never' and (not (${eventOfKindJson} ? n.kind) or (${eventOfKindJson}->>n.kind)=any(s.events))
 from plan_board.email_settings s where s.company_id=n.company_id and s.person_id=n.person_id),true)`;
/** How many of the person's notifications are unread, of boards they still read. @param {Connection} db @param {Asker} by */
/** The most notifications one Undo marks unread again: far more than a person's bell ever holds unread. */
export const mostUnmarked=10000;
const unreadOf=async(db,by)=>(await db.query(`select count(*)::int as unread from plan_board.notifications n where n.company_id=$1 and n.person_id=$2 and n.read_at is null and ${stillReads}`,[by.company,by.person]))[0].unread;
/** A notification row as it is sent. @param {any} row @returns {Note} */
export const noteOf=row=>({...row,at:new Date(row.at).toISOString()});

/**
 * Notifications made in a transaction, each for one person, kept to be sent once it has committed.
 * @param {Connection} db @param {string} company @param {{board:string,card?:string|null,activity?:number|null,actor?:string|null}} about
 * @param {Array<{person:string,kind:string,about?:object}>} told
 */
async function made(db,company,{board,card=null,activity=null,actor=null},told) {
 if(!told.length) return;
 const ids=await db.query(`insert into plan_board.notifications(company_id,person_id,board_id,card_id,activity_id,actor_id,kind,about)
  select $1,x.person,$2,$3,$4,$5,x.kind,coalesce(x.about,'{}'::jsonb) from jsonb_to_recordset($6::jsonb) as x(person uuid,kind text,about jsonb)
  on conflict (activity_id,person_id) do nothing returning id`,[company,board,card,activity,actor,JSON.stringify(told)]);
 // Marked to be sent by email (#1396) while the install sends it, to whoever is emailed that event at all (store/email.mjs).
 if(ids.length&&db.mailing) await db.query(`update plan_board.notifications n set mail_pending=true where n.id=any($1::bigint[]) and ${emailsKind}`,
  [ids.map(row=>row.id)]);
 if(ids.length) db.notes.push(...(await db.query(`select ${noteColumns} from ${noteFrom} where n.id=any($1::bigint[]) order by n.id`,[ids.map(row=>row.id)])).map(noteOf));
}
/** Of these people, those of the Company who read the board. @param {Connection} db @param {string} company @param {string} board @param {string[]} people */
async function readersOf(db,company,board,people) {
 if(!people.length) return new Set();
 return new Set((await db.query(`select p.person_id from plan_board.people p where p.company_id=$1 and p.person_id=any($3::uuid[]) and ${readsBoardOf('$2::uuid')}`,
  [company,board,people])).map(row=>row.person_id));
}
/** A person's name in the Plan board now. @param {Connection} db @param {string} company @param {unknown} person */
const personName=async(db,company,person)=>typeof person==='string'?(await db.query('select name from plan_board.people where company_id=$1 and person_id=$2',[company,person]))[0]?.name??null:null;
/** A checklist item's name now. @param {Connection} db @param {unknown} item */
const itemName=async(db,item)=>typeof item==='string'?(await db.query('select name from plan_board.checklist_items where id=$1',[item]))[0]?.name??'':'';
/** A list's name now. @param {Connection} db @param {unknown} list */
const listName=async(db,list)=>typeof list==='string'?(await db.query('select name from plan_board.lists where id=$1',[list]))[0]?.name??null:null;

/**
 * The notifications one change of a board's activity makes, in the transaction that made it (activity.mjs).
 * @param {Connection} db @param {Asker} by @param {Entry} entry
 */
export async function notifyOf(db,by,entry) {
 if(!by.person) return;
 const before=/** @type {Record<string,any>} */(entry.before??{}), after=/** @type {Record<string,any>} */(entry.after??{});
 const {board,card}=entry;
 /** @type {Map<string,{kind:string,about:object}>} */
 const told=new Map();
 /** @param {Iterable<unknown>} people @param {string} kind @param {object} [about] */
 const tell=(people,kind,about={})=>{ for(const person of people) if(typeof person==='string'&&person!==by.person&&!told.has(person)) told.set(person,{kind,about}); };
 // Who follows the card: its members, and whoever watches it, its list or its board.
 const followers=async()=>card?(await db.query(`select person_id from plan_board.card_members where card_id=$1
  union select person_id from plan_board.card_watchers where card_id=$1
  union select w.person_id from plan_board.list_watchers w join plan_board.cards c on c.list_id=w.list_id where c.id=$1
  union select person_id from plan_board.board_watchers where board_id=$2`,[card,board])).map(row=>row.person_id):[];
 /** People of a query of the board's own. @param {string} sql @param {unknown[]} values */
 const people=async(sql,values)=>(await db.query(sql,values)).map(row=>row.person_id);
 const boardWatchers=()=>people('select person_id from plan_board.board_watchers where board_id=$1',[board]);
 const listWatchers=()=>people('select person_id from plan_board.list_watchers where list_id=$1 union select person_id from plan_board.board_watchers where board_id=$2',[entry.list,board]);
 const boardMembers=(admins=false)=>people(`select person_id from plan_board.members where board_id=$1${admins?" and role='admin'":''}`,[board]);
 switch(entry.kind) {
  case 'comment.added': {
   // An Agent's comment answers the Member who mentioned it, whom its activity names as the person (agent.mjs).
   // A member Agent mentioned on its own board answers as itself (#3421): the Member who mentioned it is told all the same.
   if(entry.agent&&(by.mentionedBy||!by.agent||by.person!==by.agent)) told.set(by.mentionedBy??by.person,{kind:'agentAnswered',about:{comment:after.comment}});
   const [comment]=await db.query('select mentions from plan_board.comments where id=$1',[after.comment]);
   tell(comment?.mentions??[],'mentioned',{comment:after.comment});
   tell(await followers(),'commented',{comment:after.comment});
   break;
  }
  // An edit tells whoever it newly mentions, once: the comment's mentions before it are on its entry.
  case 'comment.edited': {
   const had=new Set(Array.isArray(before.mentions)?before.mentions:[]);
   const [comment]=await db.query('select mentions from plan_board.comments where id=$1',[after.comment]);
   tell((comment?.mentions??[]).filter((/** @type {string} */ person)=>!had.has(person)),'mentioned',{comment:after.comment});
   break;
  }
  case 'card.described': {
   const had=new Set(mentionsIn(String(before.description??'')));
   tell(mentionsIn(String(after.description??'')).filter(person=>!had.has(person)),'mentioned',{description:true});
   tell(await followers(),'cardDescribed');
   break;
  }
  case 'card.renamed': tell(await followers(),'cardRenamed',{from:before.name??'',into:after.name??''}); break;
  case 'card.member_added': {
   tell([after.person],'addedToCard');
   tell(await followers(),'memberAddedToCard',{member:await personName(db,by.company,after.person)});
   break;
  }
  case 'card.member_removed': {
   tell([before.person],'removedFromCard');
   tell(await followers(),'memberRemovedFromCard',{member:await personName(db,by.company,before.person)});
   break;
  }
  case 'item.member_changed': if(after.member) tell([after.member],'itemAssigned',{item:await itemName(db,after.item)}); break;
  case 'item.checked': case 'item.unchecked': {
   tell(await followers(),entry.kind==='item.checked'?'itemChecked':'itemUnchecked',{item:await itemName(db,after.item)});
   break;
  }
  case 'item.due_changed': {
   if(!after.due) break;
   const [item]=await db.query('select name,person_id from plan_board.checklist_items where id=$1',[after.item]);
   tell([item?.person_id,...await followers()],'itemDueChanged',{item:item?.name??'',due:after.due});
   break;
  }
  case 'comment.reacted': {
   const [comment]=await db.query('select person_id from plan_board.comments where id=$1',[after.comment]);
   tell([comment?.person_id],'reacted',{comment:after.comment,emoji:after.emoji});
   break;
  }
  // A card made with its members (a copy, an item made a card): they are put on it; whoever watches its list or board.
  case 'card.created': {
   tell(await people('select person_id from plan_board.card_members where card_id=$1',[card]),'addedToCard');
   tell(await listWatchers(),'cardAdded',{list:await listName(db,entry.list)});
   break;
  }
  case 'list.created': tell(await boardWatchers(),'listAdded',{list:after.name??await listName(db,entry.list)}); break;
  case 'list.archived': case 'list.restored':
   tell(await listWatchers(),entry.kind==='list.archived'?'listArchived':'listRestored',{list:await listName(db,entry.list)}); break;
  case 'card.moved': {
   // To another list: on the board it is on now (a move to another board is told on the board it went to, without the
   // name of the list it left, which that board's readers may not read).
   if(after.board&&after.board!==board) break;
   if(before.list===after.list) break;
   tell(await followers(),'cardMoved',{from:before.board&&before.board!==board?null:await listName(db,before.list),to:await listName(db,after.list)});
   break;
  }
  case 'card.archived': if(after.archived) tell(await followers(),'cardArchived'); break;
  case 'card.restored': tell(await followers(),'cardRestored'); break;
  case 'card.completed': if(after.complete) tell(await followers(),'cardCompleted'); break;
  case 'card.due_changed': tell(await followers(),after.due?'dueChanged':'dueRemoved',after.due?{due:after.due}:{}); break;
  case 'card.attachment_added': tell(await followers(),'attachmentAdded',{name:after.attachment?.name??''}); break;
  case 'member.added': tell([after.person],'addedToBoard',{role:after.role}); break;
  case 'member.role': tell([after.person],'boardRole',{role:after.role}); break;
  // Taken off a board: told while they still read it (the Company's board, not a private one they are off now).
  case 'member.removed': tell([before.person],'removedFromBoard'); break;
  case 'join.asked': tell(await boardMembers(true),'joinAsked'); break;
  case 'member.joined': tell(await boardMembers(true),'memberJoined',{role:after.role}); break;
  case 'board.closed': tell(await boardMembers(),'boardClosed'); break;
  case 'board.reopened': tell(await boardMembers(),'boardReopened'); break;
  case 'board.visibility': tell(await boardMembers(),'boardVisibility',{visibility:after.visibility}); break;
  default: return;
 }
 const readers=await readersOf(db,by.company,board,[...told.keys()]);
 await made(db,by.company,{board,card,activity:entry.id,actor:by.person},[...told].filter(([person])=>readers.has(person)).map(([person,{kind,about}])=>({person,kind,about})));
}

/**
 * The notifications of reminders that came due (store/reminders.mjs), in the transaction that recorded them: each to the
 * people it is for, who read its board then.
 * @param {Connection} db @param {string} company
 * @param {Array<{board:string,card:string,due:Date,people:string[],item?:string|null}>} reminded
 */
export async function notifyReminded(db,company,reminded) {
 for(const one of reminded) {
  const [item]=one.item?await db.query('select name from plan_board.checklist_items where id=$1',[one.item]):[];
  const readers=await readersOf(db,company,one.board,[...new Set(one.people)]);
  await made(db,company,{board:one.board,card:one.card},[...readers].map(person=>({person,kind:one.item?'itemDueSoon':'dueSoon',
   about:{due:new Date(one.due).toISOString(),...(one.item?{item:item?.name??''}:{})}})));
 }
}

/** @param {StoreFrame} frame */
export const notificationsStore=({inCompany,noticers,pool})=>({

  /**
   * The person's notifications, newest first, of the boards they still read: a page of them (`before` the id of the
   * last one read), only the unread ones, only one `filter`'s kinds (noteFilters); and how many are unread in all.
   * @param {Asker} by @param {{before?:number,unread?:boolean,filter?:string|null,limit?:number}} [page]
   */
  notifications:(by,{before,unread=false,filter=null,limit=50}={})=>inCompany(by,async db=>{
   if(!by.person) throw new Refused(404,'notFound');
   if(filter!==null&&!Object.hasOwn(noteFilters,filter)) throw new Refused(400,'filterInvalid');
   const kinds=filter?noteFilters[/** @type {keyof typeof noteFilters} */(filter)]:noteKinds;
   const rows=await db.query(`select ${noteColumns} from ${noteFrom} where n.company_id=$1 and n.person_id=$2 and ($3::bigint is null or n.id<$3)
    and ($4::boolean is false or n.read_at is null) and n.kind=any($5::text[]) and ${stillReads} order by n.id desc limit $6`,
   [by.company,by.person,before??null,unread,kinds,Math.min(Math.max(limit,1),longestPage)]);
   return {unread:await unreadOf(db,by),notifications:rows.map(noteOf).map(({company:_,person:__,...note})=>note)};
  },{snapshot:true}),
  /**
   * One of the person's notifications marked read, or unread again; the same as it is writes nothing. Answers how many
   * are unread now. @param {Asker} by @param {string} id @param {{read?:unknown}} body
   */
  markNote:(by,id,body)=>inCompany(by,async db=>{
   if(!by.person) throw new Refused(404,'notFound');
   if(!/^\d{1,18}$/.test(id)) throw new Refused(404,'notFound');
   if(typeof body.read!=='boolean') throw new Refused(400,'readInvalid');
   const [found]=await db.query(`update plan_board.notifications n set read_at=case when $4 then coalesce(n.read_at,now()) else null end
    where n.id=$1 and n.company_id=$2 and n.person_id=$3 and ${stillReads} returning n.id`,[id,by.company,by.person,body.read]);
   if(!found) throw new Refused(404,'notFound');
   return {id:Number(found.id),read:body.read,unread:await unreadOf(db,by)};
  }),
  /**
   * Every notification of the person marked read, or those of one card (`card`), as a card's group in the bell marks
   * them. Answers the ids it marked (#3732), so an Undo marks back exactly those, one that came after the person's list
   * was read included. @param {Asker} by @param {{card?:unknown}} body
   */
  markAllNotes:(by,body)=>inCompany(by,async db=>{
   if(!by.person) throw new Refused(404,'notFound');
   const card=body.card===undefined||body.card===null?null:typeof body.card==='string'?idOf(body.card):(()=>{ throw new Refused(400,'cardInvalid'); })();
   const marked=await db.query(`update plan_board.notifications n set read_at=now() where n.company_id=$1 and n.person_id=$2 and n.read_at is null
    and ($3::uuid is null or n.card_id=$3) and ${stillReads} returning n.id`,[by.company,by.person,card]);
   return {unread:await unreadOf(db,by),marked:marked.map(row=>Number(row.id)).sort((a,b)=>a-b)};
  }),
  /**
   * The person's own notifications named by `ids` unread again, in one statement: the Undo of a mark of all read, with
   * the ids it answered (#3732). Another person's id, or one of a board they no longer read, is left as it is. Answers
   * the ids it marked unread and how many are unread now. @param {Asker} by @param {{ids?:unknown}} body
   */
  unmarkNotes:(by,body)=>inCompany(by,async db=>{
   if(!by.person) throw new Refused(404,'notFound');
   const ids=body.ids;
   if(!Array.isArray(ids)||ids.length>mostUnmarked||!ids.every(id=>Number.isSafeInteger(id)&&id>0)) throw new Refused(400,'idsInvalid');
   const unmarked=ids.length?await db.query(`update plan_board.notifications n set read_at=null where n.id=any($1::bigint[]) and n.company_id=$2
    and n.person_id=$3 and n.read_at is not null and ${stillReads} returning n.id`,[ids,by.company,by.person]):[];
   return {unread:await unreadOf(db,by),unmarked:unmarked.map(row=>Number(row.id)).sort((a,b)=>a-b)};
  }),
  /**
   * Told of each of the person's notifications once it is committed, until the returned function is called: an open
   * page's bell (live.mjs). @param {{company:string,person:string}} by @param {(note:Note)=>void} told
   */
  noticed:(by,told)=>{
   const key=`${by.company} ${by.person}`;
   const set=noticers.get(key)??new Set();
   noticers.set(key,set);
   set.add(told);
   return ()=>{ set.delete(told); if(!set.size) noticers.delete(key); };
  },

  // ---------- the browsers a person allowed to show their notifications (the push) ----------

  /**
   * A browser the person allowed to show the Plan board's notifications: its push address and keys, as its push
   * service gave them; its notifications are written in English (ADR 0070), as its `language` says. A browser is one person's: one
   * that was another person's of the Company is theirs from now on, once they turned it on (#2078). A page load's
   * `refresh` only renews a browser that is already the signed-in person's, and never moves one from another person: it
   * answers whether the browser is theirs (`subscribed`), which is what their bell shows. A browser whose subscription
   * had to be made again on the load (`previous`, the address it had) keeps being theirs at its new address, only when
   * the old address was theirs.
   * @param {Asker} by @param {{endpoint?:unknown,keys?:any,refresh?:unknown,previous?:unknown}} body
   */
  subscribe:(by,body)=>inCompany(by,async db=>{
   if(!by.person) throw new Refused(404,'notFound');
   const endpoint=pushAddress(body.endpoint);
   if(!endpoint) throw new Refused(400,'pushAddressInvalid');
   const keys=browserKeys(body.keys?.p256dh,body.keys?.auth);
   if(!keys) throw new Refused(400,'pushKeysInvalid');
   if(body.refresh===true) {
    // When it was given to them stays (#1799): a reload gives nothing anew.
    const kept=await db.query("update plan_board.push_subscriptions set p256dh=$4,auth=$5,language='en' where company_id=$1 and person_id=$2 and endpoint=$3 returning endpoint",
     [by.company,by.person,endpoint,keys.p256dh,keys.auth]);
    const previous=body.previous===undefined?null:pushAddress(body.previous);
    if(kept.length||!previous||previous===endpoint) return {subscribed:kept.length>0};
    // Made again at a new address, it is a new registration of the browser: given to them now.
    const moved=await db.query(`update plan_board.push_subscriptions set endpoint=$4,p256dh=$5,auth=$6,language='en',made_at=now()
     where company_id=$1 and person_id=$2 and endpoint=$3 returning endpoint`,[by.company,by.person,previous,endpoint,keys.p256dh,keys.auth]);
    return {subscribed:moved.length>0};
   }
   await db.query(`insert into plan_board.push_subscriptions(company_id,person_id,endpoint,p256dh,auth,language) values ($1,$2,$3,$4,$5,'en')
    on conflict (company_id,endpoint) do update set person_id=excluded.person_id,p256dh=excluded.p256dh,auth=excluded.auth,language='en',made_at=now()`,
   [by.company,by.person,endpoint,keys.p256dh,keys.auth]);
   return {subscribed:true};
  }),
  /**
   * A browser that no longer shows the Plan board's notifications, asked by the person signed in to it: their own, or,
   * naming the person (`person`), when that browser was given to them (`made`) and the push's mark (`mark`), another
   * person's of the Company whose push reached it after that person left it (its service worker, public/sw.js, #1799).
   * Only a push to that person at that registration of the address carries its mark, so whoever sends it is the browser
   * the push reached, not someone who knows the address alone. The row goes only while it is still that registration:
   * one given since to whoever is signed in now, or to the same person again, stays. The browser's own subscription is
   * left as it is: with no row, nothing is sent to it, and the bell gives it again to whoever turns notifications on.
   * @param {Asker} by @param {{endpoint?:unknown,person?:unknown,made?:unknown,mark?:unknown}} body
   */
  unsubscribe:(by,body)=>inCompany(by,async db=>{
   if(!by.person) throw new Refused(404,'notFound');
   if(typeof body.endpoint!=='string') throw new Refused(400,'pushAddressInvalid');
   if(body.person===undefined) {
    await db.query('delete from plan_board.push_subscriptions where company_id=$1 and person_id=$2 and endpoint=$3',[by.company,by.person,body.endpoint]);
    return {subscribed:false};
   }
   if(typeof body.person!=='string'||!uuid.test(body.person)) throw new Refused(400,'personInvalid');
   if(typeof body.made!=='string'||!/^\d{1,18}$/.test(body.made)||!by.pushMarked?.(body.person,body.endpoint,body.made,body.mark)) throw new Refused(403,'pushMarkInvalid');
   const gone=await db.query(`delete from plan_board.push_subscriptions where company_id=$1 and person_id=$2 and endpoint=$3
    and (extract(epoch from made_at)*1000000)::bigint=$4::bigint returning endpoint`,[by.company,body.person.toLowerCase(),body.endpoint,body.made]);
   return {subscribed:false,forgotten:gone.length>0};
  }),
  /**
   * The browsers a person allowed, for the push to send a notification to: read by the Add-on itself, once the
   * notification is committed, while the person still reads its board (who no longer does is sent nothing of it).
   * @param {string} company @param {string} person @param {string} board
   * @returns {Promise<Array<{endpoint:string,p256dh:string,auth:string,made:string}>>} `made`: when the browser was given to the person, in microseconds (#1799)
   */
  browsersOf:(company,person,board)=>inCompany({company},db=>db.query(`select s.endpoint,s.p256dh,s.auth,(extract(epoch from s.made_at)*1000000)::bigint::text as made from plan_board.push_subscriptions s
   where s.company_id=$1 and s.person_id=$2 and ${askerReads('$3::uuid')}`,
   [company,person,board]),{snapshot:true}),
  /**
   * Whether the Plan board is on for the Company, asked by the Add-on itself as its gate asks (public.plan_board_on): the
   * push sends nothing for a Company it is off for (#1798). @param {string} company
   */
  companyOn:async company=>(await pool.query('select public.plan_board_on($1::uuid,null) as "on"',[company])).rows[0]?.on===true,
  /**
   * A browser its push service says is gone (404 or 410): it shows nothing more. Only the subscription that was sent to,
   * by its keys: one the browser made again since is kept. @param {string} company @param {{endpoint:string,p256dh:string}} browser
   */
  browserGone:(company,{endpoint,p256dh})=>inCompany({company},async db=>{ await db.query('delete from plan_board.push_subscriptions where company_id=$1 and endpoint=$2 and p256dh=$3',[company,endpoint,p256dh]); },{fenced:false}),
  /** Whoever sends every notification on to its person's browsers (the push). @param {(note:Note)=>void} told */
  noticeAll:told=>{ const set=noticers.get('*')??new Set(); noticers.set('*',set); set.add(told); return ()=>set.delete(told); },
});
