import { Refused } from '../refused.mjs';
import { isZone } from '../dates.mjs';
import { idOf, personAsking, readBoard, readsBoardOf } from './access.mjs';
import { reportRows } from './report-cards.mjs';

// A board's reports sent by email (#3704, design-reference-layout: Automation › Reports, Email and To): each person of
// the board chooses, for each of the four reports (../reports.mjs), to be sent it daily, weekly or monthly, or to send it
// to every member of the board; a board's Observer sends it to themselves alone. The worker sends each when it is due
// (../report-mail.mjs), while the install sends email; a person who no longer reads the board is sent nothing and their
// choice goes, and a member who has no address is left out.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

export const reportKinds=Object.freeze(/** @type {const} */(['snapshot','dueSoon','mine','overdue']));
export const reportEvery=Object.freeze(/** @type {const} */(['day','week','month']));
/** How long after its last sending a report is due again. */
const intervals=Object.freeze({day:'1 day',week:'7 days',month:'1 month'});
/** How long a choice stands unchanged before it is sent: a person picks how often, then to whom, and is sent it once (#3845). */
const settleSeconds=10;

/** @param {StoreFrame} frame */
export const reportEmailsStore=({inCompany,pool,mailing})=>({
  /**
   * The person's report emails of a board they read: each report with how often and to whom; and whether the install
   * sends email. @param {Asker} by @param {string} boardId
   * @returns {Promise<{sends:boolean,reports:Array<{what:string,every:string,to:string}>}>}
   */
  reportEmails:(by,boardId)=>inCompany(by,async db=>{
   personAsking(by);
   const access=await readBoard(db,by,idOf(boardId));
   const rows=await db.query(`select what,every,send_to as "to" from plan_board.report_emails where board_id=$1 and person_id=$2 order by what`,[access.id,by.person]);
   return {sends:Boolean(mailing),reports:rows};
  }),
  /**
   * A person's report email of a board set, or put away with `every` none: to them, or to every member of the board,
   * which only the board's Admins and Members choose (an Observer reads the board, and is sent it alone).
   * @param {Asker} by @param {string} boardId @param {{what?:unknown,every?:unknown,to?:unknown,zone?:unknown}} body
   */
  setReportEmail:(by,boardId,body)=>inCompany(by,async db=>{
   personAsking(by);
   const access=await readBoard(db,by,idOf(boardId));
   if(!reportKinds.includes(/** @type {any} */(body.what))) throw new Refused(400,'reportInvalid');
   if(body.every!=='none'&&!reportEvery.includes(/** @type {any} */(body.every))) throw new Refused(400,'everyInvalid');
   const to=body.to??'me';
   if(to!=='me'&&to!=='members') throw new Refused(400,'toInvalid');
   const zone=body.zone??'UTC';
   if(!isZone(zone)) throw new Refused(400,'zoneInvalid');
   if(to==='members'&&access.role!=='admin'&&access.role!=='member') throw new Refused(403,'readOnly');
   if(body.every==='none') await db.query('delete from plan_board.report_emails where board_id=$1 and person_id=$2 and what=$3',[access.id,by.person,body.what]);
   else await db.query(`insert into plan_board.report_emails(company_id,board_id,person_id,what,every,send_to,zone) values ($1,$2,$3,$4,$5,$6,$7)
    on conflict (board_id,person_id,what) do update set every=excluded.every,send_to=excluded.send_to,zone=excluded.zone,chosen_at=now()`,[by.company,access.id,by.person,body.what,body.every,to,zone]);
   return {what:body.what,every:body.every,to};
  }),
  /**
   * The report emails due now, for each Company the Plan board is on for: each with its board's open lists and cards as
   * the report reads them, and the addresses it goes to (the person's, or every member's of the board with one). A choice
   * of a person who no longer reads its board goes. @returns {Promise<Array<{company:string,slug:string,board:{id:string,name:string},
   *  person:string,personName:string,what:string,zone:string,chosenAt:string,to:string[],lists:any[],cards:any[]}>>}
   */
  async reportsDue() {
   if(!mailing) return [];
   const companies=(await pool.query('select c.company_id from plan_board.companies c where public.plan_board_on(c.company_id,null)')).rows.map(row=>/** @type {string} */(row.company_id));
   /** @type {any[]} */
   const due=[];
   for(const company of companies) {
    try {
     due.push(...await inCompany({company},async db=>{
      await db.query(`delete from plan_board.report_emails r where r.company_id=$1 and not exists(select 1 from plan_board.people p
       where p.company_id=r.company_id and p.person_id=r.person_id and ${readsBoardOf('r.board_id')})`,[company]);
      const rows=await db.query(`select r.board_id as board,b.name as "boardName",r.person_id as person,coalesce(p.name,'') as "personName",r.what,r.send_to as "sendTo",r.zone,r.chosen_at::text as "chosenAt",p.email
       from plan_board.report_emails r join plan_board.boards b on b.id=r.board_id and b.closed_at is null
       join plan_board.people p on p.company_id=r.company_id and p.person_id=r.person_id
       where r.company_id=$1 and r.chosen_at<=now()-interval '${settleSeconds} seconds' and (r.sent_at is null or r.sent_at<=now()-(case r.every ${Object.entries(intervals).map(([every,span])=>`when '${every}' then interval '${span}'`).join(' ')} end))`,[company]);
      if(!rows.length) return [];
      const [address]=await db.query('select slug from plan_board.company_address');
      const found=[];
      for(const row of rows) {
       const to=row.sendTo==='members'
        ?(await db.query(`select distinct p.email from plan_board.members m join plan_board.people p on p.company_id=m.company_id and p.person_id=m.person_id
          where m.board_id=$1 and p.email is not null`,[row.board])).map(one=>one.email)
        :row.email?[row.email]:[];
       const {lists,cards}=await reportRows(db,row.board);
       found.push({company,slug:address?.slug??'',board:{id:row.board,name:row.boardName},person:row.person,personName:row.personName,what:row.what,zone:row.zone,chosenAt:row.chosenAt,to,lists,cards});
      }
      return found;
     },{fenced:false}));
    } catch(error) { console.error(`Reading the report emails due failed for a Company: ${/** @type {Error} */(error).message}`); }
   }
   return due;
  },
  /**
   * A report email sent, or refused for good: due again a day, week or month on; unless its person changed the choice
   * while it was sent, which then stays due, once settled, to whom it now goes (#3845).
   * @param {string} company @param {string} board @param {string} person @param {string} what @param {string} chosenAt the choice's chosen_at as it was read
   */
  reportEmailed:(company,board,person,what,chosenAt)=>inCompany({company},async db=>{
   await db.query('update plan_board.report_emails set sent_at=now() where company_id=$1 and board_id=$2 and person_id=$3 and what=$4 and chosen_at=$5::timestamptz',[company,board,person,what,chosenAt]);
  },{fenced:false}),
});
