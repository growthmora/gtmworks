import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { uuid } from './contract.mjs';
import { Refused } from './refused.mjs';

// The Plan board's data (#1367, ADR 0045 item 2): a schema of its own in gtmworks's database, `plan_board`, reached by the
// Add-on's own role, which reaches nothing of gtmworks's but the Companies its rows belong to. So a backup of the install
// holds the boards and a restore puts them back. Its tables are made by its own migrations (./migrations), each applied
// once, in name order, when the container starts; every table they make is on supabase/register.json under the Add-on.
//
// A board holds lists and Plan cards (#1368, spec #1365), and every change people make is written to the board's
// activity in the same transaction as the change itself, with who made it, when, and the values before and after. Every
// read and write runs in a transaction that tells the database the Company the gate said the person is in
// (plan_board.company): the tables' policies let it reach that Company's rows alone, and each query names it too.
//
// A list's menu (#1380) acts on the whole list: copies it, moves it on its board or to another board of the Company with
// its Plan cards, moves, sorts or archives all its cards, and sets its colour, collapse, pin, card limit and who watches
// it; each act is an activity entry, and an act that changes each card is an entry for each card.
const here=dirname(fileURLToPath(import.meta.url));
const migrationsAt=join(here,'migrations');

/** @typedef {{id:string,name:string,madeAt:string}} Board */

// Where lists and Plan cards stand, as the REA reading records it (data-model.md): a number, the first at 2^47 and each
// added at the end at the end's number plus 16384; one moved or added between two stands at the number between them.
/** The position of the first list of a board, or the first Plan card of a list. */
const origin=2**47;
/** The step after the last one a list or Plan card added at the end is given. */
const step=16384;
/** Two neighbours closer than this are spread again: a double at 2^47 still tells apart numbers 1/32 apart. */
const closest=1;

const notFound=()=>new Refused(404,'notFound');
/** A name as kept: trimmed, its lines joined (a Plan card's name is one line), and within its length. @param {unknown} value @param {number} longest */
function nameOf(value,longest) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s*[\r\n]+\s*/g,' ').trim();
 if(!name) throw new Refused(400,'nameMissing');
 if([...name].length>longest) throw new Refused(400,'nameTooLong');
 return name;
}
/** A position a move sends: a number above nothing. @param {unknown} value */
function positionOf(value) {
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0) throw new Refused(400,'positionInvalid');
 return value;
}
/** An id from an address, or the missing page. @param {string} id */
const idOf=id=>{ if(!uuid.test(id)) throw notFound(); return id.toLowerCase(); };

/** Who is asking and where: the gate's person and Company (contract.mjs). @typedef {{person:string,company:string}} Asker */
/** A connection inside a transaction: its rows for a query. @typedef {{query:(text:string,values?:unknown[])=>Promise<any[]>}} Connection */

/**
 * One change, written to the activity in the transaction that made it.
 * @param {Connection} db @param {Asker} by
 * @param {{board:string,kind:string,list?:string|null,card?:string|null,before?:object|null,after?:object|null}} entry
 */
const recordActivity=(db,by,{board,kind,list=null,card=null,before=null,after=null})=>db.query(
 'insert into plan_board.activity(company_id,board_id,list_id,card_id,person_id,kind,before,after) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)',
 [by.company,board,list,card,by.person,kind,before,after]);

const listColumns='l.id,l.name,l.position,l.archived_at as "archivedAt",l.colour,l.collapsed,l.pinned,l.card_limit as "cardLimit"';
const cardColumns='c.id,c.list_id as "list",c.name,c.position,c.complete,c.due_at as "due"';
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
/** Where positions are counted: a board's lists (archived ones keep their place to come back to), or a list's open Plan cards. */
const ordered=Object.freeze({
 lists:{table:'plan_board.lists',owner:'board_id',open:'true'},
 cards:{table:'plan_board.cards',owner:'list_id',open:'archived_at is null'},
});
/**
 * After a list or a Plan card took a position, the ones beside it are spread out again, in the same order, when two came
 * too close to tell apart (after many dropped into the same gap, or added at the top). It is not a person's change, so it
 * writes no activity; the answer carries where each one stands now, for the page to put them there.
 * @param {Connection} db @param {keyof typeof ordered} kind @param {string} owner the board or the list
 * @returns {Promise<Array<{id:string,position:number}>|null>} each one's new position, or null when none moved
 */
async function spread(db,kind,owner) {
 const {table,owner:column,open}=ordered[kind];
 const order='order by position,created_at,id';
 const positions=(await db.query(`select position from ${table} where ${column}=$1 and ${open} ${order}`,[owner])).map(row=>row.position);
 if(!positions.some((position,index)=>index===0?position<closest:position-positions[index-1]<closest)) return null;
 return db.query(`update ${table} t set position=$2::float8+(s.n-1)*$3::float8
  from (select id,row_number() over (${order}) as n from ${table} where ${column}=$1 and ${open}) s where t.id=s.id
  returning t.id,t.position`,[owner,origin,step]);
}
/** @param {{id:string,name:string,made_at:Date}} row @returns {Board} */
const boardOf=row=>({id:row.id,name:row.name,madeAt:row.made_at.toISOString()});

/** @param {string} url the Add-on role's connection (PLAN_BOARD_DATABASE_URL) */
export function boardStore(url) {
 // The activity's ids are bigints, which are numbers the page pages by: well within a double.
 const pool=new pg.Pool({connectionString:url,max:5,types:{getTypeParser:(oid,format)=>oid===20?Number:pg.types.getTypeParser(oid,format)}});
 pool.on('error',()=>{});
 /**
  * A transaction in a Company: the database lets it reach that Company's rows alone (the policies of the Add-on's
  * tables), and each query names the Company too.
  * @template T @param {string} company @param {(db:Connection)=>Promise<T>} work @returns {Promise<T>}
  */
 const inCompany=async(company,work)=>{
  const client=await pool.connect();
  try {
   await client.query('begin');
   await client.query("select set_config('plan_board.company',$1,true)",[company]);
   const done=await work({query:async(text,values)=>(await client.query(text,values)).rows});
   await client.query('commit');
   return done;
  } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
  finally { client.release(); }
 };
 /** The board, locked for the change, when it is the Company's. @param {Connection} db @param {Asker} by @param {string} id */
 const lockedBoard=async(db,by,id)=>{
  const [board]=await db.query('select id from plan_board.boards where id=$1 and company_id=$2 for update',[idOf(id),by.company]);
  if(!board) throw notFound();
  return board.id;
 };
 /**
  * A list of a board of the Company, its board locked for the change.
  * @param {Connection} db @param {Asker} by @param {string} id @param {unknown} [onBoard] the board the page asked from
  */
 const lockedList=async(db,by,id,onBoard)=>{
  const [found]=await db.query('select l.board_id as board from plan_board.lists l where l.id=$1 and l.company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  await lockedBoard(db,by,found.board);
  // Read once the board is locked, so a change that waited for another starts from what that one left.
  const [list]=await db.query(`select ${listColumns},l.board_id as board from plan_board.lists l where l.id=$1`,[idOf(id)]);
  // Moved to another board before the lock was taken: the lock held is not its board's, and the page reads it again.
  if(list.board!==found.board) throw new Refused(409,'changed');
  // Asked from the board the page shows, when it names one: a list moved away from it since is not acted on there unseen.
  if(onBoard!==undefined&&onBoard!==null&&(typeof onBoard!=='string'||onBoard.toLowerCase()!==list.board)) throw new Refused(409,'changed');
  return list;
 };
 return {
  /** Applies every migration the database does not hold yet, one Add-on at a time. */
  async migrate() {
   const client=await pool.connect();
   try {
    await client.query('begin');
    await client.query("select pg_advisory_xact_lock(hashtextextended('plan_board migrations',0))");
    await client.query('create table if not exists plan_board.migrations (name text primary key, applied_at timestamptz not null default now())');
    const {rows}=await client.query('select name from plan_board.migrations');
    const held=new Set(rows.map(row=>row.name));
    for(const name of readdirSync(migrationsAt).filter(file=>file.endsWith('.sql')).sort()) {
     if(held.has(name)) continue;
     await client.query(readFileSync(join(migrationsAt,name),'utf8'));
     await client.query('insert into plan_board.migrations(name) values($1)',[name]);
    }
    await client.query('commit');
   } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
   finally { client.release(); }
  },
  /** A Company's boards, oldest first. @param {string} company @returns {Promise<Board[]>} */
  boards:company=>inCompany(company,async db=>(await db.query('select id,name,made_at from plan_board.boards where company_id=$1 order by made_at,id',[company])).map(boardOf)),
  /** One board of a Company, or null. @param {string} company @param {string} id @returns {Promise<Board|null>} */
  async board(company,id) {
   if(!uuid.test(id)) return null;
   const [row]=await inCompany(company,db=>db.query('select id,name,made_at from plan_board.boards where company_id=$1 and id=$2',[company,id.toLowerCase()]));
   return row?boardOf(row):null;
  },
  /** A new board of a Company, made by a person, in the board's activity. @param {string} company @param {string} person @param {string} name @returns {Promise<Board>} */
  make:(company,person,name)=>inCompany(company,async db=>{
   const [row]=await db.query('insert into plan_board.boards(company_id,name,made_by) values($1,$2,$3) returning id,name,made_at',[company,name,person]);
   await recordActivity(db,{company,person},{board:row.id,kind:'board.created',after:{name}});
   return boardOf(row);
  }),

  /**
   * A board with its open lists in order, the pinned ones first, each with its open cards in order and whether the asker
   * watches it, and its archived lists.
   * @param {Asker} by @param {string} id
   */
  contents:(by,id)=>inCompany(by.company,async db=>{
   const [board]=await db.query('select id,name from plan_board.boards where id=$1 and company_id=$2',[idOf(id),by.company]);
   if(!board) throw notFound();
   const lists=await db.query(`select ${listColumns},exists(select 1 from plan_board.list_watchers w where w.list_id=l.id and w.person_id=$2) as watching
    from plan_board.lists l where l.board_id=$1 order by l.pinned desc,l.position,l.created_at,l.id`,[board.id,by.person]);
   const cards=await db.query(`select ${cardColumns} from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.archived_at is null and l.archived_at is null order by c.position,c.created_at,c.id`,[board.id]);
   const open=lists.filter(list=>!list.archivedAt).map(list=>({...list,cards:cards.filter(card=>card.list===list.id)}));
   return {...board,lists:open,archivedLists:lists.filter(list=>list.archivedAt)};
  }),

  /** A new list at the end of a board. @param {Asker} by @param {string} boardId @param {{name?:unknown}} body */
  addList:(by,boardId,body)=>inCompany(by.company,async db=>{
   const board=await lockedBoard(db,by,boardId);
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
  changeList:(by,listId,body)=>inCompany(by.company,async db=>{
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
     const [locked]=await db.query('select id from plan_board.boards where id=$1 and company_id=$2 for update',[one,by.company]);
     if(!locked) throw one===target?new Refused(400,'boardInvalid'):notFound();
    }
    [list]=await db.query(`select ${listColumns},l.board_id as board from plan_board.lists l where l.id=$1`,[idOf(listId)]);
    // Moved to a third board while these were being locked: the page reads the board again.
    if(list.board!==found.board&&list.board!==target) throw new Refused(409,'changed');
    if(target!==list.board) to=target;
    // A board an Administrator asked to delete goes with what is on it (#1367): no list crosses between it and a board that
    // stays, so the erasure takes neither one made after the request nor one from before it that was carried out of reach.
    if(to) {
     const erasing=await db.query(`select b.id from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id
      and e.addon='plan-board' and e.erased_at is null and b.made_at<=e.requested_at where b.id=any($1::uuid[])`,[[list.board,to]]);
     if(erasing.length===1) throw new Refused(409,'erasing');
    }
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
     // Its Plan cards follow it (their board is the list's, on update cascade); its activity stays the history of both.
     await db.query('update plan_board.lists set board_id=$2,position=$3 where id=$1',[list.id,to,position]);
     const moved={before:{board:list.board,position:list.position},after:{board:to,position}};
     await recordActivity(db,by,{...about,kind:'list.moved',...moved});
     await recordActivity(db,by,{board:to,list:list.id,kind:'list.moved',...moved});
     spreadOut=await spread(db,'lists',to);
    } else if(position!==list.position) {
     await db.query('update plan_board.lists set position=$2 where id=$1',[list.id,position]);
     await recordActivity(db,by,{...about,kind:'list.moved',before:{position:list.position},after:{position}});
     spreadOut=await spread(db,'lists',list.board);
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
   * same order; its colour and card limit come with it. The copy is an activity entry, and so is each card made.
   * @param {Asker} by @param {string} listId @param {{name?:unknown,board?:unknown}} body
   */
  copyList:(by,listId,body)=>inCompany(by.company,async db=>{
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
   for(const source of await db.query('select id from plan_board.cards where list_id=$1 and archived_at is null order by position,created_at,id',[list.id])) {
    const [card]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,due_at,complete,created_by)
     select company_id,board_id,$2,name,position,due_at,complete,$3 from plan_board.cards where id=$1 returning ${cardColumns}`,[source.id,copy.id,by.person]);
    await recordActivity(db,by,{board:list.board,list:copy.id,card:card.id,kind:'card.created',after:{name:card.name,list:copy.id,position:card.position,copiedFrom:source.id}});
    cards.push(card);
   }
   const spreadOut=await spread(db,'lists',list.board);
   const [made]=spreadOut?await db.query(`select ${listColumns} from plan_board.lists l where l.id=$1`,[copy.id]):[copy];
   return {...made,watching:false,cards,...spreadOut?{spreadOut}:{}};
  }),

  /**
   * Every open Plan card of a list moved to the end of another open list of its board, in the order they were in; each
   * card moved is an activity entry.
   * @param {Asker} by @param {string} listId @param {{list?:unknown,board?:unknown}} body
   */
  moveAllCards:(by,listId,body)=>inCompany(by.company,async db=>{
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
  sortCards:(by,listId,body)=>inCompany(by.company,async db=>{
   const list=await lockedList(db,by,listId,body.board);
   if(list.archivedAt) throw notFound();
   const order=typeof body.by==='string'&&Object.hasOwn(sorts,body.by)?sorts[/** @type {keyof typeof sorts} */(body.by)]:null;
   if(!order) throw new Refused(400,'sortInvalid');
   const was=(await db.query('select id from plan_board.cards c where list_id=$1 and archived_at is null order by position,created_at,id',[list.id])).map(row=>row.id);
   const now=(await db.query(`select id from plan_board.cards c where list_id=$1 and archived_at is null order by ${order},c.position,c.created_at,c.id`,[list.id])).map(row=>row.id);
   if(now.every((id,index)=>id===was[index])) return {cards:[]};
   const cards=await db.query(`update plan_board.cards t set position=$2::float8+(s.n-1)*$3::float8
    from unnest($4::uuid[]) with ordinality as s(id,n) where t.id=s.id and t.list_id=$1 returning t.id,t.position`,[list.id,origin,step,now]);
   cards.sort((a,b)=>a.position-b.position);
   await recordActivity(db,by,{board:list.board,list:list.id,kind:'list.sorted',before:{order:was},after:{by:body.by,order:now}});
   return {cards};
  }),

  /**
   * A list's open Plan cards archived: all of them, or only the complete ones. Each card archived is an activity entry.
   * @param {Asker} by @param {string} listId @param {{which?:unknown,board?:unknown}} body
   */
  archiveCards:(by,listId,body)=>inCompany(by.company,async db=>{
   const list=await lockedList(db,by,listId,body.board);
   if(list.archivedAt) throw notFound();
   if(body.which!=='all'&&body.which!=='complete') throw new Refused(400,'whichInvalid');
   const cards=await db.query(`update plan_board.cards set archived_at=now() where list_id=$1 and archived_at is null${body.which==='complete'?' and complete':''} returning id`,[list.id]);
   for(const card of cards) {
    await recordActivity(db,by,{board:list.board,list:list.id,card:card.id,kind:'card.archived',before:{archived:false},after:{archived:true}});
   }
   return {cards:cards.map(card=>card.id)};
  }),

  /**
   * A new Plan card in an open list: at its end (the default), at its top, or at the position between two of its cards
   * that the composer below a card sends.
   * @param {Asker} by @param {string} listId @param {{name?:unknown,at?:unknown,position?:unknown}} body
   */
  addCard:(by,listId,body)=>inCompany(by.company,async db=>{
   const list=await lockedList(db,by,listId);
   if(list.archivedAt) throw notFound();
   const name=nameOf(body.name,16384);
   if(body.at!==undefined&&body.at!=='top'&&body.at!=='end') throw new Refused(400,'atInvalid');
   if(body.at!==undefined&&body.position!==undefined) throw new Refused(400,'oneChange');
   const [{first,last}]=await db.query('select min(position) as first,max(position) as last from plan_board.cards where list_id=$1 and archived_at is null',[list.id]);
   const position=body.position!==undefined?positionOf(body.position):first===null?origin:body.at==='top'?first/2:last+step;
   const [card]=await db.query(`insert into plan_board.cards as c(company_id,board_id,list_id,name,position,created_by) values ($1,$2,$3,$4,$5,$6) returning ${cardColumns}`,[by.company,list.board,list.id,name,position,by.person]);
   await recordActivity(db,by,{board:list.board,list:list.id,card:card.id,kind:'card.created',after:{name,list:list.id,position}});
   const spreadOut=await spread(db,'cards',list.id);
   if(!spreadOut) return card;
   const [made]=await db.query(`select ${cardColumns} from plan_board.cards c where c.id=$1`,[card.id]);
   return {...made,spreadOut};
  }),

  /**
   * A Plan card moved: to a position in its own list or in another open list of its board. A card in an archived list
   * is out of the board, and is not moved out of it.
   * @param {Asker} by @param {string} cardId @param {{list?:unknown,position?:unknown}} body
   */
  moveCard:(by,cardId,body)=>inCompany(by.company,async db=>{
   const [found]=await db.query('select c.board_id as board from plan_board.cards c where c.id=$1 and c.company_id=$2',[idOf(cardId),by.company]);
   if(!found) throw notFound();
   await lockedBoard(db,by,found.board);
   // Read once the board is locked, so a move that waited for another starts from where that one left the card.
   const [card]=await db.query(`select c.id,c.board_id as board,c.list_id as list,c.position from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.id=$1 and c.archived_at is null and l.archived_at is null`,[idOf(cardId)]);
   if(!card) throw notFound();
   // Its list moved to another board before the lock was taken.
   if(card.board!==found.board) throw new Refused(409,'changed');
   const position=positionOf(body.position);
   const target=body.list===undefined?card.list:typeof body.list==='string'?idOf(body.list):(()=>{ throw new Refused(400,'listInvalid'); })();
   const [list]=await db.query('select id from plan_board.lists where id=$1 and board_id=$2 and archived_at is null',[target,card.board]);
   if(!list) throw new Refused(400,'listInvalid');
   /** @type {Array<{id:string,position:number}>|null} */
   let spreadOut=null;
   if(target!==card.list||position!==card.position) {
    await db.query('update plan_board.cards set list_id=$2,position=$3 where id=$1',[card.id,target,position]);
    await recordActivity(db,by,{board:card.board,list:target,card:card.id,kind:'card.moved',before:{list:card.list,position:card.position},after:{list:target,position}});
    spreadOut=await spread(db,'cards',target);
   }
   const [moved]=await db.query(`select ${cardColumns} from plan_board.cards c where c.id=$1`,[card.id]);
   return spreadOut?{...moved,spreadOut}:moved;
  }),

  /**
   * A board's activity, newest first: each change with its author (their name as gtmworks has it now), its time, what it
   * was about and the values before and after.
   * @param {Asker} by @param {string} boardId @param {{before?:number,limit?:number}} [page]
   */
  activity:(by,boardId,{before,limit=50}={})=>inCompany(by.company,async db=>{
   const [board]=await db.query('select id from plan_board.boards where id=$1 and company_id=$2',[idOf(boardId),by.company]);
   if(!board) throw notFound();
   return db.query(`select a.id,a.kind,a.at,a.list_id as list,a.card_id as card,a.before,a.after,
     json_build_object('id',a.person_id,'name',p.name) as person
    from plan_board.activity a left join plan_board.people p on p.person_id=a.person_id and p.company_id=$2
    where a.board_id=$1 and ($3::bigint is null or a.id<$3) order by a.id desc limit $4`,[board.id,by.company,before??null,Math.min(Math.max(limit,1),200)]);
  }),
  /**
   * Deletes each Company's boards an Administrator asked to delete (#1367, public.addon_erasures): the boards made before
   * the request, so a board made after the Add-on was installed again stays, and marks it erased with how many went.
   * gtmworks only records the request; this role, which owns the boards, deletes them. @returns {Promise<number>} requests done
   */
  async erase() {
   const client=await pool.connect();
   try {
    await client.query('begin');
    const {rows}=await client.query("select id from public.addon_erasures where addon='plan-board' and erased_at is null order by id for update skip locked");
    // A board whose insert began before the request may not have committed yet: the lock waits for every insert under
    // way, so the delete below sees it.
    if(rows.length) await client.query('lock table plan_board.boards in share mode');
    for(const row of rows) {
     // The boards' policies let a transaction reach one Company's rows at a time: this request's. A board's lists, Plan
     // cards and activity go with it.
     await client.query("select set_config('plan_board.company',company_id::text,true) from public.addon_erasures where id=$1",[row.id]);
     // The cutoff stays in Postgres, to the microsecond: a JavaScript Date would round it to the millisecond.
     const gone=await client.query(`delete from plan_board.boards b using public.addon_erasures e
      where e.id=$1 and b.company_id=e.company_id and b.made_at<=e.requested_at`,[row.id]);
     await client.query('update public.addon_erasures set erased_at=now(),boards=$2 where id=$1',[row.id,gone.rowCount??0]);
    }
    await client.query('commit');
    return rows.length;
   } catch(error) { await client.query('rollback').catch(()=>{}); throw error; }
   finally { client.release(); }
  },
  end:()=>pool.end(),
 };
}
