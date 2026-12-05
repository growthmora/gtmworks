import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { uuid } from './contract.mjs';

// What the Plan board holds, in gtmworks's database (#1368, spec #1365): boards, lists and Plan cards, and the activity
// record every change is written to in the same transaction as the change itself, with who made it, when, and the values
// before and after. Every read and write names the Company the gate said the person is in, so no board of another
// Company is ever reached.

// Where lists and Plan cards stand, as the REA reading records it (data-model.md): a number, the first at 2^47 and each
// added at the end at the end's number plus 16384; one moved or added between two stands at the number between them.
/** The position of the first list of a board, or the first Plan card of a list. */
const origin=2**47;
/** The step after the last one a list or Plan card added at the end is given. */
const step=16384;
/** Two neighbours closer than this are spread again: a double at 2^47 still tells apart numbers 1/32 apart. */
const closest=1;

/**
 * The Add-on's migrations (migrations/*.sql, in name order), each applied once, in one transaction, and recorded in
 * plan_board.schema_migrations. Two Add-ons starting at once wait for each other on a lock.
 * @param {import('./postgres.mjs').Pool} pool @param {string} folder
 * @returns {Promise<string[]>} the migrations applied now
 */
export async function migrate(pool,folder) {
 const names=readdirSync(folder).filter(name=>/^\d{4}_[a-z0-9_]+\.sql$/.test(name)).sort();
 return pool.transaction(async db=>{
  await db.query("select pg_advisory_xact_lock(hashtext('plan_board.schema_migrations'))");
  await db.query('create table if not exists plan_board.schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done=new Set((await db.query('select name from plan_board.schema_migrations')).map(row=>row.name));
  const applied=[];
  for(const name of names) {
   if(done.has(name)) continue;
   await db.script(readFileSync(join(folder,name),'utf8'));
   await db.query('insert into plan_board.schema_migrations(name) values ($1)',[name]);
   applied.push(name);
  }
  return applied;
 });
}

/** A request the store refuses, with the HTTP status and the word the page shows for it. */
export class Refused extends Error {
 /** @param {number} status @param {string} reason */
 constructor(status,reason) { super(reason); this.status=status; this.reason=reason; }
}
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
/** @typedef {import('./postgres.mjs').Connection} Connection */

/**
 * One change, written to the activity in the transaction that made it.
 * @param {Connection} db @param {Asker} by
 * @param {{board:string,kind:string,list?:string|null,card?:string|null,before?:object|null,after?:object|null}} entry
 */
const recordActivity=(db,by,{board,kind,list=null,card=null,before=null,after=null})=>db.query(
 'insert into plan_board.activity(company_id,board_id,list_id,card_id,person_id,kind,before,after) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)',
 [by.company,board,list,card,by.person,kind,before,after]);

const listColumns='l.id,l.name,l.position,l.archived_at as "archivedAt"';
const cardColumns='c.id,c.list_id as "list",c.name,c.position';
/** Where positions are counted: a board's lists (archived ones keep their place to come back to), or a list's open Plan cards. */
const rows=Object.freeze({
 lists:{table:'plan_board.lists',owner:'board_id',open:'true'},
 cards:{table:'plan_board.cards',owner:'list_id',open:'archived_at is null'},
});
/**
 * After a list or a Plan card took a position, the ones beside it are spread out again, in the same order, when two came
 * too close to tell apart (after many dropped into the same gap, or added at the top). It is not a person's change, so it
 * writes no activity; the answer carries where each one stands now, for the page to put them there.
 * @param {Connection} db @param {keyof typeof rows} kind @param {string} owner the board or the list
 * @returns {Promise<Array<{id:string,position:number}>|null>} each one's new position, or null when none moved
 */
async function spread(db,kind,owner) {
 const {table,owner:column,open}=rows[kind];
 const order=`order by position,created_at,id`;
 const positions=(await db.query(`select position from ${table} where ${column}=$1 and ${open} ${order}`,[owner])).map(row=>row.position);
 if(!positions.some((position,index)=>index===0?position<closest:position-positions[index-1]<closest)) return null;
 return db.query(`update ${table} t set position=$2::float8+(s.n-1)*$3::float8
  from (select id,row_number() over (${order}) as n from ${table} where ${column}=$1 and ${open}) s where t.id=s.id
  returning t.id,t.position`,[owner,origin,step]);
}

/** The Plan board's reads and writes over a pool of connections. @param {import('./postgres.mjs').Pool} pool */
export function boardStore(pool) {
 /**
  * A transaction in the asker's Company: the database lets it reach that Company's rows alone (the policies of the
  * Add-on's tables), and each query names the Company too.
  * @template T @param {Asker} by @param {(db:Connection)=>Promise<T>} work @returns {Promise<T>}
  */
 const inCompany=(by,work)=>pool.transaction(async db=>{
  await db.query("select set_config('plan_board.company',$1,true)",[by.company]);
  return work(db);
 });
 /** The board, locked for the change, when it is the Company's. @param {Connection} db @param {Asker} by @param {string} id */
 const lockedBoard=async(db,by,id)=>{
  const [board]=await db.query('select id from plan_board.boards where id=$1 and company_id=$2 for update',[idOf(id),by.company]);
  if(!board) throw notFound();
  return board.id;
 };
 /** A list of a board of the Company, its board locked for the change. @param {Connection} db @param {Asker} by @param {string} id */
 const lockedList=async(db,by,id)=>{
  const [found]=await db.query('select l.board_id as board from plan_board.lists l join plan_board.boards b on b.id=l.board_id where l.id=$1 and b.company_id=$2',[idOf(id),by.company]);
  if(!found) throw notFound();
  await lockedBoard(db,by,found.board);
  // Read once the board is locked, so a change that waited for another starts from what that one left.
  const [list]=await db.query(`select ${listColumns},l.board_id as board from plan_board.lists l where l.id=$1`,[idOf(id)]);
  return list;
 };
 return {
  /** The Company's boards, oldest first. @param {Asker} by */
  boards:by=>inCompany(by,db=>db.query('select id,name,created_at as "createdAt" from plan_board.boards where company_id=$1 order by created_at,id',[by.company])),

  /** A new board, named. @param {Asker} by @param {{name?:unknown}} body */
  makeBoard:(by,body)=>inCompany(by,async db=>{
   const name=nameOf(body.name,512);
   const [board]=await db.query('insert into plan_board.boards(company_id,name,created_by) values ($1,$2,$3) returning id,name,created_at as "createdAt"',[by.company,name,by.person]);
   await recordActivity(db,by,{board:board.id,kind:'board.created',after:{name}});
   return board;
  }),

  /** A board with its open lists in order, each with its open cards in order, and its archived lists. @param {Asker} by @param {string} id */
  board:(by,id)=>inCompany(by,async db=>{
   const [board]=await db.query('select id,name from plan_board.boards where id=$1 and company_id=$2',[idOf(id),by.company]);
   if(!board) throw notFound();
   const lists=await db.query(`select ${listColumns} from plan_board.lists l where l.board_id=$1 order by l.position,l.created_at,l.id`,[board.id]);
   const cards=await db.query(`select ${cardColumns} from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.archived_at is null and l.archived_at is null order by c.position,c.created_at,c.id`,[board.id]);
   const open=lists.filter(list=>!list.archivedAt).map(list=>({...list,cards:cards.filter(card=>card.list===list.id)}));
   return {...board,lists:open,archivedLists:lists.filter(list=>list.archivedAt)};
  }),

  /** A new list at the end of a board. @param {Asker} by @param {string} boardId @param {{name?:unknown}} body */
  addList:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId);
   const name=nameOf(body.name,512);
   const [{last}]=await db.query('select max(position) as last from plan_board.lists where board_id=$1',[board]);
   const [list]=await db.query(`insert into plan_board.lists as l(company_id,board_id,name,position,created_by) values ($1,$2,$3,$4,$5) returning ${listColumns}`,[by.company,board,name,last===null?origin:last+step,by.person]);
   await recordActivity(db,by,{board,list:list.id,kind:'list.created',after:{name,position:list.position}});
   return {...list,cards:[]};
  }),

  /**
   * One change to a list: its name, its position on the board, or whether it is archived. Each is its own activity
   * entry; a change to what it already is writes nothing.
   * @param {Asker} by @param {string} listId @param {{name?:unknown,position?:unknown,archived?:unknown}} body
   */
  changeList:(by,listId,body)=>inCompany(by,async db=>{
   const list=await lockedList(db,by,listId);
   const asked=['name','position','archived'].filter(field=>body[/** @type {'name'} */(field)]!==undefined);
   if(asked.length!==1) throw new Refused(400,'oneChange');
   const about={board:list.board,list:list.id};
   /** @type {Array<{id:string,position:number}>|null} */
   let spreadOut=null;
   if(body.name!==undefined) {
    const name=nameOf(body.name,512);
    if(name!==list.name) {
     await db.query('update plan_board.lists set name=$2 where id=$1',[list.id,name]);
     await recordActivity(db,by,{...about,kind:'list.renamed',before:{name:list.name},after:{name}});
    }
   } else if(body.position!==undefined) {
    const position=positionOf(body.position);
    if(position!==list.position) {
     await db.query('update plan_board.lists set position=$2 where id=$1',[list.id,position]);
     await recordActivity(db,by,{...about,kind:'list.moved',before:{position:list.position},after:{position}});
     spreadOut=await spread(db,'lists',list.board);
    }
   } else {
    if(typeof body.archived!=='boolean') throw new Refused(400,'archivedInvalid');
    if(body.archived!==Boolean(list.archivedAt)) {
     await db.query(`update plan_board.lists set archived_at=${body.archived?'now()':'null'} where id=$1`,[list.id]);
     await recordActivity(db,by,{...about,kind:body.archived?'list.archived':'list.restored',before:{archived:!body.archived},after:{archived:body.archived}});
    }
   }
   const [changed]=await db.query(`select ${listColumns} from plan_board.lists l where l.id=$1`,[list.id]);
   return spreadOut?{...changed,spreadOut}:changed;
  }),

  /**
   * A new Plan card in an open list: at its end (the default), at its top, or at the position between two of its cards
   * that the composer below a card sends.
   * @param {Asker} by @param {string} listId @param {{name?:unknown,at?:unknown,position?:unknown}} body
   */
  addCard:(by,listId,body)=>inCompany(by,async db=>{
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
  moveCard:(by,cardId,body)=>inCompany(by,async db=>{
   const [found]=await db.query('select c.board_id as board from plan_board.cards c join plan_board.boards b on b.id=c.board_id where c.id=$1 and b.company_id=$2',[idOf(cardId),by.company]);
   if(!found) throw notFound();
   await lockedBoard(db,by,found.board);
   // Read once the board is locked, so a move that waited for another starts from where that one left the card.
   const [card]=await db.query(`select c.id,c.board_id as board,c.list_id as list,c.position from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.id=$1 and c.archived_at is null and l.archived_at is null`,[idOf(cardId)]);
   if(!card) throw notFound();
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
  activity:(by,boardId,{before,limit=50}={})=>inCompany(by,async db=>{
   const [board]=await db.query('select id from plan_board.boards where id=$1 and company_id=$2',[idOf(boardId),by.company]);
   if(!board) throw notFound();
   return db.query(`select a.id,a.kind,a.at,a.list_id as list,a.card_id as card,a.before,a.after,
     json_build_object('id',a.person_id,'name',p.name) as person
    from plan_board.activity a left join plan_board.people p on p.person_id=a.person_id and p.company_id=$2
    where a.board_id=$1 and ($3::bigint is null or a.id<$3) order by a.id desc limit $4`,[board.id,by.company,before??null,Math.min(Math.max(limit,1),200)]);
  }),
 };
}
/** @typedef {ReturnType<typeof boardStore>} BoardStore */
