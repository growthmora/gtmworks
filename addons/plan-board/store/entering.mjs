import { agentRole } from '../contract.mjs';
import { roleOf } from '../public/card-role.mjs';
import { sendsToReview } from '../public/rule-sets.mjs';
import { heard } from '../rules.mjs';
import { mirrored } from './rows.mjs';
import { readBoard } from './access.mjs';

// What happens to a card that enters a list (#5841): the rules of a board that act on a card made in a list or moved into
// it, which each list's head says in one line; and, in a list whose rule sends its cards to the board's reviewer, whether
// each card was sent, and why one was not. Read from the rules, the cards' submissions and the activity as they are, so
// nothing here is kept: a rule changed, turned off or deleted is no longer said.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * Where a card of a list that sends to review stands: with the reviewer (`waiting`), on hold or answered (`state`); or
 * not sent, and `why`: a refusal's own word (`about` the channel or file it names), or `sending` until the rule has run,
 * `changed` since it was sent, `withdrawn`, `allowed` again after a rejection, `same` as when changes were asked for,
 * `byRule` moved here by a rule or a button, which sets no rule going, `other` a way in the rule does not act on, or
 * `before` the rule was there.
 * @typedef {{state:string,why?:undefined,about?:undefined}|{why:string,about?:{channel?:string,attachment?:string},state?:undefined}} Standing
 */

/** The rules that are on and act on a card entering a list, in the order they were made. @param {Connection} db @param {string} board @returns {Promise<any[]>} */
const rulesEntering=(db,board)=>db.query(`select id,name,trigger,actions,maker,seen from plan_board.rules where board_id=$1 and enabled and stopped is null
 and trigger->>'kind'='card' and trigger->>'event' in ('added','created','moved') order by made_at,id`,[board]);

const after=(/** @type {Date|null|undefined} */ one,/** @type {Date|null|undefined} */ other)=>Boolean(one)&&(!other||new Date(one)>new Date(other));
/** Where one card stands, from its newest submission, how it last came into its list, and what a rule last could not send. @param {any} card @param {any[]} sending the rules that send its list's cards @returns {Standing} */
function standingOf({sent,entry,unsent},sending) {
 const missed=unsent&&(!entry||Number(unsent.id)>Number(entry.id))?unsent:null, notSent=()=>({why:missed.after.why,...missed.after.about?{about:missed.after.about}:{}});
 if(sent&&!sent.withdrawn_at&&!sent.changed_at&&!sent.allowed_at) {
  const state=sent.answer??(sent.held_at?'onHold':'waiting'), since=sent.answered_at??sent.held_at;
  if(state==='waiting'||state==='accepted') return {state};
  // Come in again since the answer: what it would take to send it is said, in place of the answer it has.
  if(missed&&after(missed.at,since)) return notSent();
  return state==='changes'&&after(entry?.at,since)?{why:'same'}:{state};
 }
 if(missed&&after(missed.at,sent?.submitted_at)) return notSent();
 const hears=entry?sending.filter(rule=>heard(rule.trigger,entry,rule.maker)):[];
 if(hears.some(rule=>Number(rule.seen)<Number(entry.id))) return {why:'sending'};
 // It came in since it was last sent, in a way that sets none of them going.
 if(entry&&!hears.length&&after(entry.at,sent?.submitted_at)) return {why:entry.rule?'byRule':'other'};
 return {why:sent?sent.withdrawn_at?'withdrawn':sent.allowed_at?'allowed':'changed':entry?'before':'other'};
}
/**
 * The cards of a board's lists that send to review, each with where it stands. @param {Connection} db @param {string} board @param {any[]} rules
 * @returns {Promise<(Standing&{id:string,name:string|null,list:string,mirrorOf:string|null})[]>}
 */
async function standings(db,board,rules) {
 const sending=rules.filter(rule=>sendsToReview(rule.actions));
 if(!sending.length) return [];
 const lists=sending.some(rule=>!rule.trigger.list)?null:sending.map(rule=>rule.trigger.list);
 const cards=await db.query(`select c.id,c.name,c.list_id as list,c.template,c.mirror_of as "mirrorOf",
   (select row_to_json(s) from (select submitted_at,changed_at,withdrawn_at,held_at,allowed_at,answer,answered_at from plan_board.content_submissions where card_id=c.id order by version desc limit 1) s) as sent,
   (select row_to_json(e) from (select a.id,a.at,a.kind,a.list_id as list,a.card_id as card,a.person_id as person,a.before,a.after,a.rule_id as rule from plan_board.activity a where a.card_id=c.id and a.board_id=c.board_id and a.list_id=c.list_id
     and (a.kind='card.created' or (a.kind='card.moved' and a.after->>'list'=a.list_id::text and a.before->>'list' is distinct from a.after->>'list')) order by a.id desc limit 1) e) as entry,
   (select row_to_json(u) from (select a.id,a.at,a.after from plan_board.activity a where a.card_id=c.id and a.board_id=c.board_id and a.kind='card.content_unsent' order by a.id desc limit 1) u) as unsent
  from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.board_id=$1 and c.archived_at is null and l.archived_at is null and ($2::uuid[] is null or c.list_id=any($2)) order by l.position,c.position,c.id`,[board,lists]);
 // A separator divides its list and is no piece; a template is one only once it was sent; a mirror is sent from the card it shows.
 return cards.filter(card=>roleOf(card.name??'')?.role!=='separator').flatMap(({sent,entry,unsent,template,...card})=>{
  const standing=standingOf({sent,entry,unsent},sending.filter(rule=>!rule.trigger.list||rule.trigger.list===card.list));
  return template&&standing.why?[]:[{...card,...card.mirrorOf?{why:'contentMirror'}:standing}];
 });
}

/**
 * What a board says of its lists' rules on a card that enters one, and where each card of a list that sends to review
 * stands; null on a board with no such rule, which shows nothing of it, and to a visitor or an Agent.
 * @param {Connection} db @param {Asker} by @param {string} board
 */
export async function enteringOn(db,by,board) {
 // An Agent reads a board's rules only through the tools of one that manages it (automation.mjs rulesRead).
 if(by.role==='visitor'||by.role===agentRole) return null;
 const rules=await rulesEntering(db,board);
 if(!rules.length) return null;
 return {rules:rules.map(({id,name,trigger,actions})=>({id,name,trigger,actions})),cards:Object.fromEntries((await standings(db,board,rules)).map(({id,name:_name,list:_list,mirrorOf:_mirrorOf,...standing})=>[id,standing]))};
}
/**
 * The cards of a board that stand in a list that sends to review and were not sent, for its reviewer's page: a mirror
 * by the name of the card it shows, or by none when the reviewer does not read that card.
 * @param {Connection} db @param {Asker} by @param {string} board
 */
export const notSentOn=async(db,by,board)=>(await mirrored(db,by,(await standings(db,board,await rulesEntering(db,board))).filter(({why})=>why&&why!=='sending')))
 .map(({id,name,why,about,mirror})=>({card:id,name:name??mirror?.name??null,why,...about?{about}:{}}));

/** @param {StoreFrame} frame */
export const enteringStore=({inCompany})=>({
  /** The same, read by itself as the board's rules and cards change. @param {Asker} by @param {string} boardId */
  entering:(by,boardId)=>inCompany(by,async db=>({entering:await enteringOn(db,by,(await readBoard(db,by,boardId)).id)}),{snapshot:true}),
});
