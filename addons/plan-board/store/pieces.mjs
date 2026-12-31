import { uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { idOf, lockedCard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { changeDates } from './cards.mjs';
import { aboutCard, cardRead, dateOf, sameDate } from './rows.mjs';

// One piece of content on several channels (#5556): a Member, a person or a member Agent, says a card is another channel of
// a card of the same board, and can undo it. The cards of a piece keep one id (plan_board.cards.piece), never read from a
// title or a text, and each stays a card of its own; the Calendar draws those due at one minute as one entry
// (public/pieces.mjs, public/page/calendar-view.js), and moves that entry's cards together here, all of them or none.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** The most cards of a piece moved together. */
const mostMoved=20;

/** @param {StoreFrame} frame */
export const piecesStore=({inCompany})=>({
  /**
   * A card said to be another channel of the card `of`, both of one board: it leaves the piece it was in. Already in that
   * piece, nothing changes. @param {Asker} by @param {string} cardId @param {{of?:unknown}} body
   */
  joinPiece:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const [other]=typeof body.of==='string'&&uuid.test(body.of)?await db.query(`select c.id,c.name,c.piece,c.mirror_of from plan_board.cards c join plan_board.lists l on l.id=c.list_id
    where c.id=$1 and c.board_id=$2 and c.id<>$3 and c.archived_at is null and l.archived_at is null`,[body.of.toLowerCase(),card.board,card.id]):[];
   if(!other) throw new Refused(400,'pieceCardInvalid');
   if(card.mirror_of||other.mirror_of) throw new Refused(400,'mirrorCard');
   const [{piece:was,next}]=await db.query('select piece,coalesce($2::uuid,gen_random_uuid()) as next from plan_board.cards where id=$1',[card.id,other.piece]);
   if(was!==next) {
    await db.query('update plan_board.cards set piece=$2 where id=any($1::uuid[])',[[card.id,other.id],next]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.piece_joined',before:{piece:was},after:{piece:next,of:other.id,ofName:other.name}});
   }
   // With the other card's channels, which the board tells of a piece's cards alone.
   return {...await cardRead(db,card.id),ofChannels:(await cardRead(db,other.id)).channels,entries:was===next?0:1};
  }),

  /** A card no longer a channel of its piece; the piece's other cards stay one. @param {Asker} by @param {string} cardId */
  leavePiece:(by,cardId)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const [{piece}]=await db.query('select piece from plan_board.cards where id=$1',[card.id]);
   if(piece) {
    await db.query('update plan_board.cards set piece=null where id=$1',[card.id]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.piece_left',before:{piece},after:{piece:null}});
   }
   return {...await cardRead(db,card.id),entries:piece?1:0};
  }),

  /**
   * Cards of one piece moved together to other dates, as the Calendar's joined entry is dragged: `cards`, each with its
   * `card`, the dates it goes to (as a card's own change names them, store/cards.mjs changeDates) and the due date the
   * person saw. All are changed or none: one that is of the piece no longer, is due at another time by now, or is due with
   * them and was not named, refuses the whole. @param {Asker} by @param {string} cardId one of them @param {{cards?:unknown}} body
   */
  movePiece:(by,cardId,body)=>inCompany(by,async db=>{
   const first=await lockedCard(db,by,cardId);
   const asked=Array.isArray(body.cards)&&body.cards.length>0&&body.cards.length<=mostMoved&&body.cards.every(one=>one&&typeof one==='object')?body.cards:null;
   const ids=asked?.map(one=>idOf(one.card));
   if(!asked||!ids||new Set(ids).size!==ids.length||!ids.includes(first.id)) throw new Refused(400,'cardsInvalid');
   const same=await db.query(`select c.id from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.id=any($1::uuid[]) and c.board_id=$2 and c.archived_at is null
    and l.archived_at is null and c.piece=(select piece from plan_board.cards where id=$3)`,[ids,first.board,first.id]);
   if(same.length!==ids.length) throw new Refused(409,'pieceChanged');
   // One joined to them meanwhile, due at the same minute, is of the entry too: left behind, the piece would come apart.
   const [left]=await db.query(`select c.id from plan_board.cards c join plan_board.lists l on l.id=c.list_id join plan_board.cards f on f.id=$2
    where c.piece=f.piece and c.board_id=f.board_id and not c.id=any($1::uuid[]) and c.archived_at is null and l.archived_at is null and date_trunc('minute',c.due_at)=date_trunc('minute',f.due_at) limit 1`,[ids,first.id]);
   if(left) throw new Refused(409,'pieceChanged');
   const cards=[];
   for(const [at,one] of asked.entries()) {
    const card=await lockedCard(db,by,ids[at],{board:first.board}), seen=dateOf(one.due,'dueInvalid');
    if(!sameDate(seen,card.due_at)) throw new Refused(409,'pieceChanged');
    await changeDates(db,by,card,one.dates,seen);
    cards.push(await cardRead(db,card.id));
   }
   return {cards,entries:db.changes.filter(change=>change.entry.board===first.board).length};
  }),
});
