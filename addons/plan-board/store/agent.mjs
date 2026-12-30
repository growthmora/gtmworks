import { agentRole, guest, uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { agentActive, idOf, lockedCard, notFound, readBoard } from './access.mjs';
import { inRuleRun, recordActivity } from './activity.mjs';
import { fileAttached } from './attachments.mjs';
import { addOne, changeOne } from './cards.mjs';
import { commentBody, commentRead, commentsOn } from './comments.mjs';
import { takeFile } from './copies.mjs';
import { contentForAgent } from './content.mjs';
import { claimKey, keptFor } from './request-keys.mjs';
import { aboutCard, cardRead } from './rows.mjs';
import { origin, step } from './positions.mjs';
import { nameOrder } from '../public/folded.mjs';

// An Agent mentioned on a Plan card (#1384, spec #1365, ADR 0045 item 4): the Agents a person may mention, and what the
// Agent's three tools reach in its Run, acting for the Member who mentioned it. gtmworks's route for the tools
// (lib/plan-board-agent.mjs) passes the Member as the gate passes a person, with the Agent and the mention its Run answers
// (contract.mjs, gateHeaders.agent and .mention): the Agent reads the mention's card and its board, as the Member reads
// them, and writes a comment on that card, with its files, as the Member may comment. Nothing else: no route of the Agent
// moves, changes, archives or joins a card, and every other route of the Add-on is the missing page to it (app.mjs).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./copies.mjs').Stored} Stored */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {{id:string,board:string,card:string,comment:string}} Mention */

/**
 * The mention the Agent asking acts in: of the Company, of that Agent, asked by the person it acts for, its grant handed to
 * the Engine (its session named; the Engine may call a tool before the worker has written that the Run started) and its
 * Run not ended. Any other is refused, a Run that has ended among them: its grant reaches nothing any more. So is one whose
 * Agent was removed from the Company, or taken off the mention's board since the mention (#3421, ADR 0068 item 3): the
 * grant serves a board the Agent is not on, and taking the Agent off ends it at once, mid-Run included. With `lock`, a
 * write's: the mention's board is locked before the Agent's membership is read, as its removal locks it, so the write
 * sees the Agent on the board or taken off, never between (store/members.mjs). One a rule another Agent made asked (#5563)
 * acts for nobody: as itself, only while it is a member of the mention's board.
 * @param {Connection} db @param {Asker} by @param {{lock?:boolean}} [options] @returns {Promise<Mention>}
 */
async function mentionOf(db,by,{lock=false}={}) {
 if(!by.agent||!by.mention||!by.person) throw new Refused(403,'notAnAgent');
 const [mention]=await db.query(`select id,board_id as board,card_id as card,comment_id as comment,asked_at as "askedAt" from public.plan_board_mentions
  where id=$1 and company_id=$2 and agent_id=$3 and person_id is not distinct from $4 and session is not null and ended_at is null`,[by.mention,by.company,by.agent,by.role===agentRole?null:by.person]);
 if(mention&&lock) await db.query('select 1 from plan_board.boards where id=$1 for update',[mention.board]);
 if(!mention||!await agentActive(db,by)) throw new Refused(403,'runEnded');
 if(by.role===agentRole&&!await memberOn(db,by.agent,mention.board)) throw new Refused(403,'runEnded');
 const [removed]=await db.query(`select 1 from plan_board.activity where board_id=$1 and kind in ('member.removed','member.left')
  and before->>'person'=$2::text and at>=$3 limit 1`,[mention.board,by.agent,mention.askedAt]);
 if(removed&&!await memberOn(db,by.agent,mention.board)) throw new Refused(403,'runEnded');
 return mention;
}
/** Whether the Agent is a member of the board now (#3421). @param {Connection} db @param {string} agent @param {string} board */
const memberOn=async(db,agent,board)=>(await db.query('select 1 from plan_board.members where board_id=$1 and person_id=$2',[board,agent])).length>0;
/**
 * The Agent of a mention's Run as itself, when it is a member of the mention's board (#3421, ADR 0068 item 3): it acts
 * there as a member Agent does, with its own Board role, and its comment answers the Member who mentioned it. Null when
 * it is not on the board, where the grant acts for that Member as before. Its mention's Run stays what it was: one a
 * rule's "mention an Agent" started still sets no rule's mention going (ADR 0068 item 5).
 * @param {Connection} db @param {Asker} by @param {Mention} mention @returns {Promise<Asker|null>}
 */
async function asItself(db,by,mention) {
 if(!by.agent||!await memberOn(db,by.agent,mention.board)) return null;
 return {company:by.company,person:by.agent,agent:by.agent,role:agentRole,onSince:by.onSince,page:by.page,mentionedBy:by.role===agentRole?null:by.person,
  inRuleRun:await inRuleRun(db,by)};
}
/**
 * One make-card or attach of a member Agent, once for its key (#3421, spec #3414 story 8): the key held in this
 * transaction, so a repeat, after a timeout or at the same time, waits for the first and answers its result; within a day.
 * @template T @param {Connection} db @param {Asker} by @param {unknown} key @param {'card'|'attachment'} kind
 * @param {()=>Promise<T&{id?:string,attachment?:string}>} make @param {(answer:any)=>Promise<T>} again
 * @returns {Promise<{made:boolean,answer:T}>}
 */
async function once(db,by,key,kind,make,again) {
 if(typeof key!=='string'||!/^[A-Za-z0-9_.:-]{8,128}$/.test(key)) throw new Refused(400,'keyInvalid');
 const held={table:'agent_requests',company:by.company,owner:/** @type {string} */(by.agent),key};
 const {fresh,row}=await claimKey(db,{...held,scope:{kind,answer:'{}'}});
 if(!fresh) {
  if(row.kind!==kind) throw new Refused(409,'keyUsed');
  return {made:false,answer:await again(row.answer)};
 }
 const answer=await make();
 await keptFor(db,held,{kind,answer:JSON.stringify(kind==='card'?{card:answer.id}:{attachment:answer.attachment,card:answer.id})});
 return {made:true,answer};
}
/** The board the Agent asked about, when it named one: its mention's alone. @param {Mention} mention @param {unknown} board */
function sameBoard(mention,board) {
 if(board!==undefined&&board!==null&&board!==''&&(typeof board!=='string'||board.toLowerCase()!==mention.board)) throw new Refused(403,'otherBoard');
}

/**
 * A Plan card as an Agent's tool reads it, as the person it acts for reads it (#1384; an AI act's too, #1385): the card as
 * the page draws it, its board's and its list's names, the names of its labels and its people, and its comments newest
 * first. Only while it is still on the board the Run was asked on. @param {Connection} db @param {Asker} by
 * @param {string} board @param {string} cardId
 */
export async function cardForAgent(db,by,board,cardId) {
 const access=await readBoard(db,by,board);
 const [found]=await db.query('select c.id,l.name as list from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.id=$1 and c.board_id=$2',[cardId,board]);
 if(!found) throw notFound();
 const card=await cardRead(db,found.id);
 const labels=await db.query('select id,name,colour from plan_board.labels where id=any($1::uuid[])',[card.labels]);
 // A member Agent on the card is named as the Company's Agents name it (#3421).
 const people=await db.query(`select person_id as id,name from plan_board.people where person_id=any($1::uuid[])
  union all select agent_id,name from plan_board.agents where agent_id=any($1::uuid[])`,[card.members]);
 return {board:{id:access.id,name:access.name},list:found.list,card,labels,people,comments:await commentsOn(db,card.id)};
}

/** @param {StoreFrame} frame */
export const agentStore=({inCompany})=>({

  /**
   * The boards a member Agent is on (#3421, its tool that reads its boards): each with its name, its Board role there,
   * whether it manages it (#5563) and whether it is closed, while the Agent is one of the Company's Agents. A board's visibility gives an Agent nothing.
   * @param {Asker} by
   */
  agentBoards:by=>inCompany(by,async db=>{
   if(by.role!==agentRole||!await agentActive(db,by)) throw new Refused(403,'notAMember');
   return (await db.query(`select b.id,b.name,case when m.role='admin' then 'member' else m.role end as role,b.closed_at is not null as closed,m.manages_since is not null and m.role='member' as manages
    from plan_board.members m join plan_board.boards b on b.id=m.board_id where m.person_id=$1 and b.company_id=$2 order by ${nameOrder('b.name')},b.id`,
   [by.person,by.company])).map(row=>({...row,closed:Boolean(row.closed),manages:Boolean(row.manages)}));
  },{snapshot:true}),

  /**
   * A Plan card as a member Agent reads it (#3421): as cardForAgent reads it, with its submissions and their answers (#5555), on a board the Agent is a member of; the
   * missing page anywhere else. @param {Asker} by @param {string} cardId
   */
  agentCardRead:(by,cardId)=>inCompany(by,async db=>{
   const [found]=await db.query('select board_id as board from plan_board.cards where id=$1 and company_id=$2',[idOf(cardId),by.company]);
   if(!found) throw notFound();
   const read=await cardForAgent(db,by,found.board,cardId.toLowerCase()), content=await contentForAgent(db,found.board,cardId.toLowerCase());
   return content?{...read,content}:read;
  },{snapshot:true}),

  /**
   * A Plan card a member Agent makes in a list of its board, as a person adds one (#3421), once for its key: a repeat
   * answers the card the first made, as it is now. Its name, and its description when it gives one, in one transaction.
   * @param {Asker} by @param {string} listId @param {{key?:unknown,name?:unknown,description?:unknown,at?:unknown}} body
   */
  agentAddCard:(by,listId,body)=>inCompany(by,async db=>{
   const {key,description,...card}=body;
   if(description!==undefined&&typeof description!=='string') throw new Refused(400,'descriptionInvalid');
   const {made,answer}=await once(db,by,key,'card',async()=>{
    const added=await addOne(db,by,listId,card);
    if(!description) return added;
    return {...await changeOne(db,by,added.id,{description}),...added.spreadOut?{spreadOut:added.spreadOut}:{}};
   },async kept=>{
    if(typeof kept.card!=='string') throw new Refused(409,'keyUsed');
    await lockedCard(db,by,kept.card,{may:'read',archived:'any'});
    return cardRead(db,kept.card);
   });
   return {...answer,repeated:!made};
  }),

  /**
   * A Plan card a member Agent moves to the top or the end of a list (#3421, its tool that moves a card), on its board or
   * another it is a Member of: the card's own move (changeOne), the place worked out in the same transaction.
   * @param {Asker} by @param {string} cardId @param {{list?:unknown,board?:unknown,at?:unknown}} body
   */
  agentMove:(by,cardId,body)=>inCompany(by,async db=>{
   if(body.at!==undefined&&body.at!=='top'&&body.at!=='end') throw new Refused(400,'atInvalid');
   if(typeof body.list!=='string'||!uuid.test(body.list)) throw new Refused(400,'listInvalid');
   const [{first,last}]=await db.query('select min(position) as first,max(position) as last from plan_board.cards where list_id=$1 and company_id=$2 and archived_at is null and id<>$3',
    [body.list.toLowerCase(),by.company,idOf(cardId)]);
   const position=first===null?origin:body.at==='top'?Number(first)/2:Number(last)+step;
   return changeOne(db,by,cardId,{list:body.list,position,...(body.board!==undefined?{board:body.board}:{})});
  }),

  /**
   * A file a member Agent attaches to a Plan card of its board (#3421), stored by gtmworks's gate as a person's is, once
   * for its key: a repeat answers the attachment the first made, and its file is left for gtmworks to take back.
   * @param {Asker} by @param {string} cardId @param {{stored:Stored,name:unknown,key:unknown}} file
   */
  agentAttach:(by,cardId,{stored,name,key})=>inCompany(by,async db=>{
   const {made,answer}=await once(db,by,key,'attachment',async()=>{
    const card=await lockedCard(db,by,cardId);
    const attachment=await fileAttached(db,by,card,stored,name);
    return {...await cardRead(db,card.id),attachment:attachment.id};
   },async kept=>{
    if(typeof kept.card!=='string'||typeof kept.attachment!=='string') throw new Refused(409,'keyUsed');
    await lockedCard(db,by,kept.card,{may:'read',archived:'any'});
    return {...await cardRead(db,kept.card),attachment:kept.attachment};
   });
   return {...answer,repeated:!made};
  }),

  /**
   * The Agents the person may mention in a comment (#1384): those picked for them (ADR 0033 item 5), each with its name
   * and its face's colour, by name, the one their AI Settings say their @ list offers first (#2584) ahead of the rest, or,
   * when they chose none of these, the Company's main Agent (#2940). A Guest, and anyone who is no person of the
   * Company, is offered none.
   * @param {Asker} by
   */
  agentsFor:by=>by.role===guest||by.role==='visitor'||!by.person?Promise.resolve([]):inCompany(by,db=>db.query(`select a.agent_id as id,a.name,a.colour
   from plan_board.agent_picks k join plan_board.agents a on a.agent_id=k.agent_id
   left join plan_board.person_settings s on s.company_id=$2 and s.person_id=k.person_id
   where k.person_id=$1 order by coalesce(a.agent_id=s.ai_agent,false) desc,
    a.main and not coalesce(bool_or(a.agent_id=s.ai_agent) over (),false) desc,a.name,a.agent_id`,[by.person,by.company]),{snapshot:true}),

  /**
   * The mention's Plan card, as the Member it acts for reads it (the Agent's tool that reads this card): the card as the
   * page draws it, its board's and its list's names, the names of its labels and its people, its comments newest first,
   * and which comment mentioned the Agent. Refused once the Run has ended, and for any other board than the mention's.
   * @param {Asker} by @param {{board?:unknown}} [asked]
   */
  agentCard:(by,{board}={})=>inCompany(by,async db=>{
   const mention=await mentionOf(db,by);
   sameBoard(mention,board);
   // On a board it is a member of, it reads as itself (#3421).
   return {...await cardForAgent(db,await asItself(db,by,mention)??by,mention.board,mention.card),mentionedIn:mention.comment};
  },{snapshot:true}),

  /** The mention, for the route that reads its board through the board's own read. @param {Asker} by @param {{board?:unknown}} [asked] */
  agentMention:(by,{board}={})=>inCompany(by,async db=>{ const mention=await mentionOf(db,by); sameBoard(mention,board); return mention; },{snapshot:true}),

  /**
   * A comment the Agent writes on its mention's card (the Agent's tool that comments), as the Member it acts for may
   * comment there (the board's commenting setting): Markdown, mentioning people of the board and no Agent, under the
   * Agent's name, in the mention its Run answers. Refused once the Run has ended, and for any other card or board.
   * @param {Asker} by @param {{body?:unknown,board?:unknown,card?:unknown}} body
   */
  agentComment:(by,body)=>inCompany(by,async db=>{
   const mention=await mentionOf(db,by,{lock:true});
   sameBoard(mention,body.board);
   if(body.card!==undefined&&body.card!==null&&(typeof body.card!=='string'||body.card.toLowerCase()!==mention.card)) throw new Refused(403,'otherCard');
   // A member of the board writes as itself (#3421): its comment is its own, under its Board role, still in its mention.
   const self=await asItself(db,by,mention);
   const writer=self??by;
   const card=await lockedCard(db,writer,mention.card,{may:'comment'});
   // A Plan card moved to another board since the mention is out of the grant's reach, as its read is.
   if(card.board!==mention.board) throw notFound();
   const said=await commentBody(db,null,card.board,body.body);
   const [made]=await db.query(`insert into plan_board.comments(company_id,board_id,card_id,person_id,agent_id,mention_id,body,mentions) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [by.company,card.board,card.id,writer.person,by.agent,mention.id,said.body,said.mentions]);
   await recordActivity(db,writer,{...aboutCard(card),kind:'comment.added',after:{comment:made.id}});
   return commentRead(db,made.id);
  }),

  /**
   * A file the Agent hands with a comment it wrote in this Run (#1384): stored by gtmworks's gate in the Company's folder,
   * as an attachment's file is, and read by whoever reads the board. Its card is not changed: the file is the comment's.
   * @param {Asker} by @param {string} commentId @param {{stored:Stored,name:unknown}} file
   */
  agentCommentFile:(by,commentId,{stored,name})=>inCompany(by,async db=>{
   const mention=await mentionOf(db,by,{lock:true});
   const [comment]=await db.query('select id,card_id as card,board_id as board from plan_board.comments where id=$1 and company_id=$2 and mention_id=$3 and agent_id=$4',
    [idOf(commentId),by.company,mention.id,by.agent]);
   if(!comment) throw notFound();
   const card=await lockedCard(db,await asItself(db,by,mention)??by,comment.card,{may:'comment'});
   if(card.board!==mention.board) throw notFound();
   const said=typeof name==='string'?name.replace(/\s+/g,' ').trim():'';
   if(!said) throw new Refused(400,'nameMissing');
   if([...said].length>256) throw new Refused(400,'nameTooLong');
   await takeFile(db,by.company,stored);
   await db.query('insert into plan_board.comment_files(company_id,board_id,comment_id,name,file,type,size) values ($1,$2,$3,$4,$5,$6,$7)',
    [by.company,comment.board,comment.id,said,stored.id,stored.type,stored.size]);
   return commentRead(db,comment.id);
  }),
});
