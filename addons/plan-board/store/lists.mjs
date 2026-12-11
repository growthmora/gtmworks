import { uuid } from '../contract.mjs';
import { withdrawMovedActs } from './acts.mjs';
import { Refused } from '../refused.mjs';
import { idOf, lockedBoard, lockedList, memberReads, notFound } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { refuseOff } from './features.mjs';
import { copyAttachments, copyChecklists, copyFiles, copyStickers, labelsThere, notErasing } from './copies.mjs';
import { origin, positionOf, spread, spreadAfter, step } from './positions.mjs';
import { cardRow, listColumns, mirrored, nameOf, locationColumns } from './rows.mjs';

// A board's lists and their menu (#1368, #1380, #1701): adding, renaming, moving, archiving and restoring a list, and
// copying it, moving it to another board, moving, sorting and archiving its cards.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** The colours a list may be given (#1380): gtmworks's own hues (DESIGN.md), by their names, as the database checks. */
const listColours=Object.freeze(['green','amber','red','violet','blue','sky','teal','rose','indigo','slate']);
/** The most open Plan cards a list's card limit may name. */
const largestLimit=5000;
/** The ways a list's Plan cards are sorted (#1380), each its order in SQL; a tie keeps the order they were in. */
const sorts=Object.freeze({
 newest:'c.created_at desc',
 oldest:'c.created_at',
 name:'c.name collate "und-x-icu"',
 due:'c.due_at nulls last',
});
/**
 * What a rule's sort key orders by (#1392), as SQL over the card `c`: its dates, name, age and votes; how long it has
 * been in its list (since the entry that made it there or moved it in); its first label in the board's order; its value
 * of one of the board's Custom Fields (a dropdown by its options' order); a date written in its name, as 2026-12-31 or
 * 31/12/2026. A card with nothing to sort by is last either way. @param {string} by @param {string} [field] a checked id
 */
const sortKey=(by,field)=>{
 switch(by) {
  case 'due': return 'c.due_at';
  case 'start': return 'c.start_at';
  case 'name': return 'c.name collate "und-x-icu"';
  case 'created': return 'c.created_at';
  case 'votes': return '(select count(*) from plan_board.card_votes v where v.card_id=c.id)';
  // The longer in the list, the earlier it came in: "up" is the newest arrival first, as "less time" comes first.
  case 'inList': return `(now()-coalesce((select max(a.at) from plan_board.activity a where a.card_id=c.id and a.kind in ('card.created','card.moved')
   and a.after->>'list'=c.list_id::text),c.created_at))`;
  case 'label': return `(select min(n.place) from plan_board.card_labels x join (select l.id,row_number() over (order by l.created_at,l.id) as place
   from plan_board.labels l where l.board_id=c.board_id) n on n.id=x.label_id where x.card_id=c.id)`;
  // One column for each kind of value, the field's own kind the only one not empty.
  case 'field': return ['v.number_value','v.date_value','(select o.position from plan_board.custom_field_options o where o.id=v.option_id)','v.text_value collate "und-x-icu"','v.checked']
   .map(value=>`(select ${value} from plan_board.card_field_values v where v.card_id=c.id and v.field_id='${field}'::uuid)`);
  // A date in the title, YYYY-MM-DD or DD/MM/YYYY; one its month has not (31/04/2027) is no date, not an error.
  case 'titleDate': {
   const iso=`(regexp_match(c.name,'(\\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])'))`, said=`(regexp_match(c.name,'(0?[1-9]|[12]\\d|3[01])/(0?[1-9]|1[0-2])/(\\d{4})'))`;
   return `coalesce(${dayOf(`${iso}[1]`,`${iso}[2]`,`${iso}[3]`)},${dayOf(`${said}[3]`,`${said}[2]`,`${said}[1]`)})`;
  }
  default: return null;
 }
};
/** A date of a year, month and day matched as text, or null when the month has no such day. @param {string} year @param {string} month @param {string} day */
const dayOf=(year,month,day)=>`case when ${day}::int<=extract(day from make_date(${year}::int,${month}::int,1)+interval '1 month'-interval '1 day')
 then make_date(${year}::int,${month}::int,${day}::int) end`;
const uuidOnly=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** One key of a rule's sort as SQL (its columns), up or down, or null. @param {unknown} key */
const ruleOrder=key=>{
 const {by,order,field}=/** @type {{by?:unknown,order?:unknown,field?:unknown}} */(key??{});
 if(typeof by!=='string'||(order!=='asc'&&order!=='desc')) return null;
 if(by==='field'&&(typeof field!=='string'||!uuidOnly.test(field))) return null;
 const columns=sortKey(by,/** @type {string} */(field));
 return columns&&[columns].flat().map(column=>`${column} ${order} nulls last`).join(',');
};
/** The order a sort asks for: a list menu's word, or a rule's `{by, order, field?, then?}`. @param {unknown} how @returns {string|null} */
const orderOf=how=>{
 if(typeof how==='string') return Object.hasOwn(sorts,how)?sorts[/** @type {keyof typeof sorts} */(how)]:null;
 const first=ruleOrder(how), then=/** @type {{then?:unknown}} */(how??{}).then;
 if(!first) return null;
 if(then===undefined||then===null) return first;
 const second=ruleOrder(then);
 return second&&`${first},${second}`;
};

/**
 * A list's open Plan cards sorted: by the date they were made, newest or oldest first, by name, or by due date (the
 * cards with none last); a rule's by its field, up or down (`ruleOrder`). The sort is one activity entry, with the order before and after; a sort that changes no card's
 * place writes nothing. In the transaction given: a rule's sort (#1392) is part of its run.
 * @param {Connection} db @param {Asker} by @param {string} listId @param {unknown} how @param {unknown} [onBoard]
 */
export async function sortList(db,by,listId,how,onBoard) {
 const list=await lockedList(db,by,listId,onBoard,{cards:'changed'});
 if(list.archivedAt) throw notFound();
 const order=orderOf(how);
 if(!order) throw new Refused(400,'sortInvalid');
 const was=(await db.query('select id from plan_board.cards c where list_id=$1 and archived_at is null order by position,created_at,id',[list.id])).map(row=>row.id);
 const now=(await db.query(`select id from plan_board.cards c where list_id=$1 and archived_at is null order by ${order},c.position,c.created_at,c.id`,[list.id])).map(row=>row.id);
 if(now.every((id,index)=>id===was[index])) return {cards:[]};
 const cards=await db.query(`update plan_board.cards t set position=$2::float8+(s.n-1)*$3::float8
  from unnest($4::uuid[]) with ordinality as s(id,n) where t.id=s.id and t.list_id=$1 returning t.id,t.position`,[list.id,origin,step,now]);
 cards.sort((a,b)=>a.position-b.position);
 await recordActivity(db,by,{board:list.board,list:list.id,kind:'list.sorted',before:{order:was},after:{by:how,order:now}});
 return {cards};
}

/** @param {StoreFrame} frame */
export const listsStore=({inCompany})=>({

  /** A new list at the end of a board. @param {Asker} by @param {string} boardId @param {{name?:unknown}} body */
  addList:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId,{lists:true});
   const name=nameOf(body.name,512);
   const [{last}]=await db.query('select max(position) as last from plan_board.lists where board_id=$1',[board]);
   const [list]=await db.query(`insert into plan_board.lists as l(company_id,board_id,name,position,created_by) values ($1,$2,$3,$4,$5) returning ${listColumns}`,[by.company,board,name,last===null?origin:last+step,by.person]);
   await recordActivity(db,by,{board,list:list.id,kind:'list.created',after:{name,position:list.position}});
   return {...list,watching:false,cards:[]};
  }),

  /**
   * One change to a list: its name; its position on its board, or on another board of the Company it moves to with its
   * Plan cards; whether it is archived; its colour; whether it is collapsed or pinned; its card limit; or whether the
   * asker watches it. Each is its own activity entry; a change to what it already is writes nothing.
   * @param {Asker} by @param {string} listId @param {Record<string,unknown>} body
   */
  changeList:(by,listId,body)=>inCompany(by,async db=>{
   const asked=['name','position','archived','colour','collapsed','pinned','cardLimit','watching'].filter(field=>body[field]!==undefined);
   // A move to another board names the board with the position there; anything else is one change at a time. A list
   // that is not there is missing whatever the body says.
   const oneChange=asked.length===1&&(body.board===undefined||asked[0]==='position');
   const [field]=asked;
   let list;
   /** @type {string|null} the board a list moves to, when it is another */
   let to=null;
   if(body.board!==undefined&&body.board!==null) {
    const [found]=await db.query('select l.board_id as board from plan_board.lists l where l.id=$1 and l.company_id=$2',[idOf(listId),by.company]);
    if(!found) throw notFound();
    if(!oneChange) throw new Refused(400,'oneChange');
    const target=typeof body.board==='string'&&uuid.test(body.board)?body.board.toLowerCase():null;
    if(!target) throw new Refused(400,'boardInvalid');
    // Both boards locked, always in the same order, so two lists crossing between them wait for each other in turn.
    for(const one of [found.board,target].sort()) {
     // Each locked as lockedBoard locks it (its place in the board's line taken then), and only when the person is a Member
     // or Admin of it (#1370); a board to move to that they do not read is no board they may name.
     try { await lockedBoard(db,by,one,{lists:true}); }
     catch(error) { throw one===target&&error instanceof Refused&&error.status===404?new Refused(400,'boardInvalid'):error; }
    }
    [list]=await db.query(`select ${listColumns},l.board_id as board from plan_board.lists l where l.id=$1`,[idOf(listId)]);
    // Moved to a third board while these were being locked: the page reads the board again.
    if(list.board!==found.board&&list.board!==target) throw new Refused(409,'changed');
    if(target!==list.board) to=target;
    // A board an Administrator asked to delete goes with what is on it (#1367): no list crosses between it and a board that
    // stays, so the erasure takes neither one made after the request nor one from before it that was carried out of reach.
    if(to) await notErasing(db,list.board,to);
   } else {
    list=await lockedList(db,by,listId);
    if(!oneChange) throw new Refused(400,'oneChange');
    // An archived list is out of the board: it is renamed, placed or restored, and nothing on its menu reaches it.
    if(list.archivedAt&&!['name','position','archived'].includes(field)) throw notFound();
   }
   const about={board:list.board,list:list.id};
   /** @type {Array<{id:string,position:number}>|null} */
   let spreadOut=null;
   /** @param {string} column @param {unknown} value @param {string} kind @param {string} name the field's name in the activity */
   const set=async(column,value,kind,name=field)=>{
    await db.query(`update plan_board.lists set ${column}=$2 where id=$1`,[list.id,value]);
    await recordActivity(db,by,{...about,kind,before:{[name]:list[field]},after:{[name]:value}});
   };
   if(field==='name') {
    const name=nameOf(body.name,512);
    if(name!==list.name) await set('name',name,'list.renamed');
   } else if(field==='position') {
    const position=positionOf(body.position);
    if(to) {
     if(list.archivedAt) throw notFound();
     // Its Plan cards follow it (their board is the list's, on update cascade), with their members and reminders; its
     // activity stays the history of both. A label is its board's: each card takes the one of the same name and colour on
     // the board it goes to, made there when there is none (#1372).
     const labelled=await db.query(`delete from plan_board.card_labels x using plan_board.cards c
      where c.id=x.card_id and c.list_id=$1 returning x.card_id as card,x.label_id as label`,[list.id]);
     // Its acts withdrawn before it moves: a Run that ended first keeps its offer, one that ends after offers nothing.
     if(to!==list.board) await withdrawMovedActs(db,{list:list.id});
     await db.query('update plan_board.lists set board_id=$2,position=$3 where id=$1',[list.id,to,position]);
     await labelsThere(db,by,to,labelled);
     const moved={before:{board:list.board,position:list.position},after:{board:to,position}};
     await recordActivity(db,by,{...about,kind:'list.moved',...moved});
     await recordActivity(db,by,{board:to,list:list.id,kind:'list.moved',...moved});
     spreadOut=await spread(db,'lists',to);
    } else if(position!==list.position) {
     await db.query('update plan_board.lists set position=$2 where id=$1',[list.id,position]);
     const change=await recordActivity(db,by,{...about,kind:'list.moved',before:{position:list.position},after:{position}});
     spreadOut=await spreadAfter(db,change,'lists',list.board);
    }
   } else if(field==='archived') {
    if(typeof body.archived!=='boolean') throw new Refused(400,'archivedInvalid');
    if(body.archived!==Boolean(list.archivedAt)) {
     await db.query(`update plan_board.lists set archived_at=${body.archived?'now()':'null'} where id=$1`,[list.id]);
     await recordActivity(db,by,{...about,kind:body.archived?'list.archived':'list.restored',before:{archived:!body.archived},after:{archived:body.archived}});
    }
   } else if(field==='colour') {
    if(body.colour!==null&&!listColours.includes(/** @type {any} */(body.colour))) throw new Refused(400,'colourInvalid');
    if(body.colour!==list.colour) await set('colour',body.colour,'list.colourChanged');
   } else if(field==='collapsed'||field==='pinned') {
    if(typeof body[field]!=='boolean') throw new Refused(400,`${field}Invalid`);
    if(body[field]!==list[field]) await set(field,body[field],`list.${field==='collapsed'?body[field]?'collapsed':'expanded':body[field]?'pinned':'unpinned'}`);
   } else if(field==='cardLimit') {
    const limit=body.cardLimit;
    if(limit!==null&&!(Number.isInteger(limit)&&/** @type {number} */(limit)>=1&&/** @type {number} */(limit)<=largestLimit)) throw new Refused(400,'limitInvalid');
    // A board with List Limits off sets no limit (#2449): each list keeps the one it had, for when it is turned on again.
    await refuseOff(db,list.board,'listLimits');
    if(limit!==list.cardLimit) await set('card_limit',limit,'list.limitChanged');
   } else {
    if(typeof body.watching!=='boolean') throw new Refused(400,'watchingInvalid');
    const changed=body.watching
     ?await db.query('insert into plan_board.list_watchers(company_id,list_id,person_id) values ($1,$2,$3) on conflict do nothing returning list_id',[by.company,list.id,by.person])
     :await db.query('delete from plan_board.list_watchers where list_id=$1 and person_id=$2 returning list_id',[list.id,by.person]);
    if(changed.length) await recordActivity(db,by,{...about,kind:body.watching?'list.watched':'list.unwatched',before:{watching:!body.watching},after:{watching:body.watching}});
   }
   const [changed]=await db.query(`select ${listColumns},l.board_id as board,exists(select 1 from plan_board.list_watchers w where w.list_id=l.id and w.person_id=$2) as watching
    from plan_board.lists l where l.id=$1`,[list.id,by.person]);
   return spreadOut?{...changed,spreadOut}:changed;
  }),

  /**
   * A copy of a list, by the name given, right after it on its board, with a copy of each of its open Plan cards in the
   * same order, with their attachments (each file its own stored copy, #1375), covers and stickers; its colour and card
   * limit come with it. The copy is an activity entry, and so is each card made.
   * @param {Asker} by @param {string} listId @param {{name?:unknown,board?:unknown}} body
   */
  copyList:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId,body.board);
   if(list.archivedAt) throw notFound();
   const name=nameOf(body.name,512);
   const [{next}]=await db.query('select min(position) as next from plan_board.lists where board_id=$1 and position>$2',[list.board,list.position]);
   const position=next===null?list.position+step:(list.position+next)/2;
   const [copy]=await db.query(`insert into plan_board.lists as l(company_id,board_id,name,position,colour,card_limit,created_by) values ($1,$2,$3,$4,$5,$6,$7) returning ${listColumns}`,
    [by.company,list.board,name,position,list.colour,list.cardLimit,by.person]);
   await recordActivity(db,by,{board:list.board,list:copy.id,kind:'list.copied',before:{list:list.id,name:list.name},after:{name,position}});
   // Each card copied on its own, so its entry names the very card it was copied from.
   const cards=[];
   for(const source of await db.query('select id,cover_attachment from plan_board.cards where list_id=$1 and archived_at is null order by position,created_at,id',[list.id])) {
    // With its dates, its members and its labels (#1372), and its description (#1373), whose images are copied as the new
    // card's own files and named so in it; a template stays one, and a mirror shows the same card (#1379); its location (#1389).
    const [made]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,start_at,due_at,complete,repeat,repeat_zone,reminder,description,template,mirror_of,cover_colour,cover_photo,cover_size,${locationColumns},created_by)
     select company_id,board_id,$2,name,position,start_at,due_at,complete,repeat,repeat_zone,reminder,description,template,mirror_of,cover_colour,cover_photo,cover_size,${locationColumns},$3 from plan_board.cards where id=$1 returning id`,[source.id,copy.id,by.person]);
    // Only the members the card shows (#1698, #2074, memberReads): one who no longer reads the board keeps their place on the
    // card copied from, not on its copy.
    await db.query(`insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by,added_at)
     select m.company_id,m.board_id,$2,m.person_id,$3,m.added_at from plan_board.card_members m join plan_board.cards s on s.id=m.card_id
     where m.card_id=$1 and ${memberReads('s')}`,[source.id,made.id,by.person]);
    await db.query(`insert into plan_board.card_labels(company_id,board_id,card_id,label_id)
     select company_id,board_id,$2,label_id from plan_board.card_labels where card_id=$1`,[source.id,made.id]);
    await copyFiles(db,source.id,made.id,by.person);
    // Its attachments (#1375), each file copied in the storage as the copy's own (#1719), and its cover made from the
    // copy's attachment when it is one; a cover's colour, size or library photo (#1775) came with the row; its stickers
    // (#1375) come with it where they stand.
    const attachments=await copyAttachments(db,by.company,source.id,made.id,by.person);
    if(source.cover_attachment&&attachments.has(source.cover_attachment)) await db.query('update plan_board.cards set cover_attachment=$2 where id=$1',[made.id,attachments.get(source.cover_attachment)]);
    await copyStickers(db,by.company,source.id,made.id);
    // And its checklists, each item ticked or not with its own member and due date (#1374).
    await copyChecklists(db,by,source.id,made.id);
    const card=await cardRow(db,made.id);
    await recordActivity(db,by,{board:list.board,list:copy.id,card:card.id,kind:'card.created',after:{name:card.name,list:copy.id,position:card.position,copiedFrom:source.id}});
    cards.push(card);
   }
   const spreadOut=await spread(db,'lists',list.board);
   const [made]=spreadOut?await db.query(`select ${listColumns} from plan_board.lists l where l.id=$1`,[copy.id]):[copy];
   return {...made,watching:false,cards:await mirrored(db,by,cards),...spreadOut?{spreadOut}:{}};
  }),

  /**
   * Every open Plan card of a list moved to the end of another open list of its board, in the order they were in; each
   * card moved is an activity entry.
   * @param {Asker} by @param {string} listId @param {{list?:unknown,board?:unknown}} body
   */
  moveAllCards:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId,body.board);
   if(list.archivedAt) throw notFound();
   if(typeof body.list!=='string'||!uuid.test(body.list)) throw new Refused(400,'listInvalid');
   const [target]=await db.query('select id from plan_board.lists where id=$1 and board_id=$2 and archived_at is null and id<>$3',[body.list.toLowerCase(),list.board,list.id]);
   if(!target) throw new Refused(400,'listInvalid');
   const [{last}]=await db.query('select max(position) as last from plan_board.cards where list_id=$1 and archived_at is null',[target.id]);
   const cards=await db.query('select id,position from plan_board.cards where list_id=$1 and archived_at is null order by position,created_at,id',[list.id]);
   /** @type {Array<{id:string,position:number}>} */
   const moved=[];
   for(const [index,card] of cards.entries()) {
    const position=last===null?origin+index*step:last+(index+1)*step;
    await db.query('update plan_board.cards set list_id=$2,position=$3 where id=$1',[card.id,target.id,position]);
    await recordActivity(db,by,{board:list.board,list:target.id,card:card.id,kind:'card.moved',before:{list:list.id,position:card.position},after:{list:target.id,position}});
    moved.push({id:card.id,position});
   }
   return {list:target.id,cards:moved};
  }),

  /**
   * A list's open Plan cards sorted: by the date they were made, newest or oldest first, by name, or by due date (the
   * cards with none last). The sort is one activity entry, with the order before and after; a sort that changes no
   * card's place writes nothing.
   * @param {Asker} by @param {string} listId @param {{by?:unknown,board?:unknown}} body
   */
  sortCards:(by,listId,body)=>inCompany(by,db=>sortList(db,by,listId,body.by,body.board)),

  /**
   * A list's open Plan cards archived: all of them, or only the complete ones. Each card archived is an activity entry.
   * @param {Asker} by @param {string} listId @param {{which?:unknown,board?:unknown}} body
   */
  archiveCards:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId,body.board,{cards:'changed'});
   if(list.archivedAt) throw notFound();
   if(body.which!=='all'&&body.which!=='complete') throw new Refused(400,'whichInvalid');
   const cards=await db.query(`update plan_board.cards set archived_at=now() where list_id=$1 and archived_at is null${body.which==='complete'?' and complete':''} returning id`,[list.id]);
   for(const card of cards) {
    await recordActivity(db,by,{board:list.board,list:list.id,card:card.id,kind:'card.archived',before:{archived:false},after:{archived:true}});
   }
   return {cards:cards.map(card=>card.id)};
  }),
});
