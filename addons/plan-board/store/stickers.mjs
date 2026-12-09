import { uuid } from '../contract.mjs';
import { imageTypes } from '../files.mjs';
import { Refused } from '../refused.mjs';
import { isOwnSticker } from '../stickers.mjs';
import { idOf, lockedCard, notFound } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { listDropped, takeFile } from './copies.mjs';
import { aboutCard, cardRead } from './rows.mjs';

// Stickers (#1375, #1701): the ones a person uploaded, and the ones placed on a Plan card, moved and removed.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./copies.mjs').Stored} Stored */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** A sticker placed on a card front as the page draws it (#1375): gtmworks's own by its name, or an upload by its file. */
const stickerColumns=`s.id,s.sticker,(select u.file from plan_board.sticker_uploads u where u.id=s.upload) as file,s.x,s.y,s.rotate`;
/** The most stickers one card front holds. */
const largestStickers=30;
/** Where a sticker stands on a card front, in hundredths across and down, and how far it is turned. @param {Record<string,unknown>} body @param {{x:number,y:number,rotate:number}} [was] */
function stickerPlace(body,was) {
 const at=(/** @type {string} */ field,/** @type {number} */ least,/** @type {number} */ most)=>{
  const value=body[field]===undefined&&was?was[/** @type {'x'} */(field)]:body[field];
  if(typeof value!=='number'||!Number.isFinite(value)||value<least||value>most) throw new Refused(400,'placeInvalid');
  return value;
 };
 // A sticker placed with no turn stands straight.
 const rotate=body.rotate===undefined&&!was?0:at('rotate',-180,180);
 if(!Number.isInteger(rotate)) throw new Refused(400,'placeInvalid');
 return {x:at('x',0,100),y:at('y',0,100),rotate};
}
/**
 * A placed sticker taken off its card's front, an activity entry: as a person takes it off, and as a rule's "remove
 * stickers" does (#1392). @param {Connection} db @param {Asker} by @param {any} card @param {string} id
 */
export async function stickerOff(db,by,card,id) {
 await db.query('delete from plan_board.card_stickers where id=$1',[id]);
 await recordActivity(db,by,{...aboutCard(card),kind:'card.sticker_removed',before:{sticker:id}});
}
/** A sticker placed on an open card of the Company, its board locked for the change. @param {Connection} db @param {Asker} by @param {string} id */
const lockedSticker=async(db,by,id)=>{
 const [found]=await db.query('select card_id as card from plan_board.card_stickers where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 const card=await lockedCard(db,by,found.card);
 const [sticker]=await db.query('select id,x,y,rotate,card_id as card from plan_board.card_stickers where id=$1',[idOf(id)]);
 if(!sticker||sticker.card!==card.id) throw notFound();
 return {card,sticker};
};

/** @param {StoreFrame} frame */
export const stickersStore=({inCompany})=>({

  /** The stickers the person uploaded, newest first (story 47). @param {Asker} by */
  myStickers:by=>inCompany(by,async db=>db.query(`select id,file,type from plan_board.sticker_uploads where company_id=$1 and person_id=$2
   order by created_at desc,id`,[by.company,by.person])),
  /** A sticker the person uploaded: an image the gate stored for the request. @param {Asker} by @param {Stored|null} stored */
  uploadSticker:(by,stored)=>inCompany(by,async db=>{
   if(!stored) throw new Refused(400,'fileMissing');
   if(!imageTypes.includes(stored.type)) throw new Refused(400,'notImage');
   await takeFile(db,by.company,stored);
   const [row]=await db.query(`insert into plan_board.sticker_uploads(company_id,person_id,file,type) values ($1,$2,$3,$4) returning id,file,type`,
    [by.company,by.person,stored.id,stored.type]);
   return row;
  }),
  /**
   * A sticker the person uploaded deleted, and from every card it was placed on, each an activity entry of its board.
   * Its file is listed for gtmworks's worker to delete from storage. @param {Asker} by @param {string} id @returns {Promise<{id:string}>}
   */
  deleteSticker:(by,id)=>inCompany(by,async db=>{
   // Held first, so a copy placing it meanwhile holds it too, and this deletion sees every board it was placed on (#1788).
   const [upload]=await db.query('select id,file from plan_board.sticker_uploads where id=$1 and company_id=$2 and person_id=$3 for update',[idOf(id),by.company,by.person]);
   if(!upload) throw notFound();
   const placed=await db.query('select distinct board_id as board from plan_board.card_stickers where upload=$1 order by 1',[upload.id]);
   // Each board it is on locked, in order, so its removal from each is in that board's line of changes.
   for(const {board} of placed) { await db.query('select id from plan_board.boards where id=$1 for update',[board]); db.took(board); }
   const gone=await db.query(`delete from plan_board.card_stickers s using plan_board.cards c where s.upload=$1 and c.id=s.card_id
    returning s.id,s.board_id as board,s.card_id as card,c.list_id as list`,[upload.id]);
   for(const one of gone) await recordActivity(db,by,{board:one.board,list:one.list,card:one.card,kind:'card.sticker_removed',before:{sticker:one.id}});
   await db.query('delete from plan_board.sticker_uploads where id=$1',[upload.id]);
   await listDropped(db,by.company,[upload.file]);
   return {id:upload.id};
  }),
  /**
   * A sticker placed on an open Plan card's front (story 47): one of gtmworks's own by its name, or one the person
   * uploaded, where its centre stands and how far it is turned. At most 30 on a card. An activity entry.
   * @param {Asker} by @param {string} cardId @param {Record<string,unknown>} body
   */
  placeSticker:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   const place=stickerPlace(body);
   let upload=null, sticker=null;
   if(body.upload!==undefined) {
    if(body.sticker!==undefined||typeof body.upload!=='string'||!uuid.test(body.upload)) throw new Refused(400,'stickerInvalid');
    [upload]=await db.query('select id from plan_board.sticker_uploads where id=$1 and company_id=$2 and person_id=$3',[body.upload.toLowerCase(),by.company,by.person]);
    if(!upload) throw new Refused(400,'stickerInvalid');
   } else if(isOwnSticker(body.sticker)) sticker=body.sticker;
   else throw new Refused(400,'stickerInvalid');
   const [{count}]=await db.query('select count(*)::int as count from plan_board.card_stickers where card_id=$1',[card.id]);
   if(count>=largestStickers) throw new Refused(409,'tooManyStickers');
   const [made]=await db.query(`with s as (insert into plan_board.card_stickers(company_id,board_id,card_id,sticker,upload,x,y,rotate,placed_by)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *) select ${stickerColumns} from s`,[by.company,card.board,card.id,sticker,upload?.id??null,place.x,place.y,place.rotate,by.person]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.sticker_placed',after:{sticker:made}});
   return {...await cardRead(db,card.id),sticker:made.id};
  }),
  /** A placed sticker moved or turned on its card's front. @param {Asker} by @param {string} id @param {Record<string,unknown>} body */
  moveSticker:(by,id,body)=>inCompany(by,async db=>{
   const {card,sticker}=await lockedSticker(db,by,id);
   if(body.x===undefined&&body.y===undefined&&body.rotate===undefined) throw new Refused(400,'placeInvalid');
   const place=stickerPlace(body,sticker);
   if(place.x!==sticker.x||place.y!==sticker.y||place.rotate!==sticker.rotate) {
    await db.query('update plan_board.card_stickers set x=$2,y=$3,rotate=$4 where id=$1',[sticker.id,place.x,place.y,place.rotate]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.sticker_moved',before:{sticker:sticker.id,x:sticker.x,y:sticker.y,rotate:sticker.rotate},
     after:{sticker:sticker.id,...place}});
   }
   return cardRead(db,card.id);
  }),
  /** A placed sticker taken off its card's front. @param {Asker} by @param {string} id */
  removeSticker:(by,id)=>inCompany(by,async db=>{
   const {card,sticker}=await lockedSticker(db,by,id);
   await stickerOff(db,by,card,sticker.id);
   return cardRead(db,card.id);
  }),
});
