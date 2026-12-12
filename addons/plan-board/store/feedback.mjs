import { Refused } from '../refused.mjs';
import { boardFor, idOf, notFound } from './access.mjs';
import { iso } from './rows.mjs';

// The feedback a board's Admin sends from the Automation panel (#2595, spec #2350): kept in gtmworks for the Company's
// Administrators, who alone read it, and never mailed (decided for #2450). Sending is the board's Admins' (the panel's
// "Send feedback" is theirs), and what is sent is one text, at most as long as `longestFeedback`.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** One piece of feedback as an Administrator reads it. @typedef {{id:string,text:string,at:string,board:{id:string,name:string|null},person:{id:string,name:string|null}}} Feedback */

/** The most characters one piece of feedback has. */
export const longestFeedback=2000;
/** How many pieces an Administrator reads at a time. */
export const feedbackAtOnce=50;

/** @param {StoreFrame} frame */
export const feedbackStore=({inCompany})=>({

  /**
   * A piece of feedback kept for the Company's Administrators: its text, trimmed, 1 to 2000 characters, from the board
   * the sender is an Admin of. Nothing is mailed. @param {Asker} by @param {string} boardId @param {{text?:unknown}} body
   * @returns {Promise<{sent:true}>}
   */
  sendFeedback:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await boardFor(db,by,boardId,'admin');
   const text=typeof body.text==='string'?body.text.trim():'';
   if(!text) throw new Refused(400,'feedbackMissing');
   if([...text].length>longestFeedback) throw new Refused(400,'feedbackTooLong');
   await db.query('insert into plan_board.automation_feedback(company_id,board_id,person_id,body) values ($1,$2,$3,$4)',[by.company,board.id,by.person,text]);
   return {sent:true};
  }),

  /**
   * The feedback people sent, newest first, 50 at a time and older than the piece `before` names (the last one read): the
   * Company's Administrators' alone. @param {Asker} by @param {{before?:string|null}} [asked]
   * @returns {Promise<Feedback[]>}
   */
  feedbackKept:(by,{before=null}={})=>inCompany(by,async db=>{
   if(by.role!=='owner'||!by.person) throw new Refused(403,'adminOnly');
   // A `before` that names no piece of the Company's is a wrong address, not an empty page (#2692), as a report's is.
   if(before&&!(await db.query('select 1 from plan_board.automation_feedback where id=$1 and company_id=$2',[idOf(before),by.company])).length) throw notFound();
   const rows=await db.query(`select f.id,f.body as text,f.made_at as at,f.board_id as board,
     (select b.name from plan_board.boards b where b.id=f.board_id) as "boardName",f.person_id as person,
     (select p.name from plan_board.people p where p.person_id=f.person_id and p.company_id=f.company_id) as "personName"
    from plan_board.automation_feedback f where f.company_id=$1
     and ($2::uuid is null or (f.made_at,f.id)<(select k.made_at,k.id from plan_board.automation_feedback k where k.id=$2 and k.company_id=$1)) order by f.made_at desc,f.id desc limit ${feedbackAtOnce}`,[by.company,before?idOf(before):null]);
   return rows.map(row=>({id:row.id,text:row.text,at:/** @type {string} */(iso(row.at)),board:{id:row.board,name:row.boardName},person:{id:row.person,name:row.personName}}));
  },{snapshot:true}),
});
