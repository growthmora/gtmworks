import { boardSettings, uuid } from '../contract.mjs';
import { foldedSql, likes } from '../public/folded.mjs';
import { askedAs } from '../public/meant.mjs';
import { Refused } from '../refused.mjs';
import { boardFor, boardOf, mayMakeBoards, notFound, readBoard, roleOn, settingColumns, visibilities } from './access.mjs';
import { recordActivity, mirrorsOfBoard } from './activity.mjs';
import { withdrawActs } from './acts.mjs';
import { scheduledAnew } from './automation.mjs';
import { withdrawMentions } from './comments.mjs';
import { boardCopied, cardCopied, copyLabels, copyStored, listDropped } from './copies.mjs';
import { copyFields } from './custom-fields.mjs';
import { featureColumns } from './features.mjs';
import { spreadAfter } from './positions.mjs';
import { cardRow, mirrored, nameOf } from './rows.mjs';

// The board menu (#1381, #1701): a board's name, description, visibility and settings, a person's star and watch, a copy,
// closing, deleting and joining, and its archived items.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./boards.mjs').Board} Board */
/** @typedef {import('./access.mjs').Settings} Settings */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** A board's name as kept: its spaces folded too. @param {unknown} value */
const boardNameOf=value=>nameOf(typeof value==='string'?value.replace(/\s+/g,' '):value,200);

/**
 * A board deleted for good, with its lists, Plan cards and activity (deleteBoard below):
 * its attachments' files go with it, its uploaded background (#1382) and those its Agents' comments handed (#1384), listed
 * for gtmworks's worker to delete from storage, in this transaction (#1375); its cards' description images by their rows'
 * own trigger (#1719). @param {Connection} db @param {string} company @param {string} board
 */
export async function dropBoard(db,company,board) {
 const files=await db.query(`select file from plan_board.attachments where board_id=$1 and file is not null
  union select background_file from plan_board.boards where id=$1 and background_file is not null
  union select file from plan_board.comment_files where board_id=$1`,[board]);
 await withdrawMentions(db,'board_id',board);
 await withdrawActs(db,'board_id',board);
 await db.query('delete from plan_board.boards where id=$1',[board]);
 await listDropped(db,company,files.map(one=>one.file));
}

/**
 * One change of a board already locked for it (changeBoard below, and an Agent that manages it, managing.mjs): the value
 * `body` gives `field`, checked and written, an activity entry with its before and after.
 * @param {Connection} db @param {Asker} by @param {import('./access.mjs').Access} access @param {string} field @param {Record<string,unknown>} body
 */
export async function boardChanged(db,by,access,field,body) {
 /** @param {string} column @param {unknown} value @param {unknown} was @param {string} kind */
 const set=async(column,value,was,kind)=>{
  if(value===was) return;
  await db.query(`update plan_board.boards set ${column}=$2 where id=$1`,[access.id,value]);
  await recordActivity(db,by,{board:access.id,kind,before:{[field]:was},after:{[field]:value}});
 };
 if(field==='name') {
  // Its spaces folded, as a board's name is when it is made (app.mjs boardName).
  const name=boardNameOf(body.name);
  await set('name',name,access.name,'board.renamed');
  return {id:access.id,name};
 }
 if(field==='description') {
  if(typeof body.description!=='string'||[...body.description].length>16384) throw new Refused(400,'descriptionInvalid');
  const description=body.description.trim();
  await set('description',description,access.description,'board.described');
  return {id:access.id,description};
 }
 if(field==='visibility') {
  if(typeof body.visibility!=='string'||!visibilities.includes(/** @type {any} */(body.visibility))) throw new Refused(400,'visibilityInvalid');
  await set('visibility',body.visibility,access.visibility,'board.visibility');
  // Who reads the board changed: the boards showing a card of it as a mirror read again once this commits (#1688).
  if(body.visibility!==access.visibility) await mirrorsOfBoard(db,access.id);
  return {id:access.id,visibility:body.visibility};
 }
 if(field==='closed') {
  if(typeof body.closed!=='boolean') throw new Refused(400,'closedInvalid');
  if(body.closed!==access.closed) {
   await db.query(`update plan_board.boards set closed_at=${body.closed?'now()':'null'} where id=$1`,[access.id]);
   if(!body.closed) await scheduledAnew(db,access.id);
   await recordActivity(db,by,{board:access.id,kind:body.closed?'board.closed':'board.reopened',before:{closed:access.closed},after:{closed:body.closed}});
  }
  return {id:access.id,closed:body.closed};
 }
 const value=body[field];
 if(!/** @type {readonly unknown[]} */(boardSettings[/** @type {keyof typeof boardSettings} */(field)]).includes(value)) throw new Refused(400,'settingInvalid');
 // Card aging is a board feature (#1386): the board features panel turns it on and off, and its style is set here only
 // while it is on, kept for when it is turned on again.
 if(field==='cardAging') {
  if(value==='off') throw new Refused(400,'settingInvalid');
  if(access.settings.cardAging==='off') throw new Refused(403,'featureOff');
  await db.query('update plan_board.boards set aging_style=$2 where id=$1',[access.id,value]);
 }
 await set(settingColumns[/** @type {keyof typeof settingColumns} */(field)],value,access.settings[/** @type {keyof Settings} */(field)],'board.setting');
 return {id:access.id,[field]:value};
}

/** The most of a board's archived cards read at once, and the most items of its archive one act takes. */
export const archivedPage=1000;
/** @param {StoreFrame} frame */
export const boardMenuStore=({inCompany})=>({

  /**
   * One change to a board (#1381): its name or description, by its Members and Admins; its visibility (#1370), whether it
   * is closed, or one of its settings, by its Admins alone. Each is an activity entry with its before and after; a change
   * to what it already is writes nothing. A closed board takes no change but its reopening.
   * @param {Asker} by @param {string} boardId @param {Record<string,unknown>} body
   */
  changeBoard:(by,boardId,body)=>inCompany(by,async db=>{
   const asked=['name','description','visibility','closed',...Object.keys(settingColumns)].filter(field=>body[field]!==undefined);
   const [field]=asked;
   const access=await boardFor(db,by,boardId,field==='name'||field==='description'?'member':'admin',{closed:field==='closed'&&body.closed===false});
   if(asked.length!==1) throw new Refused(400,'oneChange');
   return boardChanged(db,by,access,field,body);
  }),

  /**
   * The person's star on a board they read (#1381): their own, so a starred board comes first in their list of boards.
   * It writes no activity. @param {Asker} by @param {string} boardId @param {{starred?:unknown}} body
   */
  star:(by,boardId,body)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   const access=await readBoard(db,by,boardId);
   if(typeof body.starred!=='boolean') throw new Refused(400,'starredInvalid');
   if(body.starred) await db.query('insert into plan_board.board_stars(company_id,board_id,person_id) values ($1,$2,$3) on conflict do nothing',[by.company,access.id,by.person]);
   else await db.query('delete from plan_board.board_stars where board_id=$1 and person_id=$2',[access.id,by.person]);
   return {id:access.id,starred:body.starred};
  }),
  /**
   * Whether the person watches a board they read (#1381), for the notifications a later ticket of #1365 sends: their own,
   * and an activity entry, as watching a list is. @param {Asker} by @param {string} boardId @param {{watching?:unknown}} body
   */
  watchBoard:(by,boardId,body)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   const access=await readBoard(db,by,boardId,{lock:true});
   if(typeof body.watching!=='boolean') throw new Refused(400,'watchingInvalid');
   const changed=body.watching
    ?await db.query('insert into plan_board.board_watchers(company_id,board_id,person_id) values ($1,$2,$3) on conflict do nothing returning board_id',[by.company,access.id,by.person])
    :await db.query('delete from plan_board.board_watchers where board_id=$1 and person_id=$2 returning board_id',[access.id,by.person]);
   if(changed.length) await recordActivity(db,by,{board:access.id,kind:body.watching?'board.watched':'board.unwatched',before:{watching:!body.watching},after:{watching:body.watching}});
   return {id:access.id,watching:body.watching};
  }),

  /**
   * A copy of a board the person reads (#1381), by the name and visibility given, its maker its first Admin: its
   * description, settings and background, its labels (#1683), its open lists in order with what is set on each, and,
   * unless `cards` is false, each one's open Plan cards whole (copies.mjs cardCopied, #4187). An uploaded
   * background is a file of the copy's own (#1774). Archived items stay behind. Each label, list and card made is an
   * activity entry of the copy, a list or card naming what it was copied from. Its template cards come with it unless
   * `templates` is false (#3704), with or without its other cards, each still a template. Only a person who makes boards copies one
   * (#1768): a Guest or a Company Viewer is refused before the board is read, as a board made from a template is.
   * @param {Asker} by @param {string} boardId @param {{name?:unknown,visibility?:unknown,cards?:unknown,templates?:unknown}} body
   * @returns {Promise<Board>}
   */
  copyBoard:(by,boardId,body)=>inCompany(by,async db=>{
   mayMakeBoards(by);
   // Locked, so a change made to the board meanwhile is copied whole or not at all.
   const source=await readBoard(db,by,boardId,{lock:true});
   const name=boardNameOf(body.name);
   // A copy is seen by whom its board is seen unless another audience is chosen: a private board's copy stays private.
   const visibility=body.visibility??source.visibility;
   if(typeof visibility!=='string'||!visibilities.includes(/** @type {any} */(visibility))) throw new Refused(400,'visibilityInvalid');
   if(body.cards!==undefined&&typeof body.cards!=='boolean') throw new Refused(400,'cardsInvalid');
   const keepCards=body.cards!==false;
   // Its template cards (#3704, Trello's Keep templates) come with it unless left out, its other cards left behind or not.
   if(body.templates!==undefined&&typeof body.templates!=='boolean') throw new Refused(400,'templatesInvalid');
   const keepTemplates=body.templates!==false;
   // Its uploaded background, read under the board's lock, is copied below as a file of the copy's own (#1774).
   const [ground]=await db.query('select background_file as file,background_type as type from plan_board.boards where id=$1',[source.id]);
   // Its background's colour, library photo or uploaded image comes too (#1382, #1774). Its features and Custom Fields
   // come too, and each card copied keeps its values (#1386).
   /** @type {(was:string,made:string)=>Promise<void>} */
   let valuesCopied=async()=>{};
   /** @type {Map<string,string>} */
   let labels=new Map();
   const row=await boardCopied(db,by,source.id,{name,visibility,columns:['description',...Object.values(settingColumns),...featureColumns,'background_colour','background_photo'],
    after:{name,visibility,copiedFrom:source.id,cards:keepCards,templates:keepTemplates},made:async board=>{
     valuesCopied=await copyFields(db,by,source.id,board);
     // An uploaded background is the copy's own file in the Company's folder, written by gtmworks's worker
     // (public.plan_board_file_writes), so deleting either board deletes only its own file.
     if(ground.file) {
      const [{file}]=await db.query('update plan_board.boards set background_file=gen_random_uuid(),background_type=$2 where id=$1 returning background_file as file',[board,ground.type]);
      await copyStored(db,by.company,ground.file,file);
     }
     // Its labels, each recorded on the copy, so a card copied with it keeps its labels mapped to the copy's (#1683).
     labels=await copyLabels(db,by,source.id,board);
    },eachList:async(from,copy,board)=>{
     if(!keepCards&&!keepTemplates) return;
     for(const original of await db.query('select id,template from plan_board.cards where list_id=$1 and archived_at is null and ($2 or template) order by position,created_at,id',[from,keepCards])) {
      if(!keepTemplates&&original.template) continue;
      // Whole, as a list's copy makes it (copies.mjs cardCopied, #4187): with its members who read the copy and the copy's own labels (#1683).
      const card=await cardRow(db,await cardCopied(db,by,original.id,{board,list:copy.id,labels}));
      await valuesCopied(original.id,card.id);
      await recordActivity(db,by,{board,list:copy.id,card:card.id,kind:'card.created',after:{name:card.name,list:copy.id,position:card.position,copiedFrom:original.id}});
     }
    }});
   return boardOf(row,roleOn(by,'admin'));
  }),
  /**
   * A closed board deleted for good by one of its Admins (#1381), with its lists, Plan cards and activity: 409 notClosed
   * for one still open. Whoever has it open is told, and their page says it is gone. @param {Asker} by @param {string} boardId
   */
  deleteBoard:(by,boardId)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin',{closed:true});
   if(!access.closed) throw new Refused(409,'notClosed');
   // The entry's row goes with the board, but its change reaches the pages open on it after the commit.
   await recordActivity(db,by,{board:access.id,kind:'board.deleted',before:{name:access.name}});
   await dropBoard(db,by.company,access.id);
   return {id:access.id};
  }),
  /**
   * A Member of the Company joins a board whose Company editing is on (#1381) as its Member, without asking: the role
   * they already act in there. @param {Asker} by @param {string} boardId
   */
  joinBoard:(by,boardId)=>inCompany(by,async db=>{
   if(!by.person) throw notFound();
   const access=await boardFor(db,by,boardId,'member');
   if(access.member) throw new Refused(409,'alreadyMember');
   // Joining unasked is what Company editing gives: a board without it, or a private one, is joined by invitation alone,
   // a Company Administrator's included. The join makes a Member, whatever else the person acts as there.
   if(!access.settings.companyEditing||access.visibility==='private') throw new Refused(403,'readOnly');
   const role='member';
   await db.query('insert into plan_board.members(company_id,board_id,person_id,role,added_by) values($1,$2,$3,$4,$3)',[by.company,access.id,by.person,role]);
   await db.query('delete from plan_board.join_requests where board_id=$1 and person_id=$2',[access.id,by.person]);
   await recordActivity(db,by,{board:access.id,kind:'member.joined',after:{person:by.person,role}});
   return {board:access.id,role};
  }),

  /**
   * A board's archived items (#1381), newest first: its archived Plan cards, each with its list, and its archived lists,
   * each with how many open cards it holds; with `q`, those whose name holds it, both folded. The cards come
   * `archivedPage` at a time: `next` is the cursor of those archived before them, when there are any, given back as `after`.
   * @param {Asker} by @param {string} boardId @param {{q?:string,after?:{at:string,id:string}}} [asked]
   */
  archived:(by,boardId,{q='',after}={})=>inCompany(by,async db=>{
   const access=await readBoard(db,by,boardId);
   return askedAs(q,async words=>{
   const said=likes(words);
   // A mirror (#1379) has no name of its own: it comes with the card it shows, as the person may see it.
   const rows=await db.query(`select to_char(c.archived_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "cursorAt",c.id,c.name,c.mirror_of as "mirrorOf",c.list_id as list,l.name as "listName",c.archived_at as "archivedAt",l.archived_at is not null as "listArchived"
    from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.archived_at is not null and ${foldedSql('c.name')} like all($2::text[])
     and ($3::timestamptz is null or c.archived_at<$3 or (c.archived_at=$3 and c.id>$4))
    order by c.archived_at desc,c.id limit $5`,[access.id,said,after?.at??null,after?.id??null,archivedPage+1]);
   const last=rows.length>archivedPage?rows[archivedPage-1]:null, next=last?{next:`${last.cursorAt}|${last.id}`}:{};
   const cards=await mirrored(db,by,rows.slice(0,archivedPage).map(row=>{ const card={...row}; delete card.cursorAt; return card; }));
   if(after) return {cards,lists:[],...next};
   const lists=await db.query(`select l.id,l.name,l.archived_at as "archivedAt",(select count(*)::int from plan_board.cards c where c.list_id=l.id and c.archived_at is null) as cards
    from plan_board.lists l where l.board_id=$1 and l.archived_at is not null and ${foldedSql('l.name')} like all($2::text[]) order by l.archived_at desc,l.id limit 1000`,[access.id,said]);
   return {cards,lists,...next};
   },found=>!found.cards.length&&!found.lists.length);
  },{snapshot:true}),
  /**
   * One act on items of a board's archive (#1381), by its Members and Admins: archived lists restored, archived Plan
   * cards restored or deleted for good, one or many at once (at most `archivedPage`). An item no longer in the archive is left as
   * it is; a card whose list is still archived is not restored (its list first), and is named in `waiting`. Lists are
   * restored before cards, so a card and its list restored together both come back. Each item is an activity entry.
   * @param {Asker} by @param {string} boardId @param {{act?:unknown,cards?:unknown,lists?:unknown}} body
   */
  archivedAct:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'member');
   if(body.act!=='restore'&&body.act!=='delete') throw new Refused(400,'actInvalid');
   const ids=(/** @type {unknown} */ value)=>{
    if(value===undefined) return [];
    if(!Array.isArray(value)||value.length>archivedPage||!value.every(one=>typeof one==='string'&&uuid.test(one))) throw new Refused(400,'itemsInvalid');
    return [...new Set(value.map(one=>/** @type {string} */(one).toLowerCase()))];
   };
   const cardIds=ids(body.cards), listIds=ids(body.lists);
   // A list leaves the board by its archive alone: it is restored, never deleted.
   if(body.act==='delete'&&listIds.length) throw new Refused(400,'actInvalid');
   if(!cardIds.length&&!listIds.length) throw new Refused(400,'itemsInvalid');
   const lists=listIds.length?await db.query(`update plan_board.lists set archived_at=null where board_id=$1 and id=any($2::uuid[]) and archived_at is not null returning id,position`,[access.id,listIds]):[];
   let listsBack=null;
   for(const list of lists) listsBack=await recordActivity(db,by,{board:access.id,list:list.id,kind:'list.restored',before:{archived:true},after:{archived:false}});
   const found=cardIds.length?await db.query(`select c.id,c.name,c.list_id as list,c.position,l.archived_at is not null as "listArchived" from plan_board.cards c
    join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.id=any($2::uuid[]) and c.archived_at is not null order by c.position,c.id`,[access.id,cardIds]):[];
   const done=[], waiting=[];
   /** The last change of each list a card came back to, told with where its cards stand after it (#4263). @type {Map<string,import('./frame.mjs').Change>} */
   const cardsBack=new Map();
   for(const card of found) {
    if(body.act==='delete') {
     // Written before the card goes, while its mirrors (#1379), which go with it, still name it, so their boards are told.
     await recordActivity(db,by,{board:access.id,list:card.list,card:card.id,kind:'card.deleted',before:{name:card.name,list:card.list}});
     // Its attachments' files go with it, and those its Agents' comments handed (#1384), listed for gtmworks's worker to
     // delete from storage (#1375); its description images by their rows' own trigger (#1719).
     const files=await db.query(`select file from plan_board.attachments where card_id=$1 and file is not null union all
      select f.file from plan_board.comment_files f join plan_board.comments c on c.id=f.comment_id where c.card_id=$1`,[card.id]);
     await withdrawMentions(db,'card_id',card.id);
     await withdrawActs(db,'card_id',card.id);
     await db.query('delete from plan_board.cards where id=$1',[card.id]);
     await listDropped(db,by.company,files.map(one=>one.file));
     done.push({id:card.id});
    } else if(card.listArchived) waiting.push(card.id);
    else {
     await db.query('update plan_board.cards set archived_at=null where id=$1',[card.id]);
     cardsBack.set(card.list,await recordActivity(db,by,{board:access.id,list:card.list,card:card.id,kind:'card.restored',before:{archived:true},after:{archived:false,list:card.list,position:card.position}}));
     done.push({id:card.id,list:card.list});
    }
   }
   // A card restored between others, or several restored at one place, may stand too close to tell apart.
   for(const [list,change] of cardsBack) await spreadAfter(db,change,'cards',list);
   if(listsBack) await spreadAfter(db,listsBack,'lists',access.id);
   return {act:body.act,lists:lists.map(list=>list.id),cards:done.map(card=>card.id),waiting};
  }),
});
