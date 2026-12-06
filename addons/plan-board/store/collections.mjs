import { guest, visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { idOf, makesBoards, notFound, readBoard, readsBoardOf } from './access.mjs';
import { nameOf } from './rows.mjs';

// Board collections (#1383, spec #1365 story 23): the Company's named groups of boards. Its Members see them and filter
// its boards page by one; a Member who makes boards makes, renames and deletes one, and puts a board they read in it or
// takes it out. A Guest, who reaches the boards they are on alone, sees none.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** A collection as it is listed: its name and the boards in it that the person reads. @typedef {{id:string,name:string,boards:string[]}} Collection */

/** A collection's name as kept: its spaces folded, 1 to 100 characters. @param {unknown} value */
const collectionName=value=>nameOf(typeof value==='string'?value.replace(/\s+/g,' '):value,100);
/** Refused unless the person makes boards. @param {Asker} by */
const changer=by=>{ if(!by.person||by.role===visitor) throw notFound(); if(!makesBoards(by)) throw new Refused(403,'readOnly'); };
/**
 * The Company's collection `id`, locked for the change, or the missing page. @param {Connection} db @param {Asker} by @param {string} id
 * @returns {Promise<{id:string,name:string}>}
 */
const lockedCollection=async(db,by,id)=>{
 const [found]=await db.query('select id,name from plan_board.collections where id=$1 and company_id=$2 for update',[idOf(id),by.company]);
 if(!found) throw notFound();
 return found;
};

/** @param {StoreFrame} frame */
export const collectionsStore=({inCompany})=>({
  /**
   * The Company's collections by their names, each with the boards in it that the person reads, as the boards page lists
   * the Company's boards (store/boards.mjs): none for a Guest or a visitor. @param {Asker} by @returns {Promise<Collection[]>}
   */
  collections:by=>by.role===guest||by.role===visitor||!by.person?Promise.resolve([]):inCompany(by,db=>db.query(`select c.id,c.name,
   coalesce((select array_agg(b.id order by b.made_at,b.id) from plan_board.collection_boards x join plan_board.boards b on b.id=x.board_id
    where x.collection_id=c.id and exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf('x.board_id')})),'{}') as boards
   from plan_board.collections c where c.company_id=$1 order by lower(c.name),c.made_at,c.id`,[by.company,by.person]),{snapshot:true}),
  /** A new collection of the Company, by its name. @param {Asker} by @param {{name?:unknown}} body @returns {Promise<Collection>} */
  makeCollection:(by,body)=>inCompany(by,async db=>{
   changer(by);
   const name=collectionName(body.name);
   const [made]=await db.query('insert into plan_board.collections(company_id,name,made_by) values ($1,$2,$3) returning id,name',[by.company,name,by.person]);
   return {...made,boards:[]};
  }),
  /** A collection renamed. @param {Asker} by @param {string} id @param {{name?:unknown}} body */
  renameCollection:(by,id,body)=>inCompany(by,async db=>{
   changer(by);
   const found=await lockedCollection(db,by,id);
   const name=collectionName(body.name);
   await db.query('update plan_board.collections set name=$2 where id=$1',[found.id,name]);
   return {id:found.id,name};
  }),
  /** A collection deleted: its boards stay, in no collection the less. @param {Asker} by @param {string} id */
  deleteCollection:(by,id)=>inCompany(by,async db=>{
   changer(by);
   const found=await lockedCollection(db,by,id);
   await db.query('delete from plan_board.collections where id=$1',[found.id]);
   return {id:found.id};
  }),
  /**
   * A board the person reads put in a collection, or taken out of it; putting it where it already is, or taking it from
   * where it is not, changes nothing. @param {Asker} by @param {string} id @param {string} boardId @param {boolean} inIt
   */
  collect:(by,id,boardId,inIt)=>inCompany(by,async db=>{
   changer(by);
   const found=await lockedCollection(db,by,id);
   const board=await readBoard(db,by,boardId);
   // A person's Drawer (#1394) is theirs alone: it is in none of the Company's collections.
   if(inIt&&board.drawer) throw new Refused(400,'boardInvalid');
   if(inIt) await db.query(`insert into plan_board.collection_boards(company_id,collection_id,board_id,added_by) values ($1,$2,$3,$4)
    on conflict do nothing`,[by.company,found.id,board.id,by.person]);
   else await db.query('delete from plan_board.collection_boards where collection_id=$1 and board_id=$2',[found.id,board.id]);
   return {collection:found.id,board:board.id,in:inIt};
  }),
});
