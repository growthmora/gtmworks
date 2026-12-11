import { boardFeatures } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { boardFor } from './access.mjs';
import { recordActivity } from './activity.mjs';

// A board's features (#1386, spec #1365 story 20): Custom Fields, Voting, Card aging, Calendar sync, the Map and List
// Limits (#2449), each
// turned on or off by the board's Admins. One that is off keeps what it holds and is offered nowhere on the board: its
// writes are refused here (featureOff), and the page draws nothing of it. Card aging is on while the board's card aging
// setting (0009_board_menu.sql) names a style, fade or wear: turned off, its style is kept (aging_style), and turned on
// again it is that style.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {typeof boardFeatures[number]} Feature */
/** @typedef {Record<Feature,boolean>} Features */

const featuresSql=`custom_fields as "customFields",voting,card_aging<>'off' as "cardAging",calendar_sync as "calendarSync",map,list_limits as "listLimits"`;
/** The column each feature but Card aging is kept in. */
const columns=Object.freeze({customFields:'custom_fields',voting:'voting',calendarSync:'calendar_sync',map:'map',listLimits:'list_limits'});

/** The columns a copy of a board, or a board from a template, keeps its features by (card aging is a setting's). */
export const featureColumns=Object.freeze([...Object.values(columns),'aging_style']);
/** A board's features, each on or off. @param {Connection} db @param {string} board @returns {Promise<Features>} */
export async function featuresOf(db,board) {
 const [row]=await db.query(`select ${featuresSql} from plan_board.boards where id=$1`,[board]);
 return row;
}
/**
 * Refused (403 featureOff) when the board has the feature off: a write of a feature that is off reaches nothing.
 * @param {Connection} db @param {string} board @param {Feature} feature
 */
export async function refuseOff(db,board,feature) {
 if(!(await featuresOf(db,board))[feature]) throw new Refused(403,'featureOff');
}

/** @param {StoreFrame} frame */
export const featuresStore=({inCompany})=>({
  /**
   * One of a board's features turned on or off by one of its Admins: an activity entry with what it was and is. Card
   * aging turned on ages its old cards in the style it had, fade at first; the style is the card aging setting's
   * (board-menu.mjs). The same state again
   * writes nothing. @param {Asker} by @param {string} boardId @param {{feature?:unknown,on?:unknown}} body
   */
  changeFeature:(by,boardId,body)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'admin');
   if(typeof body.feature!=='string'||!boardFeatures.includes(/** @type {Feature} */(body.feature))) throw new Refused(400,'featureInvalid');
   if(typeof body.on!=='boolean') throw new Refused(400,'featureInvalid');
   const feature=/** @type {Feature} */(body.feature), on=body.on;
   const was=await featuresOf(db,access.id);
   if(was[feature]===on) {
    if(feature!=='cardAging') return {id:access.id,feature,on};
    const [{aging}]=await db.query('select card_aging as aging from plan_board.boards where id=$1',[access.id]);
    return {id:access.id,feature,on,cardAging:aging};
   }
   const after=/** @type {Record<string,unknown>} */({feature,on});
   if(feature==='cardAging') {
    const [{aging}]=await db.query(`update plan_board.boards set card_aging=case when $2 then aging_style else 'off' end where id=$1 returning card_aging as aging`,[access.id,on]);
    after.cardAging=aging;
   } else await db.query(`update plan_board.boards set ${columns[feature]}=$2 where id=$1`,[access.id,on]);
   await recordActivity(db,by,{board:access.id,kind:'board.feature',before:{feature,on:!on},after});
   return {id:access.id,feature,on,...(feature==='cardAging'?{cardAging:after.cardAging}:{})};
  }),
});
