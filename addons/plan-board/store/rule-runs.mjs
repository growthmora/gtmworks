import { dateOn, later, nextRun } from '../dates.mjs';
import { Refused } from '../refused.mjs';
import { sendsToReview } from '../public/rule-sets.mjs';
import { heard, heardKinds, otherBoards, reviewBoards } from '../rules.mjs';
import { agentRole } from '../contract.mjs';
import { accessOf, lockedCard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { ruleStopped } from './automation.mjs';
import { attachmentOff, coverSet } from './attachments.mjs';
import { copyOne } from './card-actions.mjs';
import { changeOne, memberOff, memberOn } from './cards.mjs';
import { checklistOff } from './checklists.mjs';
import { commentOne, copyComments } from './comments.mjs';
import { answerStands, contentSent, sentAlready } from './content.mjs';
import { labelOff, labelOn } from './labels.mjs';
import { sortList } from './lists.mjs';
import { origin, step } from './positions.mjs';
import { aboutCard, iso } from './rows.mjs';
import { reportOn } from './report-cards.mjs';
import { cardMade, contentOn, nothingMatched } from './rule-content.mjs';
import { stickerOff } from './stickers.mjs';

// Running a board's automation rules (#1392, spec #1365 "Automation and board features"): inside the Add-on, on its own
// clock (server.mjs, `automate`), as the person who made each rule, with no quota. A card rule reads its board's activity
// after the last entry it read, and acts on each card an event of its trigger happened to (#2594: made or moved into its
// list, marked complete, given a label or a member, its content answered by the reviewer, and so on); a list rule, on a list made, renamed or archived; a due rule acts on each card whose due
// date comes within its time, once for each due date; a calendar rule runs when its time comes, on each card of its list.
// Each run is one transaction: its actions are made as its maker would make them, each an activity entry naming the rule,
// and the run is a line of the rule's log, done or failed with why. A failed run changes nothing on the board. A rule
// whose maker left the Company, or no longer changes cards on its board (taken off it, or made an Observer), stops, says
// why on the board's activity and in its log, and runs no more until an Admin turns it on again (store/automation.mjs).
// A change a rule made sets no rule going, so rules never run in a loop.
// A rule an Agent made (#5563, ADR 0106) runs as that Agent, with a board Member's rights on this board alone, while the
// Agent manages the board; no longer, it stops, whether it was due, waiting or pressed.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('../rules.mjs').Trigger} Trigger */
/** @typedef {import('../rules.mjs').Action} Action */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {{id:string,board:string,name:string,trigger:Trigger,actions:Action[],maker:string,byAgent?:boolean,seen?:string,next_at?:Date|null,changed?:string}} Rule */

/** How many activity entries a card rule reads in one pass, and how many due cards it acts on. */
const pageOfEntries=200, pageOfDues=50;

/** The position at the top or the bottom of a list, for a card moved or copied there. @param {Connection} db @param {string} list @param {string} card */
async function placeIn(db,list,card,at) {
 const [{first,last}]=await db.query('select min(position) as first,max(position) as last from plan_board.cards where list_id=$1 and archived_at is null and id<>$2',[list,card]);
 return first===null?origin:at==='top'?first/2:last+step;
}
/**
 * Why a rule stops, its maker no longer there to run as, or null: a person who left the Company, or changes no card on the
 * board any more; an Agent that no longer manages it (#5563), taken off the board or out of the Company included.
 * @param {import('./access.mjs').Access} access the maker's, on the rule's board @param {{byAgent:boolean,role:string|null}} maker
 */
const makerGone=(access,{byAgent,role})=>byAgent?access.manages?null:'agentNotManager':!role?'leftCompany':access.role===null||access.role==='observer'?'leftBoard':null;
/** What a rule's sort asks of a list's sort: its keys alone. @param {Action} action */
const sortAsked=({by,order,field,then})=>({by,order,field,then});

/**
 * One action of a rule on one Plan card, as its maker: each through the very write a person's own act goes through, so
 * it is refused as theirs would be. @param {Connection} db @param {Asker} by @param {string} cardId @param {Action} action
 * @param {Map<string,string>} agentNames @param {string} ruleBoard the rule's board, where a move or copy naming no board goes
 * @param {string} [who] whom "join" and "leave" put on or take off the card: the person who pressed a button (#1393),
 * so "I'm on it" puts its presser on the card; otherwise the rule's maker, a scheduled rule run now included.
 * @param {string} [checked] the name "Send to review" says checked the piece when the action names nobody (#5841)
 */
async function actOn(db,by,cardId,action,agentNames,ruleBoard,who=by.person,checked='') {
 const card=await lockedCard(db,by,cardId);
 const due=card.due_at?iso(card.due_at):undefined;
 switch(action.do) {
  case 'move': case 'copy': {
   // To a list of another board, the card goes as a person's move or copy there does (#1379): its maker must change cards on it.
   // One naming no board goes to the rule's own, wherever an earlier action of the run took the card.
   const target=action.board??ruleBoard;
   const there=target!==card.board?{board:target}:{};
   const position=await placeIn(db,/** @type {string} */(action.list),card.id,action.at);
   if(action.do==='move') return changeOne(db,by,card.id,{...there,list:action.list,position});
   const copy=await copyOne(db,by,card.id,{...there,name:card.name,list:action.list,position,keep:['checklists','labels','members','fields']});
   if(action.comments) await copyComments(db,card.id,copy.id);
   return copy;
  }
  // The card itself marked, or its due date: a card's mark is its due date's once it has one (store/cards.mjs).
  case 'complete': return changeOne(db,by,card.id,{complete:action.on,due});
  case 'dueComplete': return due&&card.complete!==action.on?changeOne(db,by,card.id,{complete:action.on,due}):null;
  case 'remove': return removeFrom(db,by,card,action);
  case 'join': return memberOn(db,by,card.id,{person:who});
  case 'leave': {
   const [member]=await db.query('select 1 from plan_board.card_members where card_id=$1 and person_id=$2',[card.id,who]);
   return member?memberOff(db,by,card.id,who):null;
  }
  case 'dates': {
   const zone=/** @type {string} */(action.zone);
   const set=(action.on==='later'||!action.on?later(new Date(),/** @type {number} */(action.amount),/** @type {string} */(action.unit),zone):dateOn(/** @type {any} */(action),new Date())).toISOString();
   const start=action.which==='start'?set:iso(card.start_at), dueAt=action.which==='due'?set:due??null;
   return changeOne(db,by,card.id,{dates:{start,due:dueAt,repeat:dueAt?card.repeat:null,reminder:dueAt?card.reminder:null,zone:card.repeat_zone??'UTC'},due:due??null});
  }
  case 'sort': return sortList(db,by,card.list,sortAsked(action));
  case 'label': return labelOn(db,by,card.id,{label:action.label});
  case 'member': return memberOn(db,by,card.id,{person:action.person});
  case 'comment': return commentOne(db,by,card.id,{body:action.text});
  // The Agent is mentioned as the maker would mention it in a comment (#1384): their comment starts its Run, and an
  // Agent no longer picked for them is refused there. An Agent's rule asks this one Agent alone, a member of its board (#5563).
  case 'mention': {
   const name=agentNames.get(/** @type {string} */(action.agent));
   if(!name) throw new Refused(400,'agentInvalid');
   return commentOne(db,by.role===agentRole?{...by,asks:action.agent}:by,card.id,{body:`[@${name.replace(/[[\]\n]/g,' ')}](agent:${action.agent}) ${action.text}`});
  }
  // A card made in the list the action names, or this card's own, as a person adds one (#2594).
  case 'createCard': return cardMade(db,by,action,action.list??card.list,action.list?ruleBoard:card.board);
  case 'addChecklist': case 'setField': case 'clearField': case 'item': return contentOn(db,by,card,action);
  // The card's content as it stands, submitted to the reviewer of the board it is on (#5841): never an answer.
  case 'submitContent': return contentSent(db,by,card,action.checkedBy??checked);
  default: throw new Refused(400,'actionInvalid');
 }
}

/** What the log says an action did: its kind, `removeNothing` for a remove or an item action by title that found nothing, or `submitRepeated` for content that was sent already (#5841). @param {Action} action @param {unknown} result */
const didOf=(action,result)=>result===nothingMatched?'removeNothing':result===sentAlready?'submitRepeated':action.do;
/** The name of who set a run going, a person or an Agent, or its maker's once they left the Company. @param {Connection} db @param {string} company @param {string|null} acted @param {string} maker @returns {Promise<string>} */
const nameOf=async(db,company,acted,maker)=>{
 const named=await db.query(`select person_id as id,name from plan_board.people where company_id=$1 and person_id=any($2::uuid[]) union all select agent_id,name from plan_board.agents where company_id=$1 and agent_id=any($2::uuid[])`,[company,[acted??maker,maker]]);
 return (named.find(one=>one.id===acted)??named[0])?.name??'…';
};
/** What of a refusal the log and the card say beside its word (#5841): the channel it is about, and the file. @param {unknown} error @returns {{channel?:string,attachment?:string}|null} */
const aboutOf=error=>{
 const detail=error instanceof Refused?error.detail??{}:{}, about=Object.fromEntries(['channel','attachment'].flatMap(key=>typeof detail[key]==='string'?[[key,detail[key]]]:[]));
 return Object.keys(about).length?about:null;
};
/** A card a rule was to send to the reviewer and did not, said on the card itself (#5841), while it is still on the rule's board: one moved away or archived since is no longer this rule's to speak of. @param {Connection} db @param {Asker} by @param {string} board @param {string} cardId @param {string} why @param {object|null} about */
async function unsentSaid(db,by,board,cardId,why,about) {
 const [card]=await db.query('select id,board_id as board,list_id as list from plan_board.cards where id=$1 and board_id=$2 and archived_at is null',[cardId,board]);
 if(card) await recordActivity(db,by,{...aboutCard(card),kind:'card.content_unsent',after:{why,...about?{about}:{}}});
}

/**
 * What a rule's "remove" takes off a card, each as a person's own removal: its labels or one of them, its members, its
 * checklists or those of a title, its file attachments or links of a title, its stickers, its cover, or its start or due date or both. @param {Connection} db @param {Asker} by @param {any} card @param {Action} action
 */
async function removeFrom(db,by,card,action) {
 switch(action.what) {
  case 'labels': case 'label':
   for(const {label} of await db.query('select label_id as label from plan_board.card_labels where card_id=$1 and ($2::uuid is null or label_id=$2)',[card.id,action.label??null])) await labelOff(db,by,card.id,label);
   return null;
  case 'members': for(const {person} of await db.query('select person_id as person from plan_board.card_members where card_id=$1 order by added_at',[card.id])) await memberOff(db,by,card.id,person); return null;
  case 'checklists': case 'checklist':
  {
   const checklists=await db.query('select id,name from plan_board.checklists where card_id=$1 and ($2::text is null or name=$2) order by position',[card.id,action.title??null]);
   for(const checklist of checklists) await checklistOff(db,by,card,checklist);
   return action.title&&!checklists.length?nothingMatched:null;
  }
  // A file attachment or a link of exactly the title asked, each so named; none, and the run's log says nothing matched.
  case 'attachment': case 'link': {
   const attachments=await db.query(`select id,name,file from plan_board.attachments where card_id=$1 and name=$2 and (url is null)=$3 order by created_at`,
    [card.id,action.title,action.what==='attachment']);
   for(const attachment of attachments) await attachmentOff(db,by,card,attachment);
   return attachments.length?null:nothingMatched;
  }
  case 'stickers': for(const {id} of await db.query('select id from plan_board.card_stickers where card_id=$1 order by placed_at',[card.id])) await stickerOff(db,by,card,id); return null;
  case 'cover': return coverSet(db,by,card,null);
  default: {
   const start=action.what==='start'||action.what==='dates'?null:iso(card.start_at);
   const due=action.what==='due'||action.what==='dates'?null:card.due_at?iso(card.due_at):null;
   if(start===iso(card.start_at)&&due===(card.due_at?iso(card.due_at):null)) return null;
   return changeOne(db,by,card.id,{dates:{start,due,repeat:due?card.repeat:null,reminder:due?card.reminder:null,...due&&card.repeat?{zone:card.repeat_zone??'UTC'}:{}},due:card.due_at?iso(card.due_at):null});
  }
 }
}

/** A refusal's word for the log, or `failed` for an error of another kind (written to the server's log). @param {unknown} error */
const whyOf=error=>{
 if(error instanceof Refused) return error.reason;
 console.error(`A rule's run failed: ${/** @type {Error} */(error).message}`);
 return 'failed';
};

/**
 * What runs one rule (`runRule`, below), for the Add-on's clock and for a button's press (store/buttons.mjs).
 * @param {StoreFrame} frame
 */
export const ruleRunner=({inCompany,words})=>{
 /**
  * One run of a rule, in a transaction of its own in its Company: its board locked first, as every change locks it, then
  * the rule. A rule turned off, stopped or deleted meanwhile does nothing; its maker gone, it stops. Otherwise its actions
  * act on the card (or each card of its calendar list) behind a savepoint: a refusal undoes them all, and the run is
  * logged as failed with the refusal's word. `after` is what the run also writes, done or failed: where the rule's
  * reading stands, the due date it acted on, when it runs next.
  * @param {string} company @param {{id:string,board:string}} asked
  * `stopOnly` only stops a rule whose maker is gone, and runs nothing. `list` is the list a list rule (#2594) heard made,
  * renamed or archived: its actions create cards there, or where they name. `answered` is the submission whose answer a
  * card rule heard (#5657): one that no longer stands fails the run with why, and nothing is changed.
  * `still` says, under the rule's lock, whether what the pass read still sets this rule going as it now stands: a rule
  * changed, turned on again or run by another pass meanwhile does not act on it.
  * `pressed` names who pressed a button (#1393), written on its line of the log; `link` the address of a card a report
  * names, or '' (reports.mjs); `onSince` the turn-on the gate let a press through under, so a press the gate let through
  * before the Plan board was turned off runs nothing, even once it is on again (frame.mjs inCompany). The run's outcome is answered: done, failed or stopped, with why and what it did; nothing
  * when the rule did not run. One run of a rule on a card (or on its list) at a time: a press while that run is going is
  * refused (409 buttonRunning), not run again after it, so a double press or a second tab copies nothing twice; the
  * clock's runs wait for it instead.
  * `acted` is the person or Agent whose change the rule heard (#5841): who checked the piece it sends to review, when the action names nobody.
  * @param {{card?:string|null,list?:string|null,answered?:string|null,acted?:string|null,calendar?:boolean,stopOnly?:boolean,pressed?:string|null,onSince?:string|null,link?:(card:string)=>string,still?:(db:Connection,rule:Rule)=>Promise<boolean>|boolean,after:(db:Connection,rule:Rule)=>Promise<void>}} run
  * @returns {Promise<{outcome:'done'|'failed'|'stopped',why:string|null,did:string[],about?:object,unsent?:number}|undefined>} `about` what the why is about, and `unsent` how many cards of its list were not sent to review, each with a line of its own (#5841)
  */
 const runRule=(company,asked,{card=null,list:heardList=null,answered=null,acted=null,calendar=false,stopOnly=false,pressed=null,onSince=null,link=()=>'',still=()=>true,quiet=false,after})=>inCompany({company,onSince},async db=>{
  // Taken before any other lock, and only here, so it orders nothing against a person's change.
  const runKey=[`${asked.id}:${card??heardList??''}`];
  if(pressed) { const [free]=await db.query("select pg_try_advisory_xact_lock(hashtext('plan_board.rule_run'),hashtext($1)) as free",runKey); if(!free.free) throw new Refused(409,'buttonRunning'); }
  else await db.query("select pg_advisory_xact_lock(hashtext('plan_board.rule_run'),hashtext($1))",runKey);
  const [maker]=await db.query('select r.maker,r.actions,r.by_agent as "byAgent",p.role from plan_board.rules r left join plan_board.people p on p.person_id=r.maker and p.company_id=r.company_id where r.id=$1',[asked.id]);
  if(!maker) return;
  // Every board the rule may move or copy to locked first, in the order a person's move between boards locks them.
  await db.query('select id from plan_board.boards where id=any($1::uuid[]) order by id for update',[[asked.board,...otherBoards(maker.actions,asked.board)]]);
  /** @type {Asker} */
  // In a Run a rule's "mention an Agent" started (#3421, ADR 0068 item 5), the rule's comments ask no Agent either, and
  // what it does is marked as done in that Run.
  const by={company,person:maker.maker,...maker.byAgent?{agent:maker.maker,role:agentRole}:{role:maker.role??'guest'},rule:asked.id,acted:pressed??acted,unasked:!pressed,...quiet?{asksNoAgent:true,inRuleRun:true}:{}};
  const access=await accessOf(db,by,asked.board,{lock:true});
  const [rule]=/** @type {Rule[]} */(await db.query(`select id,board_id as board,name,trigger,actions,maker,by_agent as "byAgent",seen,next_at,changed_at::text as changed from plan_board.rules where id=$1 and enabled and stopped is null for update`,[asked.id]));
  if(!rule||rule.maker!==by.person||rule.byAgent!==maker.byAgent) return;
  if(!stopOnly&&!await still(db,rule)) return;
  // A closed board waits: its rules run again once it is reopened, on what happens from then on.
  if(access.closed) { await after(db,rule); return; }
  const gone=makerGone(access,maker);
  if(gone) { await ruleStopped(db,by,rule,gone,{card,pressed}); return {outcome:'stopped',why:gone,did:[]}; }
  if(stopOnly) return;
  const agentNames=new Map((await db.query('select agent_id as id,name from plan_board.agents')).map(row=>[row.id,row.name]));
  const sent=db.changes.length, told=db.notes.length;
  await db.query('savepoint rule_run');
  /** @type {string[]} */
  const did=[];
  let why=null, about=null;
  const sends=sendsToReview(rule.actions), checked=sends?await nameOf(db,company,pressed??acted,rule.maker):'';
  /** The cards of its list it could not send, and so left as they were (#5841). @type {{card:string,why:string,about:object|null}[]} */
  const unsent=[];
  // Join and leave act on the presser of a button only: a scheduled rule run now by an Admin acts on its maker, as its
  // own run on the clock does.
  const who=rule.trigger.kind==='button'&&pressed?pressed:by.person;
  try {
   // An Agent's rule acts on its own board alone (#5563), whatever it was saved with.
   if(rule.byAgent&&otherBoards(rule.actions,rule.board).length) throw new Refused(403,'agentOtherBoard');
   if(calendar&&(rule.trigger.kind==='schedule'||rule.trigger.kind==='button')) {
    // Its actions in their order: a sort or a report once, at its place; each other on each card the list had. The list
    // is acted on only while it is on the rule's board: one moved to another board is no longer this rule's to change. A
    // mirror is its own board's card, changed there, as every whole-list read of the board leaves it out (calendar.mjs).
    // A rule that only reports names no list (#1393).
    // A list only reports are made beside is not read: one gone from the board stops nothing they do.
    const list=rule.actions.every(action=>action.do==='report')?null:rule.trigger.list??null;
    if(list) {
     const [here]=await db.query('select 1 from plan_board.lists where id=$1 and board_id=$2',[list,rule.board]);
     if(!here) throw new Refused(404,'listGone');
    }
    let cards=list?(await db.query('select id from plan_board.cards where list_id=$1 and board_id=$2 and archived_at is null and not template and mirror_of is null order by position,id',[list,rule.board])).map(row=>row.id):[];
    // One card of the list with something missing holds back none of the others (#5841): it is left as it is, and said.
    if(sends) for(const one of cards) {
     try { for(const board of reviewBoards(rule.actions,rule.board)) await contentSent(db,by,await lockedCard(db,by,one),checked,{dry:true,board}); }
     catch(error) { if(!(error instanceof Refused)) throw error; unsent.push({card:one,why:error.reason,about:aboutOf(error)}); }
    }
    cards=cards.filter((/** @type {string} */ one)=>!unsent.some(left=>left.card===one));
    for(const action of rule.actions) {
     if(action.do==='report') { await reportOn(db,by,rule.board,action,{zone:rule.trigger.zone,link,words}); did.push('report'); }
     else if(action.do==='sort'&&list) { await sortList(db,by,list,sortAsked(action),rule.board); did.push('sort'); }
     // A card is made once for the run, in the list it names or the rule's, not once for each card of the list (#2594).
     else if(action.do==='createCard'&&(action.list??list)) { await cardMade(db,by,action,/** @type {string} */(action.list??list),rule.board); did.push('createCard'); }
     else for(const one of cards) did.push(didOf(action,await actOn(db,by,one,action,agentNames,rule.board,who,checked)));
    }
   } else if(heardList) {
    // A list's own rule (#2594): the cards its actions create, in the list it heard or the one they name. The list heard
    // must still be an open list of the rule's board; one gone, moved or archived since is no place to make one.
    for(const action of rule.actions) {
     const [here]=await db.query('select 1 from plan_board.lists where id=$1 and board_id=$2 and archived_at is null',[action.list??heardList,rule.board]);
     if(!here) throw new Refused(404,'listGone');
     await cardMade(db,by,action,action.list??heardList,rule.board);
     did.push('createCard');
    }
   } else if(card) {
    const [there]=await db.query('select 1 from plan_board.cards where id=$1 and board_id=$2 and archived_at is null',[card,rule.board]);
    if(!there) throw new Refused(404,'cardGone');
    if(answered) await answerStands(db,answered);
    // An act in a Run a rule's "mention an Agent" started sets no rule's mention going (#3421, ADR 0068): no loop of
    // Runs. The rule's other actions still run.
    for(const action of rule.actions) if(!(quiet&&action.do==='mention')) did.push(didOf(action,await actOn(db,by,card,action,agentNames,rule.board,who,checked)));
   }
   await db.query('release savepoint rule_run');
  } catch(error) {
   await db.query('rollback to savepoint rule_run');
   // What the undone actions would have sent and told is not sent: they were never made.
   db.changes.length=sent; db.notes.length=told;
   why=whyOf(error); about=aboutOf(error);
   did.length=0; unsent.length=0;
  }
  const logged=(/** @type {string|null} */ on,/** @type {string|null} */ failed,/** @type {object|null} */ what)=>db.query(`insert into plan_board.rule_runs(company_id,board_id,rule_id,card_id,card_name,outcome,why,did,pressed_by,maker,about)
   values ($1,$2,$3,$4,(select name from plan_board.cards where id=$4),$5,$6,$7::jsonb,$8,$9,$10::jsonb)`,
   [company,rule.board,rule.id,on,failed?'failed':'done',failed,JSON.stringify(failed?[]:did),pressed,rule.maker,what&&JSON.stringify(what)]);
  await logged(card,why,about);
  // What was to go to the reviewer and did not is said on its card, and on a line of its own when the run was of a list.
  if(why&&card&&sends) await unsentSaid(db,by,rule.board,card,why,about);
  for(const left of unsent) { await logged(left.card,left.why,left.about); await unsentSaid(db,by,rule.board,left.card,left.why,left.about); }
  await after(db,rule);
  return {outcome:why?'failed':'done',why,did,...about?{about}:{},...unsent.length?{unsent:unsent.length}:{}};
 });
 return runRule;
};

/** The Company's address in gtmworks (its slug), or ''. @param {Connection} db @returns {Promise<string>} */
const slugOf=async db=>(await db.query('select slug from plan_board.company_address'))[0]?.slug??'';
/**
 * The address of a card of the Company a report names, read only when a report may be made (`reports`) and the install's
 * address is known: read in a snapshot of its own, so an address that cannot be read makes the report's cards unlinked
 * and stops no rule. @param {(by:{company:string},work:(db:Connection)=>Promise<string>,options:{snapshot:boolean})=>Promise<string>} inCompany
 * @param {string} company @param {string} origin @param {boolean} reports
 */
export const linkIn=async(inCompany,company,origin,reports)=>{
 if(!origin||!reports) return ()=>'';
 const slug=await inCompany({company},slugOf,{snapshot:true}).catch(error=>{ console.error(`Reading the Company's address failed: ${error.message}`); return ''; });
 return cardLink(origin,slug);
};
/** The address of a card in gtmworks's frame at the install's address, or '' when it is not known. @param {string} origin @param {string} slug */
export const cardLink=(origin,slug)=>(/** @type {string} */ card)=>origin&&slug?`${origin}/c/${slug}/plan/c/${card}`:'';

/** @param {StoreFrame} frame */
export const ruleRunsStore=frame=>{
 const {inCompany,pool}=frame;
 const runRule=ruleRunner(frame);

 /** Each Company whose Plan board is on: a Company turned off runs no rule. @returns {Promise<string[]>} */
 const companiesOn=async()=>(await pool.query(`select c.company_id from plan_board.companies c where public.plan_board_on(c.company_id,null)`)).rows.map(row=>row.company_id);
 /**
  * Every rule of a Company that is on and not stopped, on an open board, with its maker's role, in one read: a Company
  * with none costs its pass this one read and nothing more (the local stack passes every second). @param {string} company
  * @returns {Promise<Array<Rule&{byAgent:boolean,role:string|null,due:boolean}>>}
  */
 const rulesIn=company=>inCompany({company},db=>db.query(`select r.id,r.board_id as board,r.trigger,r.actions,r.seen,r.maker,r.by_agent as "byAgent",r.changed_at::text as changed,r.next_at,p.role,
  r.next_at is not null and r.next_at<=now() as due
  from plan_board.rules r join plan_board.boards b on b.id=r.board_id left join plan_board.people p on p.person_id=r.maker and p.company_id=r.company_id
  where r.enabled and r.stopped is null and b.closed_at is null order by r.made_at,r.id`),{snapshot:true});

 return {
  /**
   * One pass of every Company's rules (server.mjs, every few seconds): each card rule over its board's new activity,
   * each due rule over the cards now due within its time, each calendar rule whose time came. A run that fails to be
   * written at all is written to the server's log, and the pass goes on to the next. A report links the cards it names
   * at `origin`, the install's address, when it is known. A button runs only when pressed (store/buttons.mjs).
   * @param {{origin?:string}} [how] @returns {Promise<number>} runs
   */
  async automate({origin=''}={}) {
   let runs=0;
   for(const company of await companiesOn()) {
    const rules=await rulesIn(company).catch(()=>[]);
    if(!rules.length) continue;
    const link=await linkIn(inCompany,company,origin,rules.some(rule=>rule.actions.some(action=>action.do==='report')));
    // A rule whose maker left the board or the Company stops on the pass after, not only when it would next run: read
    // without a lock, and stopped (with the lock) only when its maker is gone. A stopped rule runs nothing more.
    const stopped=new Set();
    for(const rule of rules) {
     try {
      const maker=/** @type {Asker} */({company,person:rule.maker,...rule.byAgent?{agent:rule.maker,role:agentRole}:{role:rule.role}});
      const gone=(!rule.byAgent&&!rule.role)||await inCompany({company},async db=>makerGone(await accessOf(db,maker,rule.board),rule),{snapshot:true});
      if(gone) { await runRule(company,rule,{stopOnly:true,after:async()=>{}}); stopped.add(rule.id); }
     } catch(error) { console.error(`Checking a rule's maker failed: ${/** @type {Error} */(error).message}`); }
    }
    const live=(/** @type {string} */ kind)=>rules.filter(rule=>!stopped.has(rule.id)&&rule.trigger.kind===kind);
    for(const rule of [...live('card'),...live('list')]) {
     try {
      const entries=await inCompany({company},db=>db.query(`select id,kind,list_id as list,card_id as card,person_id as person,before,after,rule_id as rule,in_rule_run as "inRuleRun" from plan_board.activity
       where board_id=$1 and id>$2 and kind=any($3::text[]) order by id limit ${pageOfEntries}`,[rule.board,rule.seen,heardKinds(rule.trigger)]),{snapshot:true});
      const last=entries.at(-1)?.id;
      for(const entry of entries) if(heard(rule.trigger,entry,rule.maker)) {
       // Unread still, and read with the rule as it now stands: a page read before a change is read again after it, so
       // an entry the old trigger passed over is not left behind by one that both triggers hear.
       await runRule(company,rule,{card:entry.card,list:entry.card?null:entry.list,answered:entry.kind==='card.content_answered'?entry.after.submission:null,acted:entry.person,quiet:Boolean(entry.inRuleRun),still:(_db,now)=>now.changed===rule.changed&&Number(now.seen)<Number(entry.id)&&heard(now.trigger,entry,now.maker),after:async db=>{ await db.query('update plan_board.rules set seen=greatest(seen,$2) where id=$1',[rule.id,entry.id]); }});
       runs++;
      }
      // The page is read past only by the rule as it was read: one changed meanwhile reads it again as it now stands.
      if(last) await inCompany({company},db=>db.query('update plan_board.rules set seen=greatest(seen,$2) where id=$1 and changed_at=$3::timestamptz',[rule.id,last,rule.changed]));
     } catch(error) { console.error(`Running a card or list rule failed: ${/** @type {Error} */(error).message}`); }
    }
    for(const rule of live('due')) {
     try {
      const {amount,unit,zone}=/** @type {{amount:number,unit:string,zone:string}} */(rule.trigger);
      const cards=await inCompany({company},db=>db.query(`select c.id,c.due_at as due,
       (select a.in_rule_run from plan_board.activity a where a.card_id=c.id and a.kind in ('card.created','card.due_changed','card.repeated') order by a.id desc limit 1) as "inRuleRun"
       from plan_board.cards c join plan_board.lists l on l.id=c.list_id
       where c.board_id=$1 and c.due_at is not null and not c.complete and c.archived_at is null and l.archived_at is null and not c.template
        and c.due_at>now() and c.due_at<=$2
        and not exists(select 1 from plan_board.rule_dues d where d.rule_id=$3 and d.card_id=c.id and d.due_at=c.due_at) order by c.due_at limit ${pageOfDues}`,[rule.board,later(new Date(),amount,unit,zone),rule.id]),{snapshot:true});
      for(const card of cards) {
       // A due date set in a Run a rule's mention started sets no rule's mention going, as any act in it (ADR 0068 item 5).
       await runRule(company,rule,{card:card.id,quiet:Boolean(card.inRuleRun),
        // The card still due then, within the rule's time as it now stands, and not acted on by another pass.
        still:async (db,now)=>{
         const asks=/** @type {{kind:string,amount:number,unit:string,zone:string}} */(now.trigger);
         return asks.kind==='due'&&(await db.query(`select 1 from plan_board.cards c where c.id=$1 and c.due_at=$2 and c.due_at>now() and c.due_at<=$3
          and not exists(select 1 from plan_board.rule_dues d where d.rule_id=$4 and d.card_id=c.id and d.due_at=c.due_at)`,[card.id,card.due,later(new Date(),asks.amount,asks.unit,asks.zone),now.id])).length>0;
        },
        // The due date it acted on is done with, and so is one its own actions set: a rule's change sets no rule going.
        after:async (db,ran)=>{ await db.query(`insert into plan_board.rule_dues(company_id,board_id,rule_id,card_id,due_at)
         select $1,$2,$3,$4,d from unnest(array[$5::timestamptz,(select due_at from plan_board.cards where id=$4)]) d where d is not null
         on conflict do nothing`,[company,ran.board,ran.id,card.id,card.due]); }});
       runs++;
      }
     } catch(error) { console.error(`Running a due rule failed: ${/** @type {Error} */(error).message}`); }
    }
    for(const rule of live('schedule').filter(rule=>rule.due)) {
     try {
      await runRule(company,rule,{calendar:true,link,still:(_db,now)=>now.trigger.kind==='schedule'&&now.next_at!==null&&new Date(now.next_at)<=new Date(),after:async (db,ran)=>{ await db.query('update plan_board.rules set next_at=$2 where id=$1',[ran.id,nextRun(/** @type {any} */(ran.trigger),new Date())]); }});
      runs++;
     } catch(error) { console.error(`Running a calendar rule failed: ${/** @type {Error} */(error).message}`); }
    }
   }
   return runs;
  },
 };
};
