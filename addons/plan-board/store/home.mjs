import { adminsAlone, uuid, visitor } from '../contract.mjs';
import { compareNames, foldedSql, likes, nameOrder } from '../public/folded.mjs';
import { askedAs } from '../public/meant.mjs';
import { Refused } from '../refused.mjs';
import { askerReads, notFound } from './access.mjs';
import { entryColumns, entryNames } from './activity.mjs';
import { backgroundOf } from './backgrounds.mjs';
import { iso } from './rows.mjs';

// A person's own pages (#1395, spec #1365): their Home's recently viewed boards, My cards and My activity. Each shows only
// what the person may still see: the boards they read now, as store/access.mjs says, a Guest's only those they are on.
// - Recently viewed: the boards they opened lately, the latest first, open; the first of them that is no template is the
//   board Work opens (#4547).
// - My cards: every open Plan card they are a member of, on an open board they read, sorted by its due date (the soonest
//   first, the undated last) or by its board, filtered by a keyword of its name, its board, whether it is marked complete,
//   its dates and when it was last active, as the reading records them (#1395).
// - My activity: every change they made on the boards they read, the newest first, in pages; an entry only a board's
//   Admins read (an invite link, a request to join) only while they are its Admin.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** How many recently viewed boards Home shows. */
const recentCount=4;
/** The most boards one read names (#5171): more than a browser keeps as tabs. */
const mostNamed=100;
/** How many entries a page of My activity holds. */
const activityPage=50;
/** The choices of My cards's Dates filter: overdue, due in the stretch it names from now, or no dates at all. */
const dueFilters=Object.freeze(['overdue','day','week','month','none']);
/** The choices of My cards's Card status filter: marked as complete, or not. */
const completeFilters=Object.freeze(['open','complete']);
/** The choices of My cards's Activity filter: changed in the last day, week, month or year. */
const activeFilters=Object.freeze(['day','week','month','year']);
/** My cards's sorts: by due date (the first), or by board. */
const cardSorts=Object.freeze(['due','board']);
/** The longest keyword My cards is filtered by. */
const longestKeyword=200;
/** Who has pages of their own: anyone signed in with a standing in the Company. @param {Asker} by */
const person=by=>{ if(!by.person||by.role===visitor) throw notFound(); return by.person; };
/** The SQL of each due filter, on the card `c`, from now. */
const dueSql=/** @type {Record<string,string>} */({
 overdue:'c.due_at<now() and not c.complete',
 day:"c.due_at>=now() and c.due_at<now()+interval '1 day'",
 week:"c.due_at>=now() and c.due_at<now()+interval '7 days'",
 month:"c.due_at>=now() and c.due_at<now()+interval '1 month'",
 none:'c.due_at is null and c.start_at is null',
});
/** When a card `c` was last active: made, or changed in its board's activity. */
const touched='greatest(c.created_at,(select max(a.at) from plan_board.activity a where a.card_id=c.id))';

/**
 * My cards's filters and sort as the page asked for them: a keyword (`q`), a board's id, a Dates, a Card status and an
 * Activity filter, each or none, and the sort, by due date unless by board. @param {Record<string,unknown>} asked
 */
function cardFiltersOf(asked) {
 const one=(/** @type {string} */ name,/** @type {readonly string[]} */ choices)=>{
  const value=asked[name]||null;
  if(value!==null&&!choices.includes(/** @type {string} */(value))) throw new Refused(400,'filterInvalid');
  return /** @type {string|null} */(value);
 };
 const board=asked.board||null;
 if(board!==null&&(typeof board!=='string'||!uuid.test(board))) throw new Refused(400,'filterInvalid');
 const q=typeof asked.q==='string'?asked.q.replace(/\s+/g,' ').trim():'';
 if([...q].length>longestKeyword) throw new Refused(400,'filterInvalid');
 return {q,board:board?board.toLowerCase():null,due:one('due',dueFilters),complete:one('complete',completeFilters),active:one('active',activeFilters),sort:one('sort',cardSorts)??'due'};
}

/** @param {StoreFrame} frame */
export const homeStore=({inCompany})=>({
  /** The person opened a board they read: it is the latest of their recently viewed. @param {Asker} by @param {string} board */
  viewed:(by,board)=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor||!uuid.test(board)) return;
   await db.query(`insert into plan_board.board_views(company_id,board_id,person_id) select $1,b.id,$2 from plan_board.boards b
    where b.id=$3 and b.company_id=$1 and ${askerReads('$3::uuid')}
    on conflict (board_id,person_id) do update set viewed_at=greatest(plan_board.board_views.viewed_at,excluded.viewed_at)`,[by.company,by.person,board.toLowerCase()]);
  }),

  /**
   * The boards the person viewed lately that they still read, the latest first, at most `limit` (Home's four, the search
   * page's five, #1866): open; each with its background, for its tile. @param {Asker} by @param {{limit?:number}} [options]
   * @returns {Promise<Array<{id:string,name:string,template:boolean,starred:boolean,viewedAt:string,background:import('./backgrounds.mjs').Background}>>}
   */
  recent:(by,{limit=recentCount}={})=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor) return [];
   const rows=await db.query(`select b.id,b.name,b.template,v.viewed_at as "viewedAt",b.background_colour as colour,b.background_file as file,b.background_photo as photo,exists(select 1 from plan_board.board_stars s where s.board_id=b.id and s.person_id=$2) as starred
    from plan_board.board_views v join plan_board.boards b on b.id=v.board_id
    where v.company_id=$1 and v.person_id=$2 and b.closed_at is null and ${askerReads('v.board_id')}
    order by v.viewed_at desc,b.id limit $3`,[by.company,by.person,limit]);
   return rows.map(({colour,file,photo,...row})=>({...row,viewedAt:iso(row.viewedAt),background:backgroundOf({colour,file,photo})}));
  },{snapshot:true}),

  /**
   * The board the person viewed last that Work opens for them (#4547): open, no template and one they still read, so one
   * closed, deleted or no longer theirs is passed over for the one viewed before it; null with none left.
   * @param {Asker} by @returns {Promise<string|null>}
   */
  lastBoard:(by)=>inCompany(by,async db=>{
   if(!by.person||by.role===visitor) return null;
   const [last]=await db.query(`select b.id from plan_board.board_views v join plan_board.boards b on b.id=v.board_id
    where v.company_id=$1 and v.person_id=$2 and b.closed_at is null and not b.template and ${askerReads('v.board_id')}
    order by v.viewed_at desc,b.id limit 1`,[by.company,by.person]);
   return last?.id??null;
  },{snapshot:true}),

  /**
   * The boards of these the person may open now, each by its name (#5171): one closed, deleted or no longer theirs is not
   * among them. @param {Asker} by @param {string[]} asked @returns {Promise<{id:string,name:string}[]>}
   */
  boardNames:(by,asked)=>inCompany(by,async db=>{
   const ids=asked.filter(id=>uuid.test(id)).slice(0,mostNamed);
   if(!by.person||by.role===visitor||!ids.length) return [];
   return db.query(`select o.id,o.name from plan_board.boards o where o.company_id=$1 and o.id=any($3::uuid[]) and o.closed_at is null and ${askerReads('o.id')}`,[by.company,by.person,ids]);
  },{snapshot:true}),

  /**
   * My cards: every open Plan card the person is a member of, on an open board they read, filtered and sorted as asked
   * (cardFiltersOf), with its board, its list and its labels; and the boards they are on cards of, for the board filter.
   * @param {Asker} by @param {Record<string,unknown>} asked `q`, `board`, `due`, `complete`, `active` and `sort`
   */
  myCards:(by,asked)=>inCompany(by,async db=>{
   const filters=cardFiltersOf(asked);
   /** @type {unknown[]} */
   const values=[by.company,person(by)];
   const mine=`from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.boards b on b.id=c.board_id
    where c.company_id=$1 and c.archived_at is null and l.archived_at is null and b.closed_at is null and c.mirror_of is null
    and exists(select 1 from plan_board.card_members m where m.card_id=c.id and m.person_id=$2) and ${askerReads('c.board_id')}`;
   const boards=(await db.query(`select distinct b.id,b.name ${mine} order by b.id`,values)).sort((one,other)=>compareNames(one.name,other.name));
   const cards=await askedAs(filters.q??'',words=>{
   const values=[by.company,person(by)];
   const where=[words?`and ${foldedSql('c.name')} like all($${values.push(likes(words))}::text[])`:'',filters.board?`and b.id=$${values.push(filters.board)}`:'',
    filters.due?`and ${dueSql[filters.due]}`:'',filters.complete?`and c.complete=${filters.complete==='complete'}`:'',
    filters.active?`and ${touched}>=now()-interval '1 ${filters.active}'`:''].join(' ');
   return db.query(`select c.id,c.name,c.start_at as start,c.due_at as due,c.complete,
    json_build_object('id',b.id,'name',b.name) as board,json_build_object('id',l.id,'name',l.name) as list,
    coalesce((select json_agg(json_build_object('name',x.name,'colour',x.colour) order by x.created_at,x.id) from plan_board.card_labels k
     join plan_board.labels x on x.id=k.label_id where k.card_id=c.id),'[]') as labels
    ${mine} ${where} order by ${filters.sort==='board'?`${nameOrder('b.name')},b.id,`:''}c.due_at nulls last,${nameOrder('b.name')},c.position,c.id`,values);
   },found=>!found.length);
   return {filters,boards,cards:cards.map(card=>({...card,start:iso(card.start),due:iso(card.due)}))};
  },{snapshot:true}),

  /**
   * My activity: every change the person made on the boards they read, the newest first, `activityPage` a page, from
   * before the entry `before`; each with its board, and the names its list, Plan card and the person it was about have
   * now, as a board's own activity names them. @param {Asker} by @param {{before?:number}} [page]
   */
  myActivity:(by,{before}={})=>inCompany(by,async db=>db.query(`select ${entryColumns},json_build_object('id',b.id,'name',b.name) as board,${entryNames}
    from plan_board.activity a join plan_board.boards b on b.id=a.board_id
    where a.company_id=$1 and a.person_id=$2 and ($3::bigint is null or a.id<$3) and ${askerReads('a.board_id')}
    and (a.kind<>all($5::text[]) or exists(select 1 from plan_board.people p where p.company_id=$1 and p.person_id=$2 and (p.role='owner'
     or (p.role<>'viewer' and exists(select 1 from plan_board.members m where m.board_id=a.board_id and m.person_id=$2 and m.role='admin')))))
    order by a.id desc limit $4`,
   [by.company,person(by),before??null,activityPage,adminsAlone]),{snapshot:true}),

  /**
   * The person's own name, username and whether they have a photo (#2362, #3420), for the account menu: gtmworks's people
   * view keeps them, and nothing else of their account is read here. What the view does not have is '' (the name) or
   * null. Their name, username and photo are changed in gtmworks's Settings › Your profile, never here. @param {Asker} by
   * @returns {Promise<{id:string,name:string,username:string|null,photo:boolean}>}
   */
  myProfile:(by)=>inCompany(by,async db=>{
   const [row]=await db.query('select name,username,photo is not null as photo from plan_board.people where person_id=$1',[person(by)]);
   return {id:person(by),name:row?.name??'',username:row?.username??null,photo:row?.photo===true};
  },{snapshot:true}),
});
