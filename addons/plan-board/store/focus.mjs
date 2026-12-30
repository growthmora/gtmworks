import { uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { boardFor, readBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { contentOnBoard, onBoardNow, waitingContent } from './content.mjs';

// Focus (#5556, public/page/focus-view.js): a board's own cards by whom they wait for. It keeps nothing: what waits is the
// reviewer's own feed (content.mjs waitingContent), and what was sent back, refused or put on hold is what each card's
// newest submission says. The page draws the cards from the board it holds, and the schedule's two sections from the
// schedule list, which the board's Admin names here and which is kept by its id.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** @param {StoreFrame} frame */
export const focusStore=({inCompany})=>({
  /**
   * Which of a board's open cards wait for its reviewer, and which its newest submission leaves with the team: `changes`
   * asked for, `rejected`, or on `hold`, each with what was said. For whoever signed in reads the board.
   * @param {Asker} by @param {string} boardId
   */
  focus:(by,boardId)=>inCompany(by,async db=>{
   const board=await readBoard(db,by,boardId);
   const {reviewer}=await contentOnBoard(db,by,board.id);
   if(!reviewer) return {reviewer:null,waiting:[],changes:[],hold:[],rejected:[]};
   const waiting=(await waitingContent(db,by,{board:board.id,reviewer:reviewer.id})).map(({id,card,at,by:from})=>({submission:id,card,at,by:from}));
   return {reviewer,waiting,...await onBoardNow(db,board.id)};
  },{snapshot:true}),

  /** The list a board's Admin names its schedule, one of its open lists, or none (`list` null). @param {Asker} by @param {string} boardId @param {{list?:unknown}} body */
  setScheduleList:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await boardFor(db,by,boardId,'admin');
   const [list]=body.list===null?[null]:typeof body.list==='string'&&uuid.test(body.list)?await db.query('select id,name from plan_board.lists where id=$1 and board_id=$2 and archived_at is null',[body.list.toLowerCase(),board.id]):[];
   if(list===undefined) throw new Refused(400,'listInvalid');
   const [{had}]=await db.query('select schedule_list as had from plan_board.boards where id=$1',[board.id]), now=list?.id??null;
   if(had!==now) {
    await db.query('update plan_board.boards set schedule_list=$2 where id=$1',[board.id,now]);
    await recordActivity(db,by,{board:board.id,list:now,kind:'board.schedule_list',before:{list:had},after:{list:now}});
   }
   return {schedule:now,entries:had===now?0:1};
  }),
});
