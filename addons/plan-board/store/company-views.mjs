import { uuid, visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { memberReads, notFound, readsBoardOf } from './access.mjs';
import { iso } from './rows.mjs';

// Company views (#1389, spec #1365 story 74): a table or a calendar of the open Plan cards across the boards a person
// picks, among the open boards of the Company they read (a Guest's are the boards they are on, a Drawer is nobody's
// but its owner's and is not among them). The boards picked and the view are the person's own
// (plan_board.company_views), kept so the page opens on them again; until they pick, every board they read is picked.
// What is shown is read from the boards each time: a board picked that they no longer read, closed or deleted shows
// nothing and is no longer offered.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The views of Company views, the first the one a person starts in. */
export const companyViews=Object.freeze(/** @type {const} */(['table','calendar']));
/** The most boards a person picks, and the most cards the views show at once (`more` says there are others). */
const mostBoards=100, mostCards=2000;
/** Whether the person reads the board the SQL `board` names, as plan_board.people $1 (Company) and $2 (person). @param {string} board */
// readsBoardOf names its own boards `b`, so the board passed is never aliased `b`.
const reads=board=>`exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf(board)})`;
/** The person asking: anyone with a standing in the Company, no visitor. @param {Asker} by */
const person=by=>{ if(!by.person||by.role===visitor) throw notFound(); return by.person; };

/**
 * The person's Company views: the boards they may pick (open, not a Drawer, read by them), those they picked, the
 * view, and the open cards of the boards picked, each with its board, list, labels, members and dates, by due date.
 * @param {import('./frame.mjs').Connection} db @param {Asker} by
 */
async function viewsOf(db,by) {
 const me=person(by);
 const boards=await db.query(`select o.id,o.name from plan_board.boards o where o.company_id=$1 and o.closed_at is null and o.drawer_of is null and ${reads('o.id')}
  order by lower(o.name),o.id limit ${mostBoards*5}`,[by.company,me]);
 const [kept]=await db.query('select boards,view from plan_board.company_views where company_id=$1 and person_id=$2',[by.company,me]);
 // A board kept as picked stays picked while the person reads it and it is open, whether or not it is among the boards offered.
 const picked=kept?(await db.query(`select o.id from plan_board.boards o where o.company_id=$1 and o.id=any($3::uuid[]) and o.closed_at is null and o.drawer_of is null and ${reads('o.id')}`,
  [by.company,me,kept.boards])).map((/** @type {{id:string}} */ board)=>board.id).sort((/** @type {string} */ one,/** @type {string} */ other)=>kept.boards.indexOf(one)-kept.boards.indexOf(other))
  :boards.slice(0,mostBoards).map(board=>board.id);
 const cards=picked.length?await db.query(`select c.id,c.name,c.start_at as start,c.due_at as due,c.complete,
   json_build_object('id',b.id,'name',b.name) as board,json_build_object('id',l.id,'name',l.name) as list,
   coalesce((select json_agg(json_build_object('name',x.name,'colour',x.colour) order by x.created_at,x.id) from plan_board.card_labels k
    join plan_board.labels x on x.id=k.label_id where k.card_id=c.id),'[]') as labels,
   coalesce((select json_agg(json_build_object('id',m.person_id,'name',coalesce(p.name,'?')) order by m.added_at,m.person_id) from plan_board.card_members m
    left join plan_board.people p on p.company_id=c.company_id and p.person_id=m.person_id where m.card_id=c.id and ${memberReads('c')}),'[]') as members
  from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
  where c.company_id=$1 and c.board_id=any($3::uuid[]) and c.archived_at is null and l.archived_at is null and b.closed_at is null and c.mirror_of is null
   and ${reads('c.board_id')}
  order by c.due_at nulls last,lower(b.name),b.id,l.position,c.position,c.id limit ${mostCards+1}`,[by.company,me,picked]):[];
 // More than the views show at once: the page says so, so a person picks fewer boards to see the rest.
 const more=cards.length>mostCards;
 return {boards,picked,view:kept?.view??companyViews[0],more,cards:cards.slice(0,mostCards).map(card=>({...card,start:iso(card.start),due:iso(card.due)}))};
}

/** @param {StoreFrame} frame */
export const companyViewsStore=({inCompany})=>({
  /** The person's Company views. @param {Asker} by */
  companyViews:by=>inCompany(by,db=>viewsOf(db,by),{snapshot:true}),
  /**
   * The boards the person picks and the view, kept for them alone (no activity, as a board's view is not), then their
   * Company views as they now are. A board they do not read is refused as if it were not there.
   * @param {Asker} by @param {{boards?:unknown,view?:unknown}} body
   */
  chooseCompanyViews:(by,body)=>inCompany(by,async db=>{
   const me=person(by);
   if(!Array.isArray(body.boards)||body.boards.length>mostBoards||body.boards.some(id=>typeof id!=='string'||!uuid.test(id))) throw new Refused(400,'boardsInvalid');
   if(!companyViews.includes(/** @type {any} */(body.view))) throw new Refused(400,'viewInvalid');
   const boards=[...new Set(body.boards.map(id=>id.toLowerCase()))];
   const [{count}]=await db.query(`select count(*)::int as count from plan_board.boards o where o.company_id=$1 and o.id=any($3::uuid[]) and o.closed_at is null and o.drawer_of is null and ${reads('o.id')}`,
    [by.company,me,boards]);
   if(count!==boards.length) throw notFound();
   await db.query(`insert into plan_board.company_views(company_id,person_id,boards,view) values ($1,$2,$3,$4)
    on conflict (company_id,person_id) do update set boards=excluded.boards,view=excluded.view,changed_at=now()`,[by.company,me,boards,body.view]);
   return viewsOf(db,by);
  }),
});
