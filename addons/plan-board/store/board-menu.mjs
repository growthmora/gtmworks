import { boardSettings, uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { boardFor, boardOf, mayMakeBoards, notFound, readBoard, readsBoard, roleOn, settingColumns, visibilities } from './access.mjs';
import { recordActivity, mirrorsOfBoard } from './activity.mjs';
import { withdrawActs } from './acts.mjs';
import { scheduledAnew } from './automation.mjs';
import { withdrawMentions } from './comments.mjs';
import { boardCopied, copyLabels, copyStored, listDropped } from './copies.mjs';
import { copyFields } from './custom-fields.mjs';
import { featureColumns } from './features.mjs';
import { spread } from './positions.mjs';
import { cardColumns, mirrored, nameOf, locationColumns } from './rows.mjs';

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
   * unless `cards` is false, each one's open Plan cards with their dates, members and labels (#1683). An uploaded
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
      const [card]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,start_at,due_at,complete,repeat,repeat_zone,reminder,${locationColumns},template,created_by)
       select company_id,$2,$3,name,position,start_at,due_at,complete,repeat,repeat_zone,reminder,${locationColumns},template,$4 from plan_board.cards where id=$1 returning ${cardColumns}`,[original.id,board,copy.id,by.person]);
      // Its members, those who read the copy (#1683), and its labels, the copy's own (#1683), as a list's copy keeps them.
      await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by,added_at)
       select m.company_id,$2,$3,m.person_id,$4,m.added_at from plan_board.card_members m
       where m.card_id=$1 and exists(select 1 from plan_board.people p where p.company_id=m.company_id and p.person_id=m.person_id and ${readsBoard})`,[original.id,board,card.id,by.person]);
      await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
       select $1,$2,$3,t.made from plan_board.card_labels x join unnest($5::uuid[],$6::uuid[]) as t(was,made) on t.was=x.label_id where x.card_id=$4`,
       [by.company,board,card.id,original.id,[...labels.keys()],[...labels.values()]]);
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
   * each with how many open cards it holds; with `q`, those whose name holds it, in any case.
   * @param {Asker} by @param {string} boardId @param {string} [q]
   */
  archived:(by,boardId,q='')=>inCompany(by,async db=>{
   const access=await readBoard(db,by,boardId);
   const said=q.replace(/\s+/g,' ').trim();
   // A mirror (#1379) has no name of its own: it comes with the card it shows, as the person may see it.
   const cards=await mirrored(db,by,await db.query(`select c.id,c.name,c.mirror_of as "mirrorOf",c.list_id as list,l.name as "listName",c.archived_at as "archivedAt",l.archived_at is not null as "listArchived"
    from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.archived_at is not null and ($2='' or strpos(lower(c.name),lower($2))>0)
    order by c.archived_at desc,c.id limit 1000`,[access.id,said]));
   const lists=await db.query(`select l.id,l.name,l.archived_at as "archivedAt",(select count(*)::int from plan_board.cards c where c.list_id=l.id and c.archived_at is null) as cards
    from plan_board.lists l where l.board_id=$1 and l.archived_at is not null and ($2='' or strpos(lower(l.name),lower($2))>0) order by l.archived_at desc,l.id limit 1000`,[access.id,said]);
   return {cards,lists};
  },{snapshot:true}),
  /**
   * One act on items of a board's archive (#1381), by its Members and Admins: archived lists restored, archived Plan
   * cards restored or deleted for good, one or many at once (at most 1000). An item no longer in the archive is left as
   * it is; a card whose list is still archived is not restored (its list first), and is named in `waiting`. Lists are
   * restored before cards, so a card and its list restored together both come back. Each item is an activity entry.
   * @param {Asker} by @param {string} boardId @param {{act?:unknown,cards?:unknown,lists?:unknown}} body
   */
  archivedAct:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'member');
   if(body.act!=='restore'&&body.act!=='delete') throw new Refused(400,'actInvalid');
   const ids=(/** @type {unknown} */ value)=>{
    if(value===undefined) return [];
    if(!Array.isArray(value)||value.length>1000||!value.every(one=>typeof one==='string'&&uuid.test(one))) throw new Refused(400,'itemsInvalid');
    return [...new Set(value.map(one=>/** @type {string} */(one).toLowerCase()))];
   };
   const cardIds=ids(body.cards), listIds=ids(body.lists);
   // A list leaves the board by its archive alone: it is restored, never deleted.
   if(body.act==='delete'&&listIds.length) throw new Refused(400,'actInvalid');
   if(!cardIds.length&&!listIds.length) throw new Refused(400,'itemsInvalid');
   const lists=listIds.length?await db.query(`update plan_board.lists set archived_at=null where board_id=$1 and id=any($2::uuid[]) and archived_at is not null returning id,position`,[access.id,listIds]):[];
   for(const list of lists) await recordActivity(db,by,{board:access.id,list:list.id,kind:'list.restored',before:{archived:true},after:{archived:false}});
   const found=cardIds.length?await db.query(`select c.id,c.name,c.list_id as list,c.position,l.archived_at is not null as "listArchived" from plan_board.cards c
    join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.id=any($2::uuid[]) and c.archived_at is not null order by c.position,c.id`,[access.id,cardIds]):[];
   const done=[], waiting=[];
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
     await recordActivity(db,by,{board:access.id,list:card.list,card:card.id,kind:'card.restored',before:{archived:true},after:{archived:false,list:card.list,position:card.position}});
     done.push({id:card.id,list:card.list});
    }
   }
   // A card restored between others, or several restored at one place, may stand too close to tell apart.
   if(body.act==='restore') for(const list of new Set(done.map(card=>/** @type {string} */(card.list)))) await spread(db,'cards',list);
   if(body.act==='restore'&&lists.length) await spread(db,'lists',access.id);
   return {act:body.act,lists:lists.map(list=>list.id),cards:done.map(card=>card.id),waiting};
  }),
});
