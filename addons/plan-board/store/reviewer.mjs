import { guest } from '../contract.mjs';

// Who answers a Plan board's content (#5555): the one member its Admin named, while they may still answer. Read by the
// content itself (content.mjs) and by the notification of a piece submitted to them (notifications.mjs, #5809).
/** @typedef {import('./frame.mjs').Connection} Connection */

/**
 * Whether the row `r` of plan_board.content_reviewers still answers, `m` its member row and `p` its person, in SQL: on the
 * board as a Member or an Admin, and in the Company as neither a Guest nor a Viewer, who change nothing of its work.
 */
export const reviews=`(p.role='owner' or (m.role<>'observer' and p.role not in ('${guest}','viewer')))`;
export const reviewerFrom=`plan_board.content_reviewers r join plan_board.members m on m.board_id=r.board_id and m.person_id=r.person_id
 join plan_board.people p on p.company_id=r.company_id and p.person_id=r.person_id and ${reviews}`;
/** A board's reviewer now, or null. @param {Connection} db @param {string} board @returns {Promise<{id:string,name:string}|null>} */
export const reviewerOf=async(db,board)=>(await db.query(`select p.person_id as id,p.name from ${reviewerFrom} where r.board_id=$1`,[board]))[0]??null;
