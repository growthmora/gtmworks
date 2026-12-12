import { guest, uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { askedElsewhere, boardFor, idOf, notFound, personAsking } from './access.mjs';

// Whether a file may be sent where a page sends it (#1674), asked by gtmworks's gate before it reads the file: an upload
// the person may not make is refused before anything of it is held (contract.mjs, uploadAskHeader). It only reads, from
// one view of the database and with no board's lock, so a board held by a change makes no upload wait at the gate; the
// route the file is then sent to asks the same again under the lock as it makes the row.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
const anId=uuid.source.slice(1,-1);
const cardFile=new RegExp(`^/api/cards/(${anId})/(attachments|files)$`,'i');
const background=new RegExp(`^/api/boards/(${anId})/background$`,'i');
const listImage=new RegExp(`^/api/lists/(${anId})/acts$`,'i');

/**
 * Refused as a change of the board is (access.mjs boardFor), without its lock: the missing page to who does not read it,
 * 403 to who reads it and is not its Member or Admin, 409 on a closed board. @param {Connection} db @param {Asker} by @param {string} board
 */
const mayChangeBoard=(db,by,board)=>boardFor(db,by,board,'member',{lock:false});

/** @param {StoreFrame} frame */
export const uploadsStore=({inCompany})=>({
  /**
   * Whether `by` may send a file to `path` (an upload path, contract.mjs): to an open Plan card, whoever may change it, on
   * the board the page names in `onBoard` when it names one (an image of its description, 409 cardMoved when the card is
   * on another board now); a board's background, its Members and Admins; a card made from an image, whoever adds cards to
   * the open list; their own stickers, anyone of the Company who changes boards. Refused as the route itself refuses.
   * @param {Asker} by @param {string} path @param {{onBoard?:string|null}} [asked] @returns {Promise<true>}
   */
  mayUpload:(by,path,{onBoard}={})=>inCompany(by,async db=>{
   personAsking(by);
   const card=cardFile.exec(path), board=background.exec(path), list=listImage.exec(path);
   if(card) {
    const [found]=await db.query(`select c.board_id as board,c.archived_at is null and l.archived_at is null as open
     from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.id=$1 and c.company_id=$2`,[idOf(card[1]),by.company]);
    if(!found) throw notFound();
    if(card[2].toLowerCase()==='files'&&askedElsewhere(onBoard,found.board)) throw new Refused(409,'cardMoved');
    await mayChangeBoard(db,by,found.board);
    if(!found.open) throw notFound();
   } else if(board) await mayChangeBoard(db,by,idOf(board[1]));
   else if(list) {
    // A card made from an image is an AI act, which a Guest asks none of (acts.mjs asksAgent).
    if(by.role===guest||by.role==='viewer') throw new Refused(403,'noAgent');
    const [found]=await db.query('select board_id as board,archived_at is null as open from plan_board.lists where id=$1 and company_id=$2',[idOf(list[1]),by.company]);
    if(!found) throw notFound();
    await mayChangeBoard(db,by,found.board);
    if(!found.open) throw notFound();
   } else if(path!=='/api/me/stickers') throw new Refused(400,'noFileHere');
   return /** @type {true} */(true);
  },{snapshot:true}),
});
