import { hasDrawer } from '../contract.mjs';
import { firstLabels } from '../labels.mjs';
import { Refused } from '../refused.mjs';
import { recordActivity } from './activity.mjs';
import { origin } from './positions.mjs';
import { cardColumns, cardOf, labelColumns, mirrored } from './rows.mjs';

// A person's Drawer (#1394, spec #1365 story 83; GLOSSARY.md: Drawer / الدرج): their own private place for Plan cards
// that have no board yet. It is a board of one list that names its owner (migrations/0014_drawer_planner.sql), so its
// cards are Plan cards like any other: opened at their own address, given dates, checklists and comments, and moved to a
// board and a list by the move every Plan card has (store/cards.mjs changeCard). Its owner alone reads and changes it,
// a Company Administrator included (store/access.mjs), and it is never listed among the Company's boards.
//
// A Member of the Company with a Role that writes has a Drawer, made the first time they open it. A Company Viewer, who
// changes nothing, and a Guest, who reaches only the boards they are on, have none.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The name a Drawer and its list are stored under; the page shows the person's own word for it (`drawer`). */
const named='Drawer';

/**
 * The person's Drawer and its one open list, made with its first list and the six unnamed labels every board starts with
 * the first time it is asked for. Two first openings at once make one: the second waits on the first's row and finds it.
 * A Drawer whose list was archived gets a new one. @param {Connection} db @param {Asker} by
 * @returns {Promise<{board:string,list:string}>}
 */
async function drawerOf(db,by) {
 const [made]=await db.query(`insert into plan_board.boards(company_id,name,made_by,visibility,drawer_of) values($1,$3,$2,'private',$2)
  on conflict (company_id,drawer_of) where drawer_of is not null do nothing returning id`,[by.company,by.person,named]);
 const board=made?.id??(await db.query('select id from plan_board.boards where company_id=$1 and drawer_of=$2',[by.company,by.person]))[0].id;
 // A Drawer made before an Administrator asked to delete the Company's Plan board data (#1367) is about to go: it takes
 // nothing more, as a board about to go takes no file (store/attachments.mjs).
 const erasing=await db.query(`select 1 from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id
  and e.addon='plan-board' and e.erased_at is null and b.made_at<=e.requested_at where b.id=$1`,[board]);
 if(erasing.length) throw new Refused(409,'erasing');
 if(made) {
  await db.query(`insert into plan_board.labels(company_id,board_id,colour,created_by,created_at)
   select $1,$2,colour,$3,now()+n*interval '1 microsecond' from unnest($4::text[]) with ordinality as first(colour,n)`,[by.company,board,by.person,firstLabels]);
  await recordActivity(db,by,{board,kind:'board.created',after:{name:named,visibility:'private'}});
 }
 await db.query('select id from plan_board.boards where id=$1 for update',[board]);
 db.took(board);
 const [list]=await db.query('select id from plan_board.lists where board_id=$1 and archived_at is null order by position,created_at,id limit 1',[board]);
 if(list) return {board,list:list.id};
 const [first]=await db.query(`insert into plan_board.lists(company_id,board_id,name,position,created_by) values($1,$2,$5,$3,$4) returning id,position`,[by.company,board,origin,by.person,named]);
 await recordActivity(db,by,{board,list:first.id,kind:'list.created',after:{name:named,position:first.position}});
 return {board,list:first.id};
}

/** @param {StoreFrame} frame */
export const drawerStore=({inCompany})=>({
  /**
   * The person's Drawer: its board and list, its open Plan cards in their order (a card is added at its top, store/cards.mjs
   * addCard `at` top) and its labels, which its cards are filtered by. Made the first time it is asked for.
   * @param {Asker} by
   */
  drawer:by=>inCompany(by,async db=>{
   if(!by.person||!hasDrawer(by.role)) throw new Refused(403,'noDrawer');
   const {board,list}=await drawerOf(db,by);
   const cards=await db.query(`select ${cardColumns} from plan_board.cards c where c.list_id=$1 and c.archived_at is null order by c.position,c.created_at,c.id`,[list]);
   const labels=await db.query(`select ${labelColumns} from plan_board.labels where board_id=$1 order by created_at,id`,[board]);
   // A mirror card shows its card's name only while the person reads that card's board (rows.mjs mirrored).
   return {board,list,cards:(await mirrored(db,by,cards.map(cardOf))),labels};
  }),
});
