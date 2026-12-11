import { Refused } from '../refused.mjs';
import { idOf, notFound, personAsking, readBoard } from './access.mjs';
import { iso } from './rows.mjs';

// Report abuse (#2450, spec #2350): what a person on a board reports from its ⋯ menu, kept in gtmworks for the Company's
// Administrators (Role owner), who alone read the queue and mark a report handled; never mailed (decided by Omar,
// 2026-12-11). Anyone who reads the board may send one, a Viewer and a Guest included, but not a visitor of a public
// board, who has no person; the sender is told it was sent and reads nothing of the queue. A person erased from gtmworks
// is no longer named on their reports (plan_board.people), as on every other row of the Plan board.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * One report as an Administrator reads it. @typedef {{id:string,reason:string,text:string,at:string,board:{id:string,name:string|null},
 *  card:{id:string,name:string|null}|null,person:{id:string,name:string|null},handled:{at:string,person:{id:string,name:string|null}}|null}} AbuseReport
 */

/** The reasons a report may give, as the panel offers them. */
export const abuseReasons=Object.freeze(['spam','harassment','inappropriate','private','other']);
/** The most characters one report's text has. */
const longestReport=2000;
/** How many reports an Administrator reads at a time. */
/** How many reports one read gives: the queue page links the next ones when it shows this many. */
export const reportsAtOnce=50;
/** Refused to anyone but one of the Company's Administrators. @param {Asker} by */
const administrator=by=>{ if(by.role!=='owner'||!by.person) throw new Refused(403,'adminOnly'); };
const nameOf=(/** @type {string} */ person)=>`(select p.name from plan_board.people p where p.person_id=${person} and p.company_id=r.company_id)`;

/** @param {StoreFrame} frame */
export const abuseReportsStore=({inCompany})=>({

  /**
   * A report sent from a board the person reads (and from one of its cards, when `card` names one), kept for the
   * Company's Administrators: its reason, one of `abuseReasons`, and its text, trimmed, 1 to 2000 characters. Nothing is
   * mailed. @param {Asker} by @param {string} boardId @param {{reason?:unknown,text?:unknown,card?:unknown}} body
   * @returns {Promise<{sent:true}>}
   */
  reportAbuse:(by,boardId,body)=>inCompany(by,async db=>{
   const person=personAsking(by);
   const board=await readBoard(db,by,boardId);
   if(typeof body.reason!=='string'||!abuseReasons.includes(body.reason)) throw new Refused(400,'reportReasonInvalid');
   const text=typeof body.text==='string'?body.text.trim():'';
   if(!text) throw new Refused(400,'reportMissing');
   if([...text].length>longestReport) throw new Refused(400,'reportTooLong');
   let card=null;
   if(body.card!==undefined&&body.card!==null) {
    if(typeof body.card!=='string') throw notFound();
    [card]=await db.query('select id from plan_board.cards where id=$1 and board_id=$2',[idOf(body.card),board.id]);
    if(!card) throw notFound();
   }
   await db.query('insert into plan_board.abuse_reports(company_id,board_id,card_id,person_id,reason,body) values ($1,$2,$3,$4,$5,$6)',
    [by.company,board.id,card?.id??null,person,body.reason,text]);
   return {sent:true};
  }),

  /**
   * The reports people sent, the open ones first, then newest first, 50 at a time after the one `before` names (the last
   * one read): the Company's Administrators' alone. @param {Asker} by @param {{before?:string|null}} [asked]
   * @returns {Promise<AbuseReport[]>}
   */
  abuseReports:(by,{before=null}={})=>inCompany(by,async db=>{
   administrator(by);
   // A `before` that names no report of the Company is a wrong address, not the first page again.
   if(before&&!(await db.query('select 1 from plan_board.abuse_reports where id=$1 and company_id=$2',[idOf(before),by.company])).length) throw notFound();
   const rows=await db.query(`select r.id,r.reason,r.body as text,r.made_at as at,r.board_id as board,(select b.name from plan_board.boards b where b.id=r.board_id) as "boardName",
     r.card_id as card,(select c.name from plan_board.cards c where c.id=r.card_id) as "cardName",r.person_id as person,${nameOf('r.person_id')} as "personName",
     r.handled_at as "handledAt",r.handled_by as "handledBy",${nameOf('r.handled_by')} as "handledName"
    from plan_board.abuse_reports r left join plan_board.abuse_reports k on k.id=$2 and k.company_id=$1
    where r.company_id=$1 and ($2::uuid is null or (r.handled_at is not null)>(k.handled_at is not null)
     or ((r.handled_at is not null)=(k.handled_at is not null) and (r.made_at,r.id)<(k.made_at,k.id)))
    order by (r.handled_at is not null),r.made_at desc,r.id desc limit ${reportsAtOnce}`,[by.company,before?idOf(before):null]);
   return rows.map(row=>({id:row.id,reason:row.reason,text:row.text,at:/** @type {string} */(iso(row.at)),board:{id:row.board,name:row.boardName},
    card:row.card?{id:row.card,name:row.cardName}:null,person:{id:row.person,name:row.personName},
    handled:row.handledAt?{at:/** @type {string} */(iso(row.handledAt)),person:{id:row.handledBy,name:row.handledName}}:null}));
  },{snapshot:true}),

  /**
   * A report marked handled by one of the Company's Administrators, who is kept with when they did it; marked again it
   * keeps the first. @param {Asker} by @param {string} id @returns {Promise<{id:string,handled:true}>}
   */
  handleAbuseReport:(by,id)=>inCompany(by,async db=>{
   administrator(by);
   const [found]=await db.query('select id from plan_board.abuse_reports where id=$1 and company_id=$2 for update',[idOf(id),by.company]);
   if(!found) throw notFound();
   await db.query('update plan_board.abuse_reports set handled_at=now(),handled_by=$2 where id=$1 and handled_at is null',[found.id,by.person]);
   return {id:found.id,handled:true};
  }),
});
