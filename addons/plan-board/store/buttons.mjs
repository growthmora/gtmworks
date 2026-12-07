import { Refused } from '../refused.mjs';
import { boardFor, idOf, notFound } from './access.mjs';
import { cardLink, ruleRunner } from './rule-runs.mjs';

// A board's buttons pressed (#1393, spec #1365 story 79): a card button on an open Plan card, a board button in the board's
// head. A button is a rule of the board whose trigger is the press (../rules.mjs, made and changed as every rule is,
// store/automation.mjs); whoever may change the board's cards presses it, and it runs at once, as its maker, as every rule
// runs (store/rule-runs.mjs): its line of the automation log names who pressed it.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** @param {StoreFrame} frame */
export const buttonsStore=frame=>{
 const {inCompany}=frame;
 const runRule=ruleRunner(frame);
 return {
  /**
   * A button pressed by `by`, on the card `body.card` names for a card button: its run's outcome, done, failed or stopped,
   * with why and what it did. Refused when the presser may not change the board's cards (403 readOnly), the board is
   * closed (409 boardClosed), the button is off or stopped (409 buttonOff), or the card is not one of the board's open
   * cards (404). `origin` is the install's address, which a report's card links its cards at.
   * @param {Asker} by @param {string} ruleId @param {{card?:unknown}} body @param {{origin?:string}} [how]
   */
  press:async(by,ruleId,body,{origin=''}={})=>{
   const asked=await inCompany(by,async db=>{
    const [rule]=await db.query('select id,board_id as board,trigger,enabled,stopped from plan_board.rules where id=$1 and company_id=$2',[idOf(ruleId),by.company]);
    if(!rule||rule.trigger.kind!=='button') throw notFound();
    await boardFor(db,by,rule.board,'member');
    if(!rule.enabled||rule.stopped) throw new Refused(409,'buttonOff');
    const card=rule.trigger.on==='card'?idOf(body.card):null;
    if(card&&!(await db.query('select 1 from plan_board.cards where id=$1 and board_id=$2 and archived_at is null',[card,rule.board])).length) throw notFound();
    const [{slug}={slug:''}]=await db.query('select slug from plan_board.company_address');
    return {rule,card,slug};
   });
   const ran=await runRule(by.company,asked.rule,{card:asked.card,calendar:!asked.card,pressed:by.person,link:cardLink(origin,asked.slug),
    // Still a button, as it now stands: one changed into another rule meanwhile does not run on a press.
    still:(_db,now)=>now.trigger.kind==='button'&&(now.trigger.on==='card')===Boolean(asked.card),after:async()=>{}});
   if(!ran) throw new Refused(409,'buttonOff');
   return ran;
  },
 };
};
