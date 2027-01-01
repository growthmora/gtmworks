import { createHash } from 'node:crypto';
import { agentMentionsIn, longestComment, mentionsIn, reactions } from '../comments.mjs';
import { agentRole, guest } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { agentOn, idOf, lockedCard, notFound, readBoard } from './access.mjs';
import { entryColumns, entryNames, recordActivity, voterShown } from './activity.mjs';
import { claimKey, keptFor } from './request-keys.mjs';
import { aboutCard, iso, requestOf } from './rows.mjs';
import { linksChecked } from './mention-links.mjs';

// A Plan card's comments, its history and watching it (#1376, #1701).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/**
 * A person as a comment names them: their id, their name as gtmworks has it now (null once they left the Company), and
 * whether they have a photo, which the page draws for their initial (#3420). @param {string} person
 */
// A member Agent (#3421) is named by its own name, as a person is.
const personNamed=person=>`json_build_object('id',${person},'name',coalesce((select p.name from plan_board.people p where p.person_id=${person} and p.company_id=c.company_id),
 (select g.name from plan_board.agents g where g.agent_id=${person} and g.company_id=c.company_id)),
 'photo',coalesce((select p.photo is not null from plan_board.people p where p.person_id=${person} and p.company_id=c.company_id),false))`;
/** An Agent as a comment names it (#1384): its id, and its name and face's colour as gtmworks has them now (null once removed). @param {string} agent */
const agentNamed=agent=>`(select json_build_object('id',${agent},'name',a.name,'colour',a.colour) from (select null) x
 left join plan_board.agents a on a.agent_id=${agent} and a.company_id=c.company_id)`;
/**
 * A Plan card's comment as its history reads it (#1376): its author, its Markdown, the people it mentions, when it was
 * written and last edited, and each emoji people reacted with, with who, in the order they were first put on. A comment an
 * Agent wrote (#1384) names the Agent beside the person it acted for, the mention its Run answered, and the files it handed.
 */
// A comment brought in with its board (#1398) from someone matched to a name only, or a Guest yet to arrive, names them by
// that name, with no person.
const commentColumns=`c.id,c.card_id as card,c.body,c.made_at as "madeAt",c.edited_at as "editedAt",
 case when c.person_id is null then json_build_object('id',null,'name',c.author_name) else ${personNamed('c.person_id')} end as person,
 case when c.copied_from is null and c.copied_from_agent is null and c.copied_from_name is null then null
  else json_build_object('id',coalesce(c.copied_from,c.copied_from_agent),'name',coalesce(
   (select a.name from plan_board.agents a where a.agent_id=c.copied_from_agent and a.company_id=c.company_id),
   (select p.name from plan_board.people p where p.person_id=c.copied_from and p.company_id=c.company_id),
   c.copied_from_name)) end as "copiedFrom",
 case when c.agent_id is null then null else ${agentNamed('c.agent_id')} end as agent,c.mention_id as mention,
 coalesce((select json_agg(${agentNamed('u.agent')} order by u.n) from unnest(c.agents) with ordinality u(agent,n)),'[]') as agents,
 coalesce((select json_agg(json_build_object('id',f.id,'name',f.name,'file',f.file,'type',f.type,'size',f.size) order by f.created_at,f.id)
  from plan_board.comment_files f where f.comment_id=c.id),'[]') as files,
 coalesce((select json_agg(${personNamed('u.person')} order by u.n) from unnest(c.mentions) with ordinality u(person,n)),'[]') as mentions,
 coalesce((select json_agg(json_build_object('emoji',r.emoji,'people',r.people) order by r.first,r.emoji) from (select x.emoji,min(x.reacted_at) as first,
  json_agg(${personNamed('x.person_id')} order by x.reacted_at,x.person_id) as people from plan_board.comment_reactions x where x.comment_id=c.id group by x.emoji) r),'[]') as reactions`;
/** A comment row with its dates as the API sends them. @param {any} comment */
const commentOf=comment=>({...comment,madeAt:iso(comment.madeAt),editedAt:iso(comment.editedAt)});
/** The kinds of activity a card's history leaves out: its comments are there themselves, and who watches it is each person's own. */
const notInHistory=Object.freeze(['comment.added','comment.edited','comment.deleted','comment.reacted','comment.unreacted','card.watched','card.unwatched']);
/** A card's comments as its history reads them, newest first (#1376). @param {Connection} db @param {string} card */
export const commentsOn=async(db,card)=>(await db.query(`select ${commentColumns} from plan_board.comments c where c.card_id=$1
 order by c.made_at desc,coalesce(c.copied_order,0) desc,c.id desc`,[card])).map(commentOf);
/** The most of a card's other activity its history gives at once. */
const entriesPage=200;
/** The most comments a card's history gives at once (#1718), as many as a page of a board's activity. */
export const commentsPage=50;
/**
 * A page of a card's comments, newest first (#1718): at most `commentsPage` of them, the ones older than `before` when
 * given, with the cursor of the older comments that follow (null when there are none). The cursor names the page's last
 * comment, at the microsecond it was written, where it stood among the comments its card was copied with (0 when it is no
 * copy, #1788) and its id, as the order is that of all three.
 * @param {Connection} db @param {string} card @param {{before?:{at:string,order:number,id:string}}} [page]
 */
const commentsPageOn=async(db,card,{before}={})=>{
 const rows=await db.query(`select ${commentColumns},to_char(c.made_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "atCursor",coalesce(c.copied_order,0) as "orderCursor"
  from plan_board.comments c where c.card_id=$1 and ($2::timestamptz is null or (c.made_at,coalesce(c.copied_order,0),c.id)<($2::timestamptz,$3::integer,$4::uuid))
  order by c.made_at desc,coalesce(c.copied_order,0) desc,c.id desc limit $5`,[card,before?.at??null,before?.order??0,before?.id??null,commentsPage+1]);
 const last=rows[commentsPage-1];
 const comments=rows.slice(0,commentsPage).map(row=>{ const comment={...row}; delete comment.atCursor; delete comment.orderCursor; return commentOf(comment); });
 return {comments,cursor:rows.length>commentsPage?`${last.atCursor}|${last.orderCursor}|${last.id}`:null};
};
/** A comment as the card's history reads it (#1376). @param {Connection} db @param {string} id */
export const commentRead=async(db,id)=>commentOf((await db.query(`select ${commentColumns} from plan_board.comments c where c.id=$1`,[id]))[0]);
/**
 * The Agents mentioned on a card and the Runs that answer them (#1384), the newest first: each with the Agent, who
 * mentioned it in which comment and when, and where its Run stands: `waiting` for gtmworks to start it, `working`,
 * `completed`, `failed`, or `refused` (the Member or the Agent no longer allowed); and whether the Agent commented in it.
 * @param {Connection} db @param {string} card
 */
const runsOn=async(db,card)=>(await db.query(`select n.id,n.comment_id as comment,n.asked_at as "askedAt",n.ended_at as "endedAt",
 case when n.outcome is not null then n.outcome when n.started_at is not null then 'working' else 'waiting' end as state,
 exists(select 1 from plan_board.comments x where x.mention_id=n.id) as answered,
 ${agentNamed('n.agent_id')} as agent,${personNamed('coalesce(n.person_id,n.asked_by_agent)')} as person
 from public.plan_board_mentions n join plan_board.cards c on c.id=n.card_id where n.card_id=$1 order by n.asked_at desc,n.id desc`,[card]))
 .map(run=>({...run,askedAt:iso(run.askedAt),endedAt:iso(run.endedAt)}));
/**
 * A comment of a Plan card of the Company, with its card locked as `lockedCard` locks it for a comment (the person may
 * comment on it), and refused when it is not the person's own unless `anyone`.
 * @param {Connection} db @param {Asker} by @param {string} id @param {{anyone?:boolean}} [options]
 */
const lockedComment=async(db,by,id,{anyone=false,administrator=false}={})=>{
 const [found]=await db.query('select card_id as card from plan_board.comments where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 const card=await lockedCard(db,by,found.card,{may:'comment'});
 const [comment]=await db.query('select id,person_id as person,agent_id as agent,body,mentions,agents from plan_board.comments where id=$1',[idOf(id)]);
 if(!comment) throw notFound();
 // An Agent's comment (#1384) is its own: the person it acted for neither edits nor deletes it.
 // A Company Administrator may delete any comment (#3703, design-reference-layout round 8): never edit another's words.
 if(!anyone&&!(administrator&&by.role==='owner')&&(comment.person!==by.person||comment.agent)) throw new Refused(403,'notYourComment');
 return {comment,card};
};
/**
 * A comment's text as it is kept, the people it mentions and the Agents it mentions: trimmed, 1 to 16384 characters, each
 * person it mentions on the card's board (or, for an edit, mentioned by it already), and each Agent one picked for the
 * writer (#1384, plan_board.agent_picks) or, for an edit, mentioned by it already. A Guest is offered no Agent: an Agent
 * a Guest's text names is kept as its words and mentions no one, so it starts nothing; so does an Agent's own comment
 * (`by` null), which mentions no Agent, but for the one a rule an Agent made asks (`by.asks`, #5563), a member of the board. @param {Connection} db @param {Asker|null} by @param {string} board
 * @param {unknown} value @param {{people?:string[],agents?:string[],body?:string}} [kept] whom the comment mentioned before, and its text
 * A Plan card or a board it mentions (#2455) is one the writer reads, kept without its title (store/mention-links.mjs):
 * `writer`, the person whose comment it is, who is `by` unless the text is an Agent's a person adds as theirs (a summary).
 * @param {Asker|null} [writer]
 */
export const commentBody=async(db,by,board,value,kept={},writer=by)=>{
 if(typeof value!=='string'||!value.trim()) throw new Refused(400,'commentMissing');
 const written=value.replace(/\r\n?/g,'\n').trim();
 // Too long is refused before its Markdown is read for mentions, which reads text no longer than a comment kept (#2455).
 if([...written].length>longestComment) throw new Refused(400,'commentTooLong');
 const body=await linksChecked(db,writer,written,kept.body);
 if([...body].length>longestComment) throw new Refused(400,'commentTooLong');
 const mentions=mentionsIn(body);
 const onBoard=new Set((await db.query('select person_id from plan_board.members where board_id=$1 and person_id=any($2::uuid[])',[board,mentions])).map(row=>row.person_id));
 if(mentions.some(person=>!onBoard.has(person)&&!(kept.people??[]).includes(person))) throw new Refused(400,'mentionInvalid');
 // An Agent's comment mentions no Agent (#3421, ADR 0068 item 5): its text keeps the name, and starts no Run.
 if(by?.asks) {
  if(!(await db.query(`select 1 where ${agentOn('$1::uuid','$2::uuid','$3::uuid')}`,[board,by.asks,by.company])).length) throw new Refused(400,'agentNotOnBoard');
  return {body,mentions,agents:[by.asks]};
 }
 const agents=by&&by.role!==guest&&by.role!==agentRole?agentMentionsIn(body):[];
 const picked=new Set(agents.length?(await db.query('select agent_id from plan_board.agent_picks where person_id=$1 and agent_id=any($2::uuid[])',[by?.person,agents])).map(row=>row.agent_id):[]);
 if(agents.some(agent=>!picked.has(agent)&&!(kept.agents??[]).includes(agent))) throw new Refused(400,'mentionInvalid');
 return {body,mentions,agents};
};
/**
 * Each Agent a comment newly mentions, asked to answer it (#1384): one row of public.plan_board_mentions per Agent and
 * comment, written in the comment's transaction, which gtmworks's worker starts the Agent's Run for. An Agent the comment
 * already mentioned is not asked again. Asked by a rule an Agent made (#5563), it names that Agent and no person; by any rule no person pressed a button for, it says so, and waits while the Agents are paused (#5938). @param {Connection} db @param {Asker} by @param {{id:string,board:string}} card
 * @param {string} comment @param {string[]} agents
 */
const askAgents=async(db,by,card,comment,agents)=>{
 if(agents.length) await db.query(`insert into public.plan_board_mentions(company_id,board_id,card_id,comment_id,agent_id,person_id,asked_by_agent,by_rule)
  select $1,$2,$3,$4,unnest($5::uuid[]),$6,$7,$8 on conflict (comment_id,agent_id) do nothing`,
  [by.company,card.board,card.id,comment,agents,by.role===agentRole?null:by.person,by.role===agentRole?by.person:null,by.unasked===true]);
};
/**
 * The open mentions of a comment, Plan card or board being deleted, withdrawn in the deleting transaction (#1384): no
 * mention row names a comment that is gone, so gtmworks's worker refuses each, starts no Run for it, and takes back the
 * grant of one already started (the Run itself goes on, ADR 0020). @param {Connection} db @param {'comment_id'|'card_id'|'board_id'} of @param {string} id
 */
export const withdrawMentions=async(db,of,id)=>{
 await db.query(`update public.plan_board_mentions set withdrawn_at=now() where ${of}=$1 and ended_at is null and withdrawn_at is null`,[id]);
};

/**
 * The open mentions of an Agent taken off a board that a rule another Agent made asked there (#5563), withdrawn as above:
 * they are asked of the board's own Agents alone. @param {Connection} db @param {string} board @param {string} agent
 */
export const withdrawAgentAsked=(db,board,agent)=>db.query(`update public.plan_board_mentions set withdrawn_at=now()
 where board_id=$1 and agent_id=$2 and asked_by_agent is not null and ended_at is null and withdrawn_at is null`,[board,agent]);
/** The mentions an Agent's rules asked on a board it no longer manages (#5563), withdrawn while no Run has started on them. @param {Connection} db @param {string} board @param {string} agent */
export const withdrawAskedBy=(db,board,agent)=>db.query(`update public.plan_board_mentions set withdrawn_at=now()
 where board_id=$1 and asked_by_agent=$2 and started_at is null and ended_at is null and withdrawn_at is null`,[board,agent]);

/**
 * A comment written on a Plan card by one who may comment on it (#1376): Markdown, mentioning people of the board. In the
 * transaction it is given (a comment emailed into a card, #1396, is written in one that found its sender; a rule's comment
 * and its mention of an Agent, #1392, are written as its maker's, in the rule's run).
 * @param {Connection} db @param {Asker} by @param {string} cardId @param {{body?:unknown}} body
 */
export async function commentOne(db,by,cardId,body) {
 return writeComment(db,by,await lockedCard(db,by,cardId,{may:'comment'}),body);
}
/** A comment written on a Plan card already locked for the person to comment on (`lockedCard`). @param {Connection} db @param {Asker} by @param {{id:string,board:string,list:string}} card @param {{body?:unknown}} body */
async function writeComment(db,by,card,body) {
 const said=await commentBody(db,by,card.board,body.body);
 // A member Agent's comment (#3421) is the Agent's own: its author, and the Agent that wrote it, are both the Agent.
 const [made]=await db.query(`insert into plan_board.comments(company_id,board_id,card_id,person_id,body,mentions,agents,agent_id) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
  [by.company,card.board,card.id,by.person,said.body,said.mentions,said.agents,by.role===agentRole?by.agent:null]);
 // A rule's comment in a Run its "mention an Agent" started keeps the Agent's name and asks it nothing (ADR 0068 item 5).
 if(!by.asksNoAgent) await askAgents(db,by,card,made.id,said.agents);
 await recordActivity(db,by,{...aboutCard(card),kind:'comment.added',after:{comment:made.id}});
 return commentRead(db,made.id);
}

/**
 * A comment a person's page writes, once for its request key (#3522): the key the page made for the one comment the
 * person means to write, sent with every attempt at it. Who may comment on the card is asked first on every attempt, so a
 * person who lost the board since is refused before anything of an earlier attempt is read. The key is then held in this
 * transaction (plan_board.comment_requests, under the person's Company and the person): a second attempt waits for the
 * first to commit and is answered with the comment it wrote, written and recorded nothing again (`entries` 0: no change of
 * it comes on the socket); a first attempt that failed before its commit held nothing, so the next one writes the comment.
 * The key names the card and the words it was made for: sent with another card or other words it is refused, never
 * answered with what it wrote. A comment deleted since is gone for its key as for anyone. A body with no key (a page
 * older than #3522) writes a comment each time, as before. @param {Connection} db @param {Asker} by @param {string} cardId
 * @param {{body?:unknown,request?:unknown}} body
 */
export async function commentOnce(db,by,cardId,body) {
 const request=requestOf(body.request);
 if(request===null) throw new Refused(400,'requestInvalid');
 if(!request) return commentOne(db,by,cardId,body);
 const card=await lockedCard(db,by,cardId,{may:'comment'});
 const digest=createHash('sha256').update(typeof body.body==='string'?body.body:JSON.stringify(body.body??null)).digest('hex');
 const key={table:'comment_requests',company:by.company,owner:by.person,key:request};
 const {fresh,row}=await claimKey(db,{...key,scope:{card_id:card.id,body_digest:digest}});
 if(!fresh) {
  if(row.card_id!==card.id||row.body_digest!==digest) throw new Refused(409,'requestReused');
  const [kept]=row.comment_id?await db.query(`select ${commentColumns} from plan_board.comments c where c.id=$1 and c.card_id=$2`,[row.comment_id,card.id]):[];
  if(!kept) throw new Refused(404,'commentGone');
  return {...commentOf(kept),entries:0};
 }
 const made=await writeComment(db,by,card,body);
 await keptFor(db,key,{card_id:card.id,body_digest:digest,comment_id:made.id});
 return made;
}

/**
 * A card's comments copied onto its copy, as a rule's "copy with comments" makes it (#1392): each by whom and when it was
 * written (one brought in by an import still under its author's name), an Agent's still its own, with whom it mentions (so it is edited as the first is); they notify nobody again, and the files an Agent handed stay with the first.
 * @param {Connection} db @param {string} from @param {string} to
 */
export async function copyComments(db,from,to) {
 await db.query(`insert into plan_board.comments(company_id,board_id,card_id,person_id,author_name,author_link,body,mentions,agents,made_at,edited_at,agent_id,mention_id,
  copied_from,copied_from_agent,copied_from_name,copied_order)
  select c.company_id,n.board_id,n.id,c.person_id,c.author_name,c.author_link,c.body,c.mentions,c.agents,c.made_at,c.edited_at,c.agent_id,c.mention_id,
   c.copied_from,c.copied_from_agent,c.copied_from_name,c.copied_order
  from plan_board.comments c, plan_board.cards n where c.card_id=$1 and n.id=$2 order by c.made_at,c.id`,[from,to]);
}

/**
 * A card's comments copied onto its copy, as the person who makes the copy writes them (#1788): each keeps its text and
 * the people it mentioned, in the order the comments came, written at the copy's time by the person copying, and names the
 * author of the comment it copies (a person, an Agent, or an imported name) without anyone being shown writing on a card
 * they never saw. The Agents it named are not carried as mentions to ask: an edit that keeps one asks only once the person
 * editing picks it. No Agent is asked by the copy, and the files an Agent handed stay with the first.
 * @param {Connection} db @param {Asker} by @param {string} from @param {string} to
 */
export async function copyCommentsByCopier(db,by,from,to) {
 await db.query(`insert into plan_board.comments(company_id,board_id,card_id,person_id,body,mentions,agents,copied_from,copied_from_agent,copied_from_name,copied_order)
  select c.company_id,n.board_id,n.id,$3,c.body,c.mentions,'{}'::uuid[],
   case when c.copied_from_name is not null then null else coalesce(c.copied_from,c.person_id) end,
   case when c.copied_from_name is not null then null else coalesce(c.copied_from_agent,c.agent_id) end,
   coalesce(c.copied_from_name,
    case when c.copied_from is null and c.copied_from_agent is null and c.person_id is null then c.author_name end),
   (row_number() over (order by c.made_at,c.copied_order nulls first,c.id))::int
  from plan_board.comments c, plan_board.cards n where c.card_id=$1 and n.id=$2`,[from,to,by.person]);
}

/** The person watching a Plan card or not, in the transaction given (undo and repeat, #1391). @param {Connection} db @param {Asker} by @param {string} cardId @param {{watching?:unknown}} body */
export async function watchOne(db,by,cardId,body) {
 const card=await lockedCard(db,by,cardId,{may:'read'});
 if(typeof body.watching!=='boolean') throw new Refused(400,'watchingInvalid');
 const changed=body.watching
  ?await db.query('insert into plan_board.card_watchers(company_id,board_id,card_id,person_id) values ($1,$2,$3,$4) on conflict do nothing returning card_id',[by.company,card.board,card.id,by.person])
  :await db.query('delete from plan_board.card_watchers where card_id=$1 and person_id=$2 returning card_id',[card.id,by.person]);
 if(changed.length) await recordActivity(db,by,{...aboutCard(card),kind:body.watching?'card.watched':'card.unwatched',before:{watching:!body.watching},after:{watching:body.watching}});
 return {id:card.id,watching:body.watching};
}

/** @param {StoreFrame} frame */
export const commentsStore=({inCompany})=>({

  // ---------- a Plan card's comments, its history, and watching (#1376) ----------

  /**
   * How many comments each Plan card of a board has, for whoever reads the board (its CSV export, #1382).
   * @param {Asker} by @param {string} boardId @returns {Promise<Map<string,number>>}
   */
  commentCounts:(by,boardId)=>inCompany(by,async db=>{
   const access=await readBoard(db,by,boardId);
   const rows=await db.query('select card_id as card,count(*)::int as n from plan_board.comments where board_id=$1 group by card_id',[access.id]);
   return new Map(rows.map(row=>[row.card,row.n]));
  },{snapshot:true}),
  /**
   * A Plan card's history (spec #1365 story 51), for whoever reads its board: its comments, newest first, at most
   * `commentsPage` of them with the cursor of the older ones (#1718), each with its author, its mentions and its
   * reactions; and its other activity on this board (what it did on a board it was moved from stays that board's, which
   * its reader may not read), newest first, at most `entriesPage` of them with the id the older ones are read before, which
   * the page interleaves with the comments when Show details is on. A page of older comments (`before`) or of older activity
   * (`entries`) is those alone: the Runs come with the first. Who watches the
   * card is no one's history but their own.
   * @param {Asker} by @param {string} cardId @param {{before?:{at:string,order:number,id:string},entries?:number}} [page]
   */
  history:(by,cardId,{before,entries}={})=>inCompany(by,async db=>{
   const [card]=await db.query('select id,board_id as board from plan_board.cards where id=$1 and company_id=$2',[idOf(cardId),by.company]);
   if(!card) throw notFound();
   const board=await readBoard(db,by,card.board);
   const older=Boolean(before||entries);
   const {comments,cursor}=older&&!before?{comments:[],cursor:null}:await commentsPageOn(db,card.id,{before});
   // A page of older comments is read while the person scrolls to one: the Runs and the newest activity are the first page's.
   if(older&&!entries) return {card:card.id,comments,cursor,runs:[],activity:[],entriesBefore:null};
   const runs=older||by.role===guest?[]:await runsOn(db,card.id);
   // Each with the name of the person it is about, who may be on the board no more, or never was (#4452).
   const activity=await db.query(`select ${entryColumns},${entryNames} from plan_board.activity a where a.card_id=$1 and a.board_id=$2 and a.kind<>all($3::text[])
    and ($4::bigint is null or a.id<$4) order by a.id desc limit $5`,[card.id,card.board,notInHistory,entries??null,entriesPage+1]);
   const entriesBefore=activity.length>entriesPage?activity[entriesPage-1].id:null;
   // A vote names its voter as Hide votes lets the reader see it (#3074).
   return {card:card.id,comments,cursor,runs,entriesBefore,activity:activity.slice(0,entriesPage).map(entry=>voterShown({...entry,at:new Date(entry.at).toISOString()},board.settings,by.person))};
  },{snapshot:true}),
  /**
   * A comment written on a Plan card by one who may comment on it (#1376): Markdown, mentioning people of the board;
   * once for the request key its page sent (#3522, `commentOnce`).
   * @param {Asker} by @param {string} cardId @param {{body?:unknown,request?:unknown}} body
   */
  addComment:(by,cardId,body)=>inCompany(by,db=>commentOnce(db,by,cardId,body)),
  /**
   * A comment's text changed by its author, marked edited; the people it already mentioned may stay mentioned though no
   * longer on the board. The same text writes nothing. @param {Asker} by @param {string} commentId @param {{body?:unknown}} body
   */
  editComment:(by,commentId,body)=>inCompany(by,async db=>{
   const {comment,card}=await lockedComment(db,by,commentId);
   const said=await commentBody(db,by,card.board,body.body,{people:comment.mentions,agents:comment.agents,body:comment.body});
   if(said.body!==comment.body) {
    await db.query('update plan_board.comments set body=$2,mentions=$3,agents=$4,edited_at=now() where id=$1',[comment.id,said.body,said.mentions,said.agents]);
    // An Agent the edit mentions for the first time is asked as a new comment would ask it; one already asked is not.
    await askAgents(db,by,card,comment.id,said.agents);
    await recordActivity(db,by,{...aboutCard(card),kind:'comment.edited',before:{mentions:comment.mentions},after:{comment:comment.id}});
   }
   return commentRead(db,comment.id);
  }),
  /** A comment deleted by its author, or by a Company Administrator (#3703), with its reactions: nothing of its text is kept. @param {Asker} by @param {string} commentId */
  deleteComment:(by,commentId)=>inCompany(by,async db=>{
   const {comment,card}=await lockedComment(db,by,commentId,{administrator:true});
   await withdrawMentions(db,'comment_id',comment.id);
   await db.query('delete from plan_board.comments where id=$1',[comment.id]);
   await recordActivity(db,by,{...aboutCard(card),kind:'comment.deleted',before:{comment:comment.id}});
   return {id:comment.id};
  }),
  /**
   * An emoji of the set put on a comment, or taken off it, by one who may comment on its card; each person puts each
   * emoji once. Putting on what is on, or taking off what is not, writes nothing.
   * @param {Asker} by @param {string} commentId @param {{emoji?:unknown,on?:unknown}} body
   */
  react:(by,commentId,body)=>inCompany(by,async db=>{
   const {comment,card}=await lockedComment(db,by,commentId,{anyone:true});
   if(typeof body.emoji!=='string'||!reactions.includes(body.emoji)) throw new Refused(400,'emojiInvalid');
   if(typeof body.on!=='boolean') throw new Refused(400,'onInvalid');
   const changed=body.on
    ?await db.query(`insert into plan_board.comment_reactions(company_id,board_id,comment_id,person_id,emoji) values ($1,$2,$3,$4,$5)
      on conflict do nothing returning emoji`,[by.company,card.board,comment.id,by.person,body.emoji])
    :await db.query('delete from plan_board.comment_reactions where comment_id=$1 and person_id=$2 and emoji=$3 returning emoji',[comment.id,by.person,body.emoji]);
   if(changed.length) await recordActivity(db,by,{...aboutCard(card),kind:body.on?'comment.reacted':'comment.unreacted',after:{comment:comment.id,emoji:body.emoji}});
   return commentRead(db,comment.id);
  }),
  /**
   * The person watches a Plan card, or stops (#1376): anyone signed in who reads its board, for themselves alone. The
   * same as it is writes nothing. @param {Asker} by @param {string} cardId @param {{watching?:unknown}} body
   */
  watchCard:(by,cardId,body)=>inCompany(by,db=>watchOne(db,by,cardId,body)),
});
