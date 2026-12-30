import { Refused } from '../refused.mjs';
import { guest } from '../contract.mjs';
import { boardFor, idOf, notFound } from './access.mjs';
import { linkIn, ruleRunner } from './rule-runs.mjs';

// A board's buttons pressed (#1393, spec #1365 story 79): a card button on an open Plan card, a board button in the board's
// head. A button is a rule of the board whose trigger is the press (../rules.mjs, made and changed as every rule is,
// store/automation.mjs); whoever may change the board's cards presses it, and it runs at once, as its maker, as every rule
// runs (store/rule-runs.mjs): its line of the automation log names who pressed it. A board's Admin runs a scheduled rule
// now the same way, from the directory ("Run now"), outside its schedule.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** @param {StoreFrame} frame */
export const buttonsStore=frame=>{
 const {inCompany}=frame;
 const runRule=ruleRunner(frame);
 return {
  /**
   * A button pressed by `by`, on the card `body.card` names for a card button, or a scheduled rule run now by one of the
   * board's Admins: its run's outcome, done, failed or stopped, with why and what it did, and `close: true` only when the button closes its card once done (#2594); a scheduled rule's next run stays
   * when it was. A button for chosen lists acts only on a card still in one of them (#5657), read again under the board's
   * lock (409 buttonCardMoved). Refused when the presser may not change the board's cards (403 readOnly; adminOnly for a rule), the board is
   * closed (409 boardClosed), the button is off or stopped (409 buttonOff, or buttonChanged when it changed as it was pressed), it is already running on that card (409 buttonRunning), or the card is not one of the board's open
   * cards (404). `origin` is the install's address, which a report's card links its cards at.
   * @param {Asker} by @param {string} ruleId @param {{card?:unknown}} body @param {{origin?:string}} [how]
   */
  press:async(by,ruleId,body,{origin=''}={})=>{
   /** Who may press it: whoever changes the board's cards a button, its Admins a scheduled rule. @param {{trigger:{kind:string}}} rule */
   const least=rule=>rule.trigger.kind==='button'?'member':'admin';
   const asked=await inCompany(by,async db=>{
    const [rule]=await db.query('select id,board_id as board,trigger,actions,enabled,stopped,changed_at::text as changed from plan_board.rules where id=$1 and company_id=$2',[idOf(ruleId),by.company]);
    if(!rule||(rule.trigger.kind!=='button'&&rule.trigger.kind!=='schedule')) throw notFound();
    await boardFor(db,by,rule.board,least(rule));
    if(!rule.enabled||rule.stopped) throw new Refused(409,'buttonOff');
    const card=rule.trigger.on==='card'?idOf(body.card):null;
    if(card&&!(await db.query('select 1 from plan_board.cards where id=$1 and board_id=$2 and archived_at is null',[card,rule.board])).length) throw notFound();
    return {rule,card};
   });
   const link=await linkIn(inCompany,by.company,origin,asked.rule.actions.some((/** @type {{do:string}} */ action)=>action.do==='report'));
   // Whether the button, as it stood when it ran, closes its card once its actions are done (#2594).
   let closes=false;
   // Run under the turn-on the gate let the press through under, and only while the presser may still press it, asked
   // again under the run's locks: one taken off the board, made an Observer, or given a lesser Role in the Company
   // meanwhile (a Viewer), or gone from it, presses nothing (#2089), as ruleRunner reads a maker's Role again.
   const ran=await runRule(by.company,asked.rule,{card:asked.card,calendar:!asked.card,pressed:by.person,onSince:by.onSince??null,link,
    // Still what was pressed, as it then stood: one changed meanwhile, or turned off and on again, does not run (#2089).
    still:async(db,now)=>{
     if(now.changed!==asked.rule.changed||now.trigger.kind!==asked.rule.trigger.kind||(now.trigger.on==='card')!==Boolean(asked.card)) return false;
     // Gone from the Company meanwhile, they count as a Guest, as ruleRunner counts a maker gone: the boards they are on alone.
     const [presser]=await db.query('select role from plan_board.people where company_id=$1 and person_id=$2',[by.company,by.person]);
     await boardFor(db,{...by,role:presser?.role??guest},now.board,least(now));
     // Its lists as it now stands: a list since archived or moved to another board is none of them.
     if(asked.card&&now.trigger.kind==='button'&&now.trigger.lists&&!(await db.query(`select 1 from plan_board.cards c join plan_board.lists l on l.id=c.list_id
      where c.id=$1 and c.board_id=$2 and l.archived_at is null and l.id=any($3::uuid[])`,[asked.card,now.board,now.trigger.lists])).length) throw new Refused(409,'buttonCardMoved');
     return true;
    },after:async(_db,now)=>{ closes=now.trigger.kind==='button'&&now.trigger.close===true; }});
   // Changed meanwhile (turned off, changed, or made another kind of rule), it did not run.
   if(!ran) throw new Refused(409,'buttonChanged');
   // "Close the card after running" is a button's own field, run when its actions are done: a run that failed keeps the card open, with why.
   return closes&&ran.outcome==='done'&&asked.card?{...ran,close:true}:ran;
  },
 };
};
