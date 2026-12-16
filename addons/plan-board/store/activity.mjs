import { adminsAlone } from '../contract.mjs';
import { readBoard } from './access.mjs';
import { notifyOf } from './notifications.mjs';

// A board's activity (#1368, #1381, #1701): every change written to it in the transaction that made it, and read back,
// newest first, in pages, for the Activity panel.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Change} Change */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** An activity entry's columns, as the board's activity and its socket read them. */
/**
 * An entry's list, card and the person it is about, named as they are now; a list or card only while it is on the
 * entry's board, so one moved to a board the reader may not read is named by what the entry recorded. A mirror's entry
 * names no card it shows (#1688), whatever an earlier install wrote there.
 */
export const entryNames=`(select l.name from plan_board.lists l where l.id=a.list_id and l.board_id=a.board_id) as "listName",
    (select c.name from plan_board.cards c where c.id=a.card_id and c.board_id=a.board_id) as "cardName",
    coalesce((select p.name from plan_board.people p where p.company_id=a.company_id and p.person_id::text=coalesce(a.after->>'person',a.before->>'person')),
     (select g.name from plan_board.agents g where g.company_id=a.company_id and g.agent_id::text=coalesce(a.after->>'person',a.before->>'person'))) as "subjectName"`;
export const entryColumns=`a.id,a.kind,a.at,a.list_id as list,a.card_id as card,a.before,
 case when a.kind='card.created' and jsonb_typeof(a.after->'mirrorOf')='string' then jsonb_set(a.after,'{mirrorOf}','true'::jsonb) else a.after end as after,a.undo,a.reverses,
 json_build_object('id',a.person_id,'name',coalesce((select p.name from plan_board.people p where p.person_id=a.person_id and p.company_id=a.company_id),
  (select g.name from plan_board.agents g where g.agent_id=a.person_id and g.company_id=a.company_id)),
  'photo',coalesce((select p.photo is not null from plan_board.people p where p.person_id=a.person_id and p.company_id=a.company_id),false)) as person,
 case when a.agent_id is null then null else json_build_object('id',a.agent_id,'name',(select g.name from plan_board.agents g where g.agent_id=a.agent_id and g.company_id=a.company_id),
  'colour',(select g.colour from plan_board.agents g where g.agent_id=a.agent_id and g.company_id=a.company_id)) end as agent,
 case when a.rule_id is null then null else json_build_object('id',a.rule_id,'name',(select r.name from plan_board.rules r where r.id=a.rule_id)) end as rule`;
/** The kinds of a vote's entry (#1379), which name who voted. */
const voteKinds=new Set(['card.voted','card.unvoted']);
/**
 * An activity entry as its reader may see it (#3074): on a board whose Voting hides the votes (#2449, `votesHidden`), a
 * vote's entry names its voter to that voter alone; to everyone else it says a vote was cast or taken back, with no
 * person, Agent or rule, as a card's read names no voter to them (#2825, store/rows.mjs `votersRead`). The board's
 * Activity panel, a card's history, its share read and the board's socket (live.mjs) each read an entry through this.
 * @template {{kind:string,person?:{id:string|null}|null,before?:any,after?:any}} E
 * @param {E} entry @param {{votesHidden?:boolean}|undefined} settings the board's @param {string|null|undefined} reader
 * @returns {E}
 */
export function voterShown(entry,settings,reader) {
 if(!settings?.votesHidden||!voteKinds.has(entry.kind)) return entry;
 const voter=(entry.after??entry.before)?.person??entry.person?.id;
 if(reader&&voter===reader) return entry;
 return {...entry,person:null,agent:null,rule:null,before:entry.before&&{},after:entry.after&&{},...('subjectName' in entry?{subjectName:null}:{})};
}
/**
 * The boards with a mirror of the card, told once this commits (#1379): the mirror shows the card as it is now.
 * @param {Connection} db @param {string} card
 */
export async function mirrorsOfCard(db,card) {
 for(const {board} of await db.query('select distinct board_id as board from plan_board.cards where mirror_of=$1',[card])) db.mirrors.add(board);
}
/**
 * The boards with a mirror of a card of this board, told once this commits (#1688): who reads the board changes what its
 * mirrors show, so their pages read again.
 * @param {Connection} db @param {string} board
 */
export async function mirrorsOfBoard(db,board) {
 for(const {board:there} of await db.query(`select distinct m.board_id as board from plan_board.cards c
  join plan_board.cards m on m.mirror_of=c.id where c.board_id=$1`,[board])) db.mirrors.add(there);
}
/**
 * Whether the Agent asking acts in the Run that a rule's "mention an Agent" started (ADR 0068 item 5, #3421): the mention
 * its grant names, or its member tool's Engine session (contract.mjs gateHeaders.session), is a mention of this Agent
 * whose comment a rule wrote. Such an act sets no rule's "mention an Agent" going (store/rule-runs.mjs). Read once per request.
 * @param {Connection} db @param {Asker} by @returns {Promise<boolean>}
 */
export async function inRuleRun(db,by) {
 // Read already, or carried from the grant to the Agent acting as itself (store/agent.mjs asItself).
 if(by.inRuleRun!==undefined) return by.inRuleRun;
 if(!by.agent||by.act||(!by.session&&!by.mention)) return false;
 // By the mention its grant names, or else by the Engine session its member tool runs in.
 const [found]=await db.query(`select 1 from public.plan_board_mentions n join plan_board.activity a on a.company_id=n.company_id
  and a.kind='comment.added' and a.after->>'comment'=n.comment_id::text and a.rule_id is not null
  where n.company_id=$1 and n.agent_id=$2 and (case when $4::uuid is not null then n.id=$4::uuid else n.session=$3 end) limit 1`,
  [by.company,by.agent,by.session??null,by.mention??null]);
 by.inRuleRun=Boolean(found);
 return by.inRuleRun;
}
/**
 * One change, written to the activity in the transaction that made it, and kept to be sent once that transaction has
 * committed, with the notifications it makes (notifications.mjs, #1377). A change an Agent made for a person (#1384) names
 * the Agent beside them; one a rule made as its maker (#1392), the rule. @returns {Promise<Change>}
 * @param {Connection} db @param {Asker} by
 * @param {{board:string,kind:string,list?:string|null,card?:string|null,before?:object|null,after?:object|null}} entry
 */
export async function recordActivity(db,by,{board,kind,list=null,card=null,before=null,after=null}) {
 const [entry]=await db.query(`with a as (insert into plan_board.activity(company_id,board_id,list_id,card_id,person_id,kind,before,after,agent_id,rule_id,in_rule_run)
  values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11) returning *) select ${entryColumns},a.board_id as board,a.in_rule_run as "inRuleRun" from a`,
 [by.company,board,list,card,by.person,kind,before,after,by.agent??null,by.rule??null,await inRuleRun(db,by)]);
 const change={entry:{...entry,at:new Date(entry.at).toISOString()},page:by.page??null};
 db.changes.push(change);
 // The boards with a mirror of the card (#1379) are told once this commits, so the mirror shows the card as it is now.
 if(card) await mirrorsOfCard(db,card);
 await notifyOf(db,by,change.entry);
 return change;
}

/** @param {StoreFrame} frame */
export const activityStore=({inCompany})=>({

  /**
   * A board's activity, newest first: each change with its author (their name as gtmworks has it now), its time, what it
   * was about and the values before and after; for its Activity panel (#1381), the names its list and Plan card have now
   * and the name of the person it was about. With `only` comments, its comments alone (the Comments tab).
   * @param {Asker} by @param {string} boardId @param {{before?:number,limit?:number,only?:'comments'}} [page]
   */
  activity:(by,boardId,{before,limit=50,only}={})=>inCompany(by,async db=>{
   const board=await readBoard(db,by,boardId);
   // Its invite links and requests to join are left out for anyone but its Admins, as its socket leaves them out. A vote
   // names its voter as Hide votes lets the reader see it (#3074).
   const entries=await db.query(`select ${entryColumns},${entryNames}
    from plan_board.activity a where a.board_id=$1 and ($2::bigint is null or a.id<$2) and a.kind<>all($4::text[]) and ($5::boolean is false or a.kind like 'comment.%')
    order by a.id desc limit $3`,
   [board.id,before??null,Math.min(Math.max(limit,1),200),board.role==='admin'?[]:adminsAlone,only==='comments']);
   return entries.map(entry=>voterShown(entry,board.settings,by.person));
  }),
});
