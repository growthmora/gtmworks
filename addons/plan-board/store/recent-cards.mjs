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
/** @typedef {import('./frame.mjs').Connection} Connection */
/** How many recent cards the search box offers. */
const recentCards=4;
/** Whether the asking person reads a board. @param {string} board */
const reads=board=>`exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf(board)})`;

/** @param {StoreFrame} frame */
export const recentCardsStore=({inCompany})=>({
  /** The person opened a Plan card they read: it is the latest of their recent cards. @param {Asker} by @param {string} card */
  cardViewed:(by,card)=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor||typeof card!=='string'||!uuid.test(card)) return {viewed:false};
   const made=await db.query(`insert into plan_board.card_views(company_id,card_id,person_id) select $1,c.id,$2 from plan_board.cards c
    where c.id=$3 and c.company_id=$1 and ${reads('c.board_id')}
    on conflict (card_id,person_id) do update set viewed_at=greatest(plan_board.card_views.viewed_at,excluded.viewed_at) returning card_id`,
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

  /** What the person opened or attached lately, for Attachment › Recent (#2551, recentAttachable). @param {Asker} by @param {{card?:unknown}} [asked] */
  recentToAttach:(by,asked={})=>inCompany(by,async db=>!by.person||by.role===visitor?[]:recentAttachable(db,by,asked),{snapshot:true}),
});

/** How many recent things Attachment › Recent offers (#2551). */
const recentToAttach=8;
/**
 * What the person opened or attached lately, for the open card's Attachment › Recent (#2551, spec #2350): the Plan cards
 * they opened (card_views, Recent cards' own record, never the card being attached to), the boards they opened (Home's
 * board_views) and the links they attached, each only while they still read it, open, in their Company, newest first, at
 * most `recentToAttach` in all. A Company Viewer reads theirs too, though they attach nothing. @param {Connection} db @param {Asker} by
 * @param {{card?:unknown}} [asked] the card being attached to
 * @returns {Promise<Array<{kind:'card'|'board'|'link',id:string|null,name:string,url:string|null,board:{id:string,name:string}|null,at:string}>>}
 */
export async function recentAttachable(db,by,{card}={}) {
 const except=typeof card==='string'&&uuid.test(card)?card.toLowerCase():null;
 const rows=await db.query(`select * from (
   (select 'card' as kind,c.id::text as id,c.name,null as url,json_build_object('id',b.id,'name',b.name) as board,v.viewed_at as at
    from plan_board.card_views v join plan_board.cards c on c.id=v.card_id join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
    where v.company_id=$1 and v.person_id=$2 and c.id is distinct from $3::uuid and c.archived_at is null and c.mirror_of is null and l.archived_at is null and b.closed_at is null and ${reads('c.board_id')}
    order by v.viewed_at desc limit $4)
   union all
   (select 'board',o.id::text,o.name,null,null,v.viewed_at from plan_board.board_views v join plan_board.boards o on o.id=v.board_id
    where v.company_id=$1 and v.person_id=$2 and o.closed_at is null and o.drawer_of is null and ${reads('o.id')} order by v.viewed_at desc limit $4)
   union all
   (select 'link',null,x.name,x.url,null,x.at from (select distinct on (a.url) a.url,a.name,a.created_at as at from plan_board.attachments a
     where a.company_id=$1 and a.created_by=$2 and a.url is not null and ${reads('a.board_id')} order by a.url,a.created_at desc) x order by x.at desc limit $4)
  ) recent order by at desc,kind,coalesce(id,url) limit $4`,[by.company,by.person,except,recentToAttach]);
 return rows.map(row=>({kind:row.kind,id:row.id,name:row.name??'',url:row.url,board:row.board,at:/** @type {string} */(iso(row.at))}));
}
