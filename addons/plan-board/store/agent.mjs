import { guest } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { idOf, lockedCard, notFound, readBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { commentBody, commentRead, commentsOn } from './comments.mjs';
import { takeFile } from './copies.mjs';
import { aboutCard, cardRead } from './rows.mjs';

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
 * Run not ended. Any other is refused, a Run that has ended among them: its grant reaches nothing any more.
 * @param {Connection} db @param {Asker} by @returns {Promise<Mention>}
 */
async function mentionOf(db,by) {
 if(!by.agent||!by.mention||!by.person) throw new Refused(403,'notAnAgent');
 const [mention]=await db.query(`select id,board_id as board,card_id as card,comment_id as comment from public.plan_board_mentions
  where id=$1 and company_id=$2 and agent_id=$3 and person_id=$4 and session is not null and ended_at is null`,[by.mention,by.company,by.agent,by.person]);
 if(!mention) throw new Refused(403,'runEnded');
 return mention;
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
 const people=await db.query('select person_id as id,name from plan_board.people where person_id=any($1::uuid[])',[card.members]);
 return {board:{id:access.id,name:access.name},list:found.list,card,labels,people,comments:await commentsOn(db,card.id)};
}

/** @param {StoreFrame} frame */
export const agentStore=({inCompany})=>({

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
   return {...await cardForAgent(db,by,mention.board,mention.card),mentionedIn:mention.comment};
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
   const mention=await mentionOf(db,by);
   sameBoard(mention,body.board);
   if(body.card!==undefined&&body.card!==null&&(typeof body.card!=='string'||body.card.toLowerCase()!==mention.card)) throw new Refused(403,'otherCard');
   const card=await lockedCard(db,by,mention.card,{may:'comment'});
   // A Plan card moved to another board since the mention is out of the grant's reach, as its read is.
   if(card.board!==mention.board) throw notFound();
   const said=await commentBody(db,null,card.board,body.body);
   const [made]=await db.query(`insert into plan_board.comments(company_id,board_id,card_id,person_id,agent_id,mention_id,body,mentions) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [by.company,card.board,card.id,by.person,by.agent,mention.id,said.body,said.mentions]);
   await recordActivity(db,by,{...aboutCard(card),kind:'comment.added',after:{comment:made.id}});
   return commentRead(db,made.id);
  }),

  /**
   * A file the Agent hands with a comment it wrote in this Run (#1384): stored by gtmworks's gate in the Company's folder,
   * as an attachment's file is, and read by whoever reads the board. Its card is not changed: the file is the comment's.
   * @param {Asker} by @param {string} commentId @param {{stored:Stored,name:unknown}} file
   */
  agentCommentFile:(by,commentId,{stored,name})=>inCompany(by,async db=>{
   const mention=await mentionOf(db,by);
   const [comment]=await db.query('select id,card_id as card,board_id as board from plan_board.comments where id=$1 and company_id=$2 and mention_id=$3 and agent_id=$4',
    [idOf(commentId),by.company,mention.id,by.agent]);
   if(!comment) throw notFound();
   const card=await lockedCard(db,by,comment.card,{may:'comment'});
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
