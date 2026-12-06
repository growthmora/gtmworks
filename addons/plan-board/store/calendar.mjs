import { uuid } from '../contract.mjs';
import { accessOf, notFound, personReads, readBoard } from './access.mjs';
import { featuresOf, refuseOff } from './features.mjs';

// The calendar link (#1383, spec #1365 story 24): each person's own link to a board, which adds its dated Plan cards and
// checklist items to their own calendar. Its row holds who and which board alone; the link names the row with a mark
// of the install's gate key (routes/calendar.mjs), which the feed is checked against before the store is asked.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * What a board's calendar feed holds: the board's name, its open Plan cards with a due date (in an open list) and their
 * checklist items with one. @typedef {{board:{id:string,name:string},cards:Array<{id:string,name:string,start:Date|null,due:Date,complete:boolean,list:string,number:number}>,
 * items:Array<{id:string,name:string,due:Date,checked:boolean,card:string}>}} Feed
 */

/** Refused to a visitor, who has no calendar of the board's. @param {Asker} by */
const someone=by=>{ if(!by.person||by.role==='visitor') throw notFound(); };

/** @param {StoreFrame} frame */
export const calendarStore=({inCompany})=>({
  /** The person's calendar link to a board they read, by its row's id, or null when they have none. @param {Asker} by @param {string} boardId */
  calendarLink:(by,boardId)=>inCompany(by,async db=>{
   someone(by);
   const board=await readBoard(db,by,boardId);
   // A board with Calendar sync off offers no calendar link (#1386).
   await refuseOff(db,board.id,'calendarSync');
   const [link]=await db.query('select id from plan_board.calendar_links where board_id=$1 and person_id=$2',[board.id,by.person]);
   return {link:link?.id??null};
  },{snapshot:true}),
  /**
   * The person's calendar link to a board they read, made, or made again under a new id: the link they had before
   * answers nothing from the moment this commits. @param {Asker} by @param {string} boardId
   */
  makeCalendarLink:(by,boardId)=>inCompany(by,async db=>{
   someone(by);
   // The board locked, so a link is not made after an Admin turned Calendar sync off meanwhile.
   const board=await readBoard(db,by,boardId,{lock:true});
   await refuseOff(db,board.id,'calendarSync');
   await db.query('delete from plan_board.calendar_links where board_id=$1 and person_id=$2',[board.id,by.person]);
   const [made]=await db.query('insert into plan_board.calendar_links(company_id,board_id,person_id) values ($1,$2,$3) returning id',[by.company,board.id,by.person]);
   return {link:made.id};
  }),
  /**
   * The person's calendar link to a board switched off: it answers nothing from the moment this commits. One who no
   * longer reads the board switches theirs off too. @param {Asker} by @param {string} boardId
   */
  dropCalendarLink:(by,boardId)=>inCompany(by,async db=>{
   someone(by);
   const board=await accessOf(db,by,boardId);
   await db.query('delete from plan_board.calendar_links where board_id=$1 and person_id=$2',[board.id,by.person]);
   return {link:null};
  }),
  /**
   * The feed a calendar link `link` of the Company opens, or null: none when the link was regenerated or switched off,
   * its board has Calendar sync off (#1386), or its person no longer reads its board (their Role in the Company ended, or the board went private to them). A
   * card template is no date of the work, and a mirror's dates are its card's, on its own board's feed: neither is in it.
   * @param {string} company @param {string} link @returns {Promise<Feed|null>}
   */
  async calendarFeed(company,link) {
   if(!uuid.test(link)) return null;
   return inCompany({company},async db=>{
    const [found]=await db.query('select board_id as board,person_id as person from plan_board.calendar_links where id=$1 and company_id=$2',[link.toLowerCase(),company]);
    if(!found||!(await personReads(db,company,found.board,found.person))) return null;
    // A board with Calendar sync off answers no link to it, until it is on again (#1386).
    if(!(await featuresOf(db,found.board)).calendarSync) return null;
    const [board]=await db.query('select id,name from plan_board.boards where id=$1',[found.board]);
    const cards=await db.query(`select c.id,c.name,c.start_at as start,c.due_at as due,c.complete,l.name as list,c.number from plan_board.cards c join plan_board.lists l on l.id=c.list_id
     where c.board_id=$1 and c.due_at is not null and not c.template and c.mirror_of is null and c.archived_at is null and l.archived_at is null order by c.due_at,c.id`,[board.id]);
    const items=await db.query(`select i.id,i.name,i.due_at as due,i.checked,c.name as card from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id
     join plan_board.cards c on c.id=k.card_id join plan_board.lists l on l.id=c.list_id
     where i.board_id=$1 and i.due_at is not null and not c.template and c.archived_at is null and l.archived_at is null order by i.due_at,i.id`,[board.id]);
    return {board,cards,items};
   },{snapshot:true});
  },
});
