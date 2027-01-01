import { agentRole, guest } from '../contract.mjs';
import { nextRun } from '../dates.mjs';
import { Refused } from '../refused.mjs';
import { actionsOf, byMember, fieldActions, fieldEvents, triggerWithActions, listOfTrigger, onlyReports, otherBoards, reviewBoards, ruleName, triggerOf } from '../rules.mjs';
import { agentOn, boardFor, idOf, managedBoard, notFound, personReads, readBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { reviewerNamed, staleAnswers } from './content.mjs';
import { valueOf } from './custom-fields.mjs';
import { refuseOff } from './features.mjs';
import { reviewerOf } from './reviewer.mjs';
import { iso } from './rows.mjs';
import { nameOrder } from '../public/folded.mjs';

// A board's automation rules (#1392, spec #1365 stories 29, 66, 78 and 81): made, changed, turned on and off and deleted
// by the board's Admins, read with their log by whoever reads the board. What a trigger and an action may be is
// ../rules.mjs; running them is store/rule-runs.mjs. A rule runs as the Admin who last made or changed it (its maker):
// the Agents its "mention an Agent" offers are those picked for them, and a rule whose maker left the board or the Company
// stops until an Admin turns it on again, becoming its maker.
// An Agent that manages the board (#5563, store/managing.mjs) reads its rules and makes its own, which run as the Agent on
// that board alone and mention the board's own Agents; it changes and deletes the ones it made and no other.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('../rules.mjs').Trigger} Trigger */
/** @typedef {import('../rules.mjs').Action} Action */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The name of a rule's maker, a person or an Agent, as gtmworks has it now (null once they left the Company), in SQL. @param {string} who @param {string} company */
const makerNamed=(who,company)=>`coalesce((select p.name from plan_board.people p where p.person_id=${who} and p.company_id=${company}),(select g.name from plan_board.agents g where g.agent_id=${who} and g.company_id=${company}))`;
/** A rule as the Automation panel reads it, its maker named, and `agent` when it is an Agent (#5563). */
const ruleColumns=`r.id,r.name,r.trigger,r.actions,r.list_id as list,r.enabled,r.stopped,r.made_at as "madeAt",r.changed_at as "changedAt",r.next_at as "nextAt",
 json_build_object('id',r.maker,'name',${makerNamed('r.maker','r.company_id')},'agent',r.by_agent) as maker,
 (select json_build_object('at',x.at,'outcome',x.outcome,'why',x.why) from plan_board.rule_runs x where x.rule_id=r.id order by x.id desc limit 1) as "lastRun"`;
/** @param {any} rule */
const ruleOf=rule=>({...rule,madeAt:iso(rule.madeAt),changedAt:iso(rule.changedAt),nextAt:iso(rule.nextAt),lastRun:rule.lastRun&&{...rule.lastRun,at:new Date(rule.lastRun.at).toISOString()}});
/** A rule as the panel reads it. @param {Connection} db @param {string} id */
const ruleRead=async(db,id)=>ruleOf((await db.query(`select ${ruleColumns} from plan_board.rules r where r.id=$1`,[id]))[0]);

/**
 * A rule's trigger and actions, checked against its board as its maker sees it: each list an open list of the board
 * (or of the other board a move or copy names, one whose cards the maker changes), each label and Custom Field the board's, each person one who reads it, and each Agent one picked for the maker (ADR 0033 item 5); a
 * Guest is offered no Agent. A trigger "by me" is kept as `me`'s id (#3421), the maker's who set it. An Agent's rule
 * (#5563) names no other board, and mentions only Agents that are members of this one. A card button's lists (#5657) are
 * open lists of the board too, but one it already names (`had`) stays though it is gone since, so a button renamed or
 * turned on shows where it did and never in every list.
 * @param {Connection} db @param {Asker} by the maker @param {string} board
 * @param {unknown} trigger @param {unknown} actions @param {string} [me] @param {Trigger} [had] the trigger the rule has now @returns {Promise<{trigger:Trigger,actions:Action[]}>}
 */
async function checked(db,by,board,trigger,actions,me=by.person,had) {
 const did=actionsOf(actions);
 // A report is made on a schedule or a board button's press; one that only reports names no list (#1393).
 const {trigger:read}=triggerWithActions(triggerOf(trigger,{listless:onlyReports(did)}),did);
 // "By me" is kept as the maker's own id (#3421): another Admin's later edit, which makes them the maker, keeps it Omar's.
 const kept=/** @type {any} */(read).by==='me'?{...read,by:me}:read;
 // A sender a trigger names is one who reads the board, as a person or as an Agent on it (an Owner is Admin of every
 // board with no member row); "me" is the maker, who may make the rule.
 const named=/** @type {any} */(read).by==='me'?null:byMember(/** @type {any} */(kept).by);
 if(named&&!await personReads(db,by.company,board,named)) throw new Refused(400,'personInvalid');
 for(const other of otherBoards(did,board)) {
  if(by.role===agentRole) throw new Refused(400,'agentOtherBoard');
  try { await boardFor(db,by,other,'member'); }
  catch(error) { throw error instanceof Refused?new Refused(400,'boardInvalid'):error; }
 }
 const chosen=kept.kind==='button'?kept.lists??[]:[], chosenBefore=had?.kind==='button'?had.lists??[]:[];
 const lists=[[board,listOfTrigger(kept)],...chosen.filter(list=>!chosenBefore.includes(list)).map(list=>[board,list]),...did.map(action=>[action.board??board,action.list])].filter(([,list])=>list);
 const open=new Set((await db.query(`select board_id||':'||id as list from plan_board.lists where archived_at is null and board_id=any($1::uuid[]) and id=any($2::uuid[])`,
  [[...new Set(lists.map(([on])=>on))],lists.map(([,list])=>list)])).map(row=>row.list));
 if(lists.some(([on,list])=>!open.has(`${on}:${list}`))) throw new Refused(400,'listInvalid');
 const labels=[...did.flatMap(action=>action.label?[action.label]:[]),...kept.kind==='card'&&kept.label?[kept.label]:[]];
 const theirs=new Set((await db.query('select id from plan_board.labels where board_id=$1 and id=any($2::uuid[])',[board,labels])).map(row=>row.id));
 if(labels.some(label=>!theirs.has(label))) throw new Refused(400,'labelInvalid');
 const people=[...did.flatMap(action=>action.person?[action.person]:[]),...kept.kind==='card'&&kept.person?[kept.person]:[]];
 for(const person of people) if(!await personReads(db,by.company,board,person)) throw new Refused(400,'personInvalid');
 if((kept.kind==='card'&&fieldEvents.includes(kept.event))||did.some(action=>fieldActions.includes(action.do))) await refuseOff(db,board,'customFields');
 const fields=[...did.flatMap(action=>[action.field,action.then?.field].filter(Boolean)),...kept.kind==='card'&&kept.field?[kept.field]:[]];
 const ours=new Set((await db.query('select id from plan_board.custom_fields where board_id=$1 and id=any($2::uuid[])',[board,fields])).map(row=>row.id));
 if(fields.some(field=>!ours.has(field))) throw new Refused(400,'fieldInvalid');
 // A value a rule sets is one its field takes: a text, a number, a date, a tick, or an option of a dropdown.
 for(const action of did) if(action.do==='setField') {
  const [field]=await db.query('select id,kind from plan_board.custom_fields where id=$1',[action.field]);
  await valueOf(db,field,action.value);
 }
 // Content goes to a board's reviewer, so a rule that sends it is kept only while there is one to send it to (#5841).
 for(const asked of reviewBoards(did,board)) if(!await reviewerOf(db,asked)) throw new Refused(409,'contentNoReviewer');
 const agents=did.flatMap(action=>action.agent?[action.agent]:[]);
 if(by.role===agentRole) {
  for(const agent of agents) if(!(await db.query(`select 1 where ${agentOn('$1::uuid','$2::uuid','$3::uuid')}`,[board,agent,by.company])).length) throw new Refused(400,'agentNotOnBoard');
  return {trigger:kept,actions:did};
 }
 const picked=new Set(agents.length&&by.role!==guest?(await db.query('select agent_id from plan_board.agent_picks where person_id=$1 and agent_id=any($2::uuid[])',[by.person,agents])).map(row=>row.agent_id):[]);
 if(agents.some(agent=>!picked.has(agent))) throw new Refused(400,'agentInvalid');
 return {trigger:kept,actions:did};
}
/** The most rules made together. */
const mostTogether=10;
/** When a rule runs next, if it is a calendar rule: from now. @param {Trigger} trigger */
const nextOf=trigger=>trigger.kind==='schedule'?nextRun(trigger,new Date()):null;
/**
 * A board's calendar rules set to their next time from now, as the board is reopened (#4195): a time that went by while it was
 * closed is not run late. @param {Connection} db @param {string} board
 */
export async function scheduledAnew(db,board) {
 for(const rule of await db.query("select id,trigger from plan_board.rules where board_id=$1 and enabled and stopped is null and trigger->>'kind'='schedule'",[board]))
  await db.query('update plan_board.rules set next_at=$2 where id=$1',[rule.id,nextOf(rule.trigger)]);
}
/** The newest activity entry of a board: a card rule made or changed now acts on what happens after it. @param {Connection} db @param {string} board */
const newestEntry=async(db,board)=>(await db.query('select coalesce(max(id),0) as id from plan_board.activity where board_id=$1',[board]))[0].id;
/** The board locked for a change of its rules: by an Admin, or by an Agent that manages it (#5563). @param {Connection} db @param {Asker} by @param {string} id */
const rulesBoard=(db,by,id)=>by.role===agentRole?managedBoard(db,by,id):boardFor(db,by,id,'admin');
/** The board whose rules are read: whoever reads it, but an Agent only while it manages it (#5563). @param {Connection} db @param {Asker} by @param {string} id */
const rulesRead=(db,by,id)=>by.role===agentRole?managedBoard(db,by,id,{lock:false}):readBoard(db,by,id);
/**
 * A rule stopped, in the transaction that finds or makes its maker gone: why on the rule, on a line of its log and on the
 * board's activity, as the maker. It runs no more until an Admin turns it on. @param {Connection} db @param {Asker} maker
 * @param {{id:string,board:string,name:string}} rule @param {'leftBoard'|'leftCompany'|'agentNotManager'} why
 * @param {{card?:string|null,pressed?:string|null}} [run] the card it would have acted on, and who pressed it
 */
export async function ruleStopped(db,maker,rule,why,{card=null,pressed=null}={}) {
 await db.query('update plan_board.rules set stopped=$2,next_at=null,changed_at=now() where id=$1',[rule.id,why]);
 await db.query(`insert into plan_board.rule_runs(company_id,board_id,rule_id,card_id,card_name,outcome,why,pressed_by,maker)
  values ($1,$2,$3,$4,(select name from plan_board.cards where id=$4),'stopped',$5,$6,$7)`,[maker.company,rule.board,rule.id,card,why,pressed,maker.person]);
 await recordActivity(db,{...maker,rule:null},{board:rule.board,list:null,kind:'rule.stopped',after:{rule:rule.id,name:rule.name,why}});
}
/**
 * A rule of a board of the Company, its board locked for a change of its rules. An Agent changes the ones it made alone
 * (#5563): a person's, and another Agent's, it reads only. @param {Connection} db @param {Asker} by @param {string} id
 */
const lockedRule=async(db,by,id)=>{
 const [found]=await db.query('select board_id as board from plan_board.rules where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 await rulesBoard(db,by,found.board);
 const [rule]=await db.query('select id,board_id as board,name,trigger,actions,list_id as list,enabled,stopped,maker,next_at from plan_board.rules where id=$1 for update',[idOf(id)]);
 if(!rule) throw notFound();
 if(by.role===agentRole&&rule.maker!==by.person) throw new Refused(403,'ruleNotYours');
 return rule;
};

/**
 * A rule's trigger and actions as text that is the same whenever they are: the database keeps an object's keys in its own
 * order, so each object's are sorted; arrays keep theirs, an action's place being part of the rule. @param {unknown} value
 */
const same=value=>JSON.stringify(value,(_key,one)=>one&&typeof one==='object'&&!Array.isArray(one)?Object.fromEntries(Object.entries(one).sort(([a],[b])=>a<b?-1:a>b?1:0)):one);

/** A rule made on a locked board, checked against it, and its activity entry; answers its id. @param {Connection} db @param {Asker} by @param {string} board @param {{name?:unknown,trigger?:unknown,actions?:unknown,enabled?:unknown}} body @returns {Promise<string>} */
async function ruleMade(db,by,board,body) {
 const name=ruleName(body.name);
 const {trigger,actions}=await checked(db,by,board,body.trigger,body.actions);
 if(body.enabled!==undefined&&typeof body.enabled!=='boolean') throw new Refused(400,'enabledInvalid');
 const enabled=body.enabled!==false;
 const [made]=await db.query(`insert into plan_board.rules(company_id,board_id,name,trigger,actions,list_id,maker,seen,next_at,enabled,by_agent)
  values ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$10,$11) returning id`,
 [by.company,board,name,JSON.stringify(trigger),JSON.stringify(actions),listOfTrigger(trigger),by.person,await newestEntry(db,board),enabled?nextOf(trigger):null,enabled,by.role===agentRole]);
 await recordActivity(db,by,{board:board,list:listOfTrigger(trigger),kind:'rule.made',after:{rule:made.id,name}});
 return made.id;
}

/** @param {StoreFrame} frame */
export const automationStore=({inCompany})=>({

  /**
   * A board's rules, in the order they were made, for whoever reads it (#1392): each with its trigger, its actions, its
   * maker, whether it is on or stopped and why, and how its last run went. With them, the Agents the asker may name in a
   * "mention an Agent" action (those picked for them; none for a Guest; to an Agent, the board's own).
   * @param {Asker} by @param {string} boardId
   */
  rules:(by,boardId)=>inCompany(by,async db=>{
   const board=await rulesRead(db,by,boardId);
   const rules=(await db.query(`select ${ruleColumns} from plan_board.rules r where r.board_id=$1 order by r.made_at,r.id`,[board.id])).map(ruleOf);
   const agents=by.role===agentRole?await db.query(`select a.agent_id as id,a.name,a.colour from plan_board.members m join plan_board.agents a on a.agent_id=m.person_id
     where m.board_id=$1 order by ${nameOrder('a.name')},a.agent_id`,[board.id])
    :by.role===guest||!by.person?[]:await db.query(`select a.agent_id as id,a.name,a.colour from plan_board.agent_picks k join plan_board.agents a on a.agent_id=k.agent_id
    where k.person_id=$1 order by ${nameOrder('a.name')},a.agent_id`,[by.person]);
   return {rules,agents};
  },{snapshot:true}),

  /**
   * A board's automation log (spec #1365 story 81), newest first: each time a rule ran, on which card, how it went (its
   * severity: an error when it failed, a warning when it stopped, did nothing of a title it was to remove, or met an answer
   * that no longer stands (#5657), else info),
   * what it did, whom it ran as (`maker`, null on a line from before #5563), and who pressed it when it is a button (#1393); one rule's alone when `rule` names it, only its warnings
   * and errors when `problems` asks, and 50 at a time, older than `before`.
   * No quota counts them. @param {Asker} by @param {string} boardId
   * @param {{rule?:string|null,before?:number,problems?:boolean}} [page]
   */
  ruleLog:(by,boardId,{rule=null,before,problems=false}={})=>inCompany(by,async db=>{
   const board=await rulesRead(db,by,boardId);
   const runs=await db.query(`select x.id,x.rule_id as rule,(select r.name from plan_board.rules r where r.id=x.rule_id) as "ruleName",x.card_id as card,
     coalesce((select c.name from plan_board.cards c where c.id=x.card_id and c.board_id=x.board_id),x.card_name) as "cardName",x.at,x.outcome,x.why,x.about,x.did,
     case when x.outcome='failed' and not coalesce(x.why,'')=any($5::text[]) then 'error' when x.outcome<>'done' or x.did ? 'removeNothing' then 'warning' else 'info' end as severity,
     case when x.pressed_by is null then null else coalesce((select p.name from plan_board.people p where p.person_id=x.pressed_by and p.company_id=x.company_id),'…') end as "pressedBy",
     case when x.maker is null then null else coalesce(${makerNamed('x.maker','x.company_id')},'…') end as maker
    from plan_board.rule_runs x where x.board_id=$1 and ($2::uuid is null or x.rule_id=$2) and ($3::bigint is null or x.id<$3)
     and (not $4 or x.outcome<>'done' or x.did ? 'removeNothing') order by x.id desc limit 50`,
   [board.id,rule?idOf(rule):null,before??null,problems,staleAnswers]);
   return runs.map(({about,...run})=>({...run,...about?{about}:{},at:new Date(run.at).toISOString()}));
  },{snapshot:true}),

  /**
   * A rule made by one of the board's Admins (#1392), who becomes its maker: its name, its trigger and its actions,
   * checked against the board. An activity entry of the board. @param {Asker} by @param {string} boardId
   * It is made on unless `enabled` is false (a copy of a rule that is off, made off in the same write, #2595).
   * @param {{name?:unknown,trigger?:unknown,actions?:unknown,enabled?:unknown}} body
   */
  makeRule:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await rulesBoard(db,by,boardId);
   return ruleRead(db,await ruleMade(db,by,board.id,body));
  }),

  /**
   * The rules of a ready-made set (#5841, ../public/rule-sets.mjs) made by one of the board's Admins together or not at
   * all, and the board's one reviewer named with them (`reviewer`) when it has none: a board that has another by now is
   * refused (409 contentReviewerNamed), so a set never takes a reviewer's place.
   * @param {Asker} by @param {string} boardId @param {{rules?:unknown,reviewer?:unknown}} body
   */
  makeRules:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await boardFor(db,by,boardId,'admin');
   if(!Array.isArray(body.rules)||!body.rules.length||body.rules.length>mostTogether||body.rules.some(rule=>!rule||typeof rule!=='object')) throw new Refused(400,'actionsInvalid');
   if(body.reviewer!==undefined&&body.reviewer!==null) {
    const named=await reviewerOf(db,board.id);
    if(named&&named.id!==String(body.reviewer).toLowerCase()) throw new Refused(409,'contentReviewerNamed');
    if(!named) await reviewerNamed(db,by,board.id,body.reviewer);
   }
   const made=[];
   for(const rule of body.rules) made.push(await ruleRead(db,await ruleMade(db,by,board.id,rule)));
   return {rules:made};
  }),

  /**
   * A rule changed by one of the board's Admins: its name, its trigger and actions (both together), or turned on or off.
   * Whoever changes what it does, or turns it on, becomes its maker, and it runs as them; a stopped rule turned on runs
   * again. A changed card rule acts on what happens from then on. Each change is an activity entry; one that changes
   * nothing writes none. @param {Asker} by @param {string} ruleId @param {{name?:unknown,trigger?:unknown,actions?:unknown,enabled?:unknown}} body
   */
  changeRule:(by,ruleId,body)=>inCompany(by,async db=>{
   const rule=await lockedRule(db,by,ruleId);
   if((body.trigger===undefined)!==(body.actions===undefined)) throw new Refused(400,'actionsInvalid');
   if(body.enabled!==undefined&&typeof body.enabled!=='boolean') throw new Refused(400,'enabledInvalid');
   const name=body.name===undefined?rule.name:ruleName(body.name);
   const enabled=body.enabled===undefined?rule.enabled&&!rule.stopped:body.enabled;
   const turnedOn=enabled&&(!rule.enabled||Boolean(rule.stopped));
   // Turned on, it runs as whoever turned it on: what it does is checked again as theirs (an Agent picked for them alone).
   // A rule's "by its maker" (`me`, from before #3421) stays the maker's who set it.
   const what=body.trigger!==undefined?await checked(db,by,rule.board,body.trigger,body.actions,rule.maker,rule.trigger)
    :turnedOn?await checked(db,by,rule.board,rule.trigger,rule.actions,rule.maker,rule.trigger):{trigger:rule.trigger,actions:rule.actions};
   const redone=body.trigger!==undefined&&same(what)!==same({trigger:rule.trigger,actions:rule.actions});
   if(name===rule.name&&!redone&&enabled===(rule.enabled&&!rule.stopped)) return ruleRead(db,rule.id);
   // A rule turned on again acts on what happens from then on, not on what happened while it was off.
   await db.query(`update plan_board.rules set name=$2,trigger=$3::jsonb,actions=$4::jsonb,list_id=$5,enabled=$6,stopped=case when $6 then null else stopped end,
    maker=case when $7 then $8::uuid else maker end,by_agent=case when $7 then $11 else by_agent end,seen=case when $7 then $9 else seen end,next_at=$10,changed_at=now() where id=$1`,
   [rule.id,name,JSON.stringify(what.trigger),JSON.stringify(what.actions),listOfTrigger(what.trigger),enabled,redone||turnedOn,by.person,
    await newestEntry(db,rule.board),!enabled?null:redone||turnedOn?nextOf(what.trigger):rule.next_at,by.role===agentRole]);
   await recordActivity(db,by,{board:rule.board,list:listOfTrigger(what.trigger),kind:'rule.changed',
    before:{rule:rule.id,name:rule.name,enabled:rule.enabled&&!rule.stopped},after:{rule:rule.id,name,enabled,...redone?{redone:true}:{}}});
   return ruleRead(db,rule.id);
  }),

  /** A rule deleted by one of the board's Admins, with its log. An activity entry of the board. @param {Asker} by @param {string} ruleId */
  deleteRule:(by,ruleId)=>inCompany(by,async db=>{
   const rule=await lockedRule(db,by,ruleId);
   await db.query('delete from plan_board.rules where id=$1',[rule.id]);
   await recordActivity(db,by,{board:rule.board,list:rule.list,kind:'rule.deleted',before:{rule:rule.id,name:rule.name}});
   return {deleted:rule.id};
  }),
});
