import { visitor } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { notFound, readsBoardOf } from './access.mjs';
import { iso } from './rows.mjs';

// The boards home's and the workspace's own states (#2458, spec #2350), each read from what the Plan board already keeps:
// - Home's feed: the Plan cards due next that the person reads, the ones they are a member of or watch first, as Trello
//   orders its Up next; with them the boards they viewed lately (store/home.mjs recent), on the page. Nothing is copied.
// - Home's Most popular templates put away by the person, or shown again from the gallery: theirs alone.
// - The workspace's export: every board of the Company an Administrator reads, as CSV or JSON (routes/workspace.mjs
//   writes each board as its own export does), and the list of the exports made, with who made each and when.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** How many cards Home's Up next shows. */
const upNextCount=8;
/** How many past exports the workspace's Export page lists, the newest first. */
const exportsListed=50;
/** The formats a workspace export is written in. */
export const exportFormats=Object.freeze(/** @type {const} */(['csv','json']));
/** Whether the asking person ($1 Company, $2 person) reads the board the SQL `board` names. @param {string} board */
const reads=board=>`exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and ${readsBoardOf(board)})`;
/** Who has a Home of their own: anyone signed in with a standing in the Company. @param {Asker} by */
const person=by=>{ if(!by.person||by.role===visitor) throw notFound(); return by.person; };
/** Who exports the workspace: a Company Administrator alone; anyone else is told there is no such page. @param {Asker} by */
const administrator=by=>{ if(by.role!=='owner'||!by.person) throw notFound(); return by.person; };

/** @param {StoreFrame} frame */
export const workspaceStore=({inCompany})=>({
  /**
   * Home's Up next (#2458): the open Plan cards with a due date, not marked complete, on open lists of open boards the
   * person reads (their Drawer's included), at most `upNextCount`: the cards they are a member of or watch first, then
   * the others, each by its due date, the soonest first. Each with its board and list, for its line.
   * @param {Asker} by @returns {Promise<Array<{id:string,name:string,due:string,mine:boolean,board:{id:string,name:string,drawer:boolean},list:{id:string,name:string}}>>}
   */
  upNext:by=>inCompany(by,async db=>{
   const me=person(by);
   const rows=await db.query(`select c.id,c.name,c.due_at as due,
    (exists(select 1 from plan_board.card_members m where m.card_id=c.id and m.person_id=$2)
     or exists(select 1 from plan_board.card_watchers w where w.card_id=c.id and w.person_id=$2)) as mine,
    json_build_object('id',b.id,'name',b.name,'drawer',b.drawer_of is not null) as board,json_build_object('id',l.id,'name',l.name) as list
    from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
    where c.company_id=$1 and c.due_at is not null and not c.complete and c.archived_at is null and l.archived_at is null
    and b.closed_at is null and not b.template and c.mirror_of is null and ${reads('c.board_id')}
    order by mine desc,c.due_at,c.id limit $3`,[by.company,me,upNextCount]);
   return rows.map(row=>({...row,due:/** @type {string} */(iso(row.due))}));
  },{snapshot:true}),

  /** Whether the person put Home's Most popular templates away (#2458). @param {Asker} by */
  templatesDismissed:by=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor) return false;
   const [row]=await db.query('select templates_dismissed as dismissed from plan_board.person_settings where company_id=$1 and person_id=$2',[by.company,by.person]);
   return row?.dismissed===true;
  },{snapshot:true}),
  /**
   * Home's Most popular templates put away, or shown again (#2458): the person's own choice, kept with their others, and
   * undone from the gallery. A Viewer may choose too: it changes nothing of the Company's. @param {Asker} by
   * @param {{dismissed?:unknown}} body
   */
  dismissTemplates:(by,body)=>inCompany(by,async db=>{
   const me=person(by);
   if(typeof body.dismissed!=='boolean') throw new Refused(400,'dismissedInvalid');
   await db.query(`insert into plan_board.person_settings(company_id,person_id,templates_dismissed) values ($1,$2,$3)
    on conflict (company_id,person_id) do update set templates_dismissed=$3,set_at=now()`,[by.company,me,body.dismissed]);
   return {dismissed:body.dismissed};
  }),

  /**
   * The boards a workspace export holds (#2458): every board of the Company the Administrator reads, open or closed,
   * templates too, but no one's Drawer, by name. @param {Asker} by @returns {Promise<Array<{id:string,name:string}>>}
   */
  workspaceBoards:by=>inCompany(by,async db=>{
   const me=administrator(by);
   // readsBoardOf names its own boards `b`, so the board asked about is `o`.
   return db.query(`select o.id,o.name from plan_board.boards o where o.company_id=$1 and o.drawer_of is null and ${reads('o.id')}
    order by o.closed_at is not null,o.name,o.id`,[by.company,me]);
  },{snapshot:true}),
  /**
   * A workspace export made (#2458): who made it, in which format and how many boards it held, kept for the list of
   * past exports; the file itself is not kept. @param {Asker} by @param {{format:string,boards:number}} made
   */
  workspaceExported:(by,made)=>inCompany(by,async db=>{
   const me=administrator(by);
   if(!exportFormats.includes(/** @type {any} */(made.format))) throw new Refused(400,'formatInvalid');
   const [row]=await db.query(`insert into plan_board.workspace_exports(company_id,person_id,format,boards) values ($1,$2,$3,$4)
    returning id,format,boards,made_at as "madeAt"`,[by.company,me,made.format,made.boards]);
   return {...row,madeAt:iso(row.madeAt)};
  }),
  /**
   * The workspace's past exports (#2458), the newest first: each with its format, how many boards it held, when, and
   * who made it by their name now. For a Company Administrator alone. @param {Asker} by
   * @returns {Promise<Array<{id:string,format:string,boards:number,madeAt:string,by:string}>>}
   */
  workspaceExports:by=>inCompany(by,async db=>{
   administrator(by);
   const rows=await db.query(`select x.id,x.format,x.boards,x.made_at as "madeAt",coalesce(p.name,'') as by
    from plan_board.workspace_exports x left join plan_board.people p on p.company_id=x.company_id and p.person_id=x.person_id
    where x.company_id=$1 order by x.made_at desc,x.id limit $2`,[by.company,exportsListed]);
   return rows.map(row=>({...row,madeAt:/** @type {string} */(iso(row.madeAt))}));
  },{snapshot:true}),
});
