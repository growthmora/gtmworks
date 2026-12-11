import { uuid, visitor } from '../contract.mjs';
import { readsBoardOf } from './access.mjs';
import { iso } from './rows.mjs';

// Recent cards (#2451, spec #2350): the Plan cards a person opened lately, theirs alone, offered by the search box before
// anything is typed, the latest first, as the reference's "Recent cards". A card is noted when its board's page opens it
// (its own address, or the open card on a board), only while the person reads its board; and offered only while they
// still read it, open, on an open list of an open board of their Company, so a card they may no longer read, or one of
// another Company (the policy's), never shows. A card's move to another board moves its note with it.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** How many recent cards the search box offers. */
const recentCards=4;
/** Whether the asking person reads a board. @param {string} board */
const reads=board=>`exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf(board)})`;

/** @param {StoreFrame} frame */
export const recentCardsStore=({inCompany})=>({
  /** The person opened a Plan card they read: it is the latest of their recent cards. @param {Asker} by @param {string} card */
  cardViewed:(by,card)=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor||typeof card!=='string'||!uuid.test(card)) return {viewed:false};
   const made=await db.query(`insert into plan_board.card_views(company_id,card_id,board_id,person_id) select $1,c.id,c.board_id,$2 from plan_board.cards c
    where c.id=$3 and c.company_id=$1 and ${reads('c.board_id')}
    on conflict (card_id,person_id) do update set board_id=excluded.board_id,viewed_at=greatest(plan_board.card_views.viewed_at,excluded.viewed_at) returning card_id`,
    [by.company,by.person,card.toLowerCase()]);
   return {viewed:made.length>0};
  }),

  /**
   * The cards the person opened lately that they still read, the latest first, at most `limit`: each with its list and
   * board, for the search box's line. @param {Asker} by @param {{limit?:number}} [options]
   * @returns {Promise<Array<{id:string,name:string,viewedAt:string,list:{id:string,name:string},board:{id:string,name:string,drawer:boolean}}>>}
   */
  recentCards:(by,{limit=recentCards}={})=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor) return [];
   const rows=await db.query(`select c.id,c.name,v.viewed_at as "viewedAt",l.id as "listId",l.name as "listName",b.id as "boardId",b.name as "boardName",b.drawer_of is not null as drawer
    from plan_board.card_views v join plan_board.cards c on c.id=v.card_id join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
    where v.company_id=$1 and v.person_id=$2 and c.archived_at is null and c.mirror_of is null and l.archived_at is null and b.closed_at is null and ${reads('c.board_id')}
    order by v.viewed_at desc,c.id limit $3`,[by.company,by.person,limit]);
   return rows.map(row=>({id:row.id,name:row.name,viewedAt:/** @type {string} */(iso(row.viewedAt)),list:{id:row.listId,name:row.listName},board:{id:row.boardId,name:row.boardName,drawer:row.drawer}}));
  },{snapshot:true}),
});
