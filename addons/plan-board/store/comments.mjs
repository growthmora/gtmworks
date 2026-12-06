import { longestComment, mentionsIn, reactions } from '../comments.mjs';
import { Refused } from '../refused.mjs';
import { idOf, lockedCard, notFound, readBoard } from './access.mjs';
import { entryColumns, recordActivity } from './activity.mjs';
import { aboutCard, iso } from './rows.mjs';

// A Plan card's comments, its history and watching it (#1376, #1701).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** A person as a comment names them: their id and their name as gtmworks has it now (null once they left the Company). @param {string} person */
const personNamed=person=>`json_build_object('id',${person},'name',(select p.name from plan_board.people p where p.person_id=${person} and p.company_id=c.company_id))`;
/**
 * A Plan card's comment as its history reads it (#1376): its author, its Markdown, the people it mentions, when it was
 * written and last edited, and each emoji people reacted with, with who, in the order they were first put on.
 */
const commentColumns=`c.id,c.card_id as card,c.body,c.made_at as "madeAt",c.edited_at as "editedAt",${personNamed('c.person_id')} as person,
 coalesce((select json_agg(${personNamed('u.person')} order by u.n) from unnest(c.mentions) with ordinality u(person,n)),'[]') as mentions,
 coalesce((select json_agg(json_build_object('emoji',r.emoji,'people',r.people) order by r.first,r.emoji) from (select x.emoji,min(x.reacted_at) as first,
  json_agg(${personNamed('x.person_id')} order by x.reacted_at,x.person_id) as people from plan_board.comment_reactions x where x.comment_id=c.id group by x.emoji) r),'[]') as reactions`;
/** A comment row with its dates as the API sends them. @param {any} comment */
const commentOf=comment=>({...comment,madeAt:iso(comment.madeAt),editedAt:iso(comment.editedAt)});
/** The kinds of activity a card's history leaves out: its comments are there themselves, and who watches it is each person's own. */
const notInHistory=Object.freeze(['comment.added','comment.edited','comment.deleted','comment.reacted','comment.unreacted','card.watched','card.unwatched']);
/** A comment as the card's history reads it (#1376). @param {Connection} db @param {string} id */
const commentRead=async(db,id)=>commentOf((await db.query(`select ${commentColumns} from plan_board.comments c where c.id=$1`,[id]))[0]);
/**
 * A comment of a Plan card of the Company, with its card locked as `lockedCard` locks it for a comment (the person may
 * comment on it), and refused when it is not the person's own unless `anyone`.
 * @param {Connection} db @param {Asker} by @param {string} id @param {{anyone?:boolean}} [options]
 */
const lockedComment=async(db,by,id,{anyone=false}={})=>{
 const [found]=await db.query('select card_id as card from plan_board.comments where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 const card=await lockedCard(db,by,found.card,{may:'comment'});
 const [comment]=await db.query('select id,person_id as person,body,mentions from plan_board.comments where id=$1',[idOf(id)]);
 if(!comment) throw notFound();
 if(!anyone&&comment.person!==by.person) throw new Refused(403,'notYourComment');
 return {comment,card};
};
/**
 * A comment's text as it is kept, and the people it mentions: trimmed, 1 to 16384 characters, each person it mentions
 * on the card's board (or, for an edit, mentioned by it already). @param {Connection} db @param {string} board
 * @param {unknown} value @param {string[]} [kept] the people the comment mentioned before
 */
const commentBody=async(db,board,value,kept=[])=>{
 if(typeof value!=='string'||!value.trim()) throw new Refused(400,'commentMissing');
 const body=value.replace(/\r\n?/g,'\n').trim();
 if([...body].length>longestComment) throw new Refused(400,'commentTooLong');
 const mentions=mentionsIn(body);
 const onBoard=new Set((await db.query('select person_id from plan_board.members where board_id=$1 and person_id=any($2::uuid[])',[board,mentions])).map(row=>row.person_id));
 if(mentions.some(person=>!onBoard.has(person)&&!kept.includes(person))) throw new Refused(400,'mentionInvalid');
 return {body,mentions};
};

/**
 * A comment written on a Plan card by one who may comment on it (#1376): Markdown, mentioning people of the board. In the
 * transaction it is given (a comment emailed into a card, #1396, is written in one that found its sender).
 * @param {Connection} db @param {Asker} by @param {string} cardId @param {{body?:unknown}} body
 */
export async function commentOne(db,by,cardId,body) {
 const card=await lockedCard(db,by,cardId,{may:'comment'});
 const said=await commentBody(db,card.board,body.body);
 const [made]=await db.query(`insert into plan_board.comments(company_id,board_id,card_id,person_id,body,mentions) values ($1,$2,$3,$4,$5,$6) returning id`,
  [by.company,card.board,card.id,by.person,said.body,said.mentions]);
 await recordActivity(db,by,{...aboutCard(card),kind:'comment.added',after:{comment:made.id}});
 return commentRead(db,made.id);
}

/** @param {StoreFrame} frame */
export const commentsStore=({inCompany})=>({

  // ---------- a Plan card's comments, its history, and watching (#1376) ----------

  /**
   * A Plan card's history (spec #1365 story 51), for whoever reads its board: its comments, newest first, each with its
   * author, its mentions and its reactions; and its other activity on this board (what it did on a board it was moved
   * from stays that board's, which its reader may not read), newest first, the last 200 entries, which the page
   * interleaves with the comments when Show details is on. Who watches the card is no one's history but their own.
   * @param {Asker} by @param {string} cardId
   */
  /**
   * How many comments each Plan card of a board has, for whoever reads the board (its CSV export, #1382).
   * @param {Asker} by @param {string} boardId @returns {Promise<Map<string,number>>}
   */
  commentCounts:(by,boardId)=>inCompany(by,async db=>{
   const access=await readBoard(db,by,boardId);
   const rows=await db.query('select card_id as card,count(*)::int as n from plan_board.comments where board_id=$1 group by card_id',[access.id]);
   return new Map(rows.map(row=>[row.card,row.n]));
  },{snapshot:true}),
  history:(by,cardId)=>inCompany(by,async db=>{
   const [card]=await db.query('select id,board_id as board from plan_board.cards where id=$1 and company_id=$2',[idOf(cardId),by.company]);
   if(!card) throw notFound();
   await readBoard(db,by,card.board);
   const comments=(await db.query(`select ${commentColumns} from plan_board.comments c where c.card_id=$1 order by c.made_at desc,c.id desc`,[card.id])).map(commentOf);
   const activity=await db.query(`select ${entryColumns} from plan_board.activity a where a.card_id=$1 and a.board_id=$2 and a.kind<>all($3::text[])
    order by a.id desc limit 200`,[card.id,card.board,notInHistory]);
   return {card:card.id,comments,activity:activity.map(entry=>({...entry,at:new Date(entry.at).toISOString()}))};
  },{snapshot:true}),
  /**
   * A comment written on a Plan card by one who may comment on it (#1376): Markdown, mentioning people of the board.
   * @param {Asker} by @param {string} cardId @param {{body?:unknown}} body
   */
  addComment:(by,cardId,body)=>inCompany(by,db=>commentOne(db,by,cardId,body)),
  /**
   * A comment's text changed by its author, marked edited; the people it already mentioned may stay mentioned though no
   * longer on the board. The same text writes nothing. @param {Asker} by @param {string} commentId @param {{body?:unknown}} body
   */
  editComment:(by,commentId,body)=>inCompany(by,async db=>{
   const {comment,card}=await lockedComment(db,by,commentId);
   const said=await commentBody(db,card.board,body.body,comment.mentions);
   if(said.body!==comment.body) {
    await db.query('update plan_board.comments set body=$2,mentions=$3,edited_at=now() where id=$1',[comment.id,said.body,said.mentions]);
    await recordActivity(db,by,{...aboutCard(card),kind:'comment.edited',before:{mentions:comment.mentions},after:{comment:comment.id}});
   }
   return commentRead(db,comment.id);
  }),
  /** A comment deleted by its author, with its reactions: nothing of its text is kept. @param {Asker} by @param {string} commentId */
  deleteComment:(by,commentId)=>inCompany(by,async db=>{
   const {comment,card}=await lockedComment(db,by,commentId);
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
  watchCard:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId,{may:'read'});
   if(typeof body.watching!=='boolean') throw new Refused(400,'watchingInvalid');
   const changed=body.watching
    ?await db.query('insert into plan_board.card_watchers(company_id,board_id,card_id,person_id) values ($1,$2,$3,$4) on conflict do nothing returning card_id',[by.company,card.board,card.id,by.person])
    :await db.query('delete from plan_board.card_watchers where card_id=$1 and person_id=$2 returning card_id',[card.id,by.person]);
   if(changed.length) await recordActivity(db,by,{...aboutCard(card),kind:body.watching?'card.watched':'card.unwatched',before:{watching:!body.watching},after:{watching:body.watching}});
   return {id:card.id,watching:body.watching};
  }),
});
