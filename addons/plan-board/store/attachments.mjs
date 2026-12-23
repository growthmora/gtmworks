import { photoOf, uuid } from '../contract.mjs';
import { imageTypes } from '../files.mjs';
import { Refused } from '../refused.mjs';
import { accessOf, idOf, lockedCard, notFound, readBoard, readCardFile } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { listDropped, takeFile } from './copies.mjs';
import { aboutCard, attachmentOf, cardRead } from './rows.mjs';

// A Plan card's attachments and cover (#1375, #1701, #1775): a file the gate stored or a link, renamed or deleted, a cover
// set (an attachment, a colour or the install's library photo), and who may read a file.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./copies.mjs').Stored} Stored */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** An attachment as the page draws it (#1375). */
const attachmentColumns=`a.id,a.name,a.file,a.type,a.size,a.url,a.created_by as "by",a.created_at as "at"`;

// A Plan card's attachments, cover and stickers (#1375, spec #1365 stories 45 to 47). A file's bytes are in the install's
// storage under the Company, which gtmworks's gate keeps (contract.mjs, fileHeaders): the store keeps its id, name, type
// and size, and says which files to delete once their rows are gone.
/** The colours a cover may be: a list's (DESIGN.md), as the database checks. */
const coverColours=Object.freeze(['green','amber','red','violet','blue','sky','teal','rose','indigo','slate']);
/** An attachment's name: trimmed, its lines joined, 1 to 256 characters. @param {unknown} value */
function attachmentName(value) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s+/g,' ').trim();
 if(!name) throw new Refused(400,'nameMissing');
 if([...name].length>256) throw new Refused(400,'nameTooLong');
 return name;
}
/** A link's address: http or https, whole, at most 2048 characters. @param {unknown} value */
function linkOf(value) {
 if(typeof value!=='string') throw new Refused(400,'linkInvalid');
 const typed=value.trim();
 try {
  const url=new URL(typed);
  if((url.protocol!=='http:'&&url.protocol!=='https:')||!url.hostname||url.href.length>2048||/\s/.test(url.href)) throw new Error();
  return url.href;
 } catch { throw new Refused(400,'linkInvalid'); }
}
/** An attachment of an open card of the Company, its board locked for the change. @param {Connection} db @param {Asker} by @param {string} id */
const lockedAttachment=async(db,by,id)=>{
 const [found]=await db.query('select card_id as card from plan_board.attachments where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 const card=await lockedCard(db,by,found.card);
 const [attachment]=await db.query('select id,name,file,card_id as card from plan_board.attachments where id=$1',[idOf(id)]);
 if(!attachment||attachment.card!==card.id) throw notFound();
 return {card,attachment};
};
/** A locked card's cover as an activity entry says it, or null. @param {any} card */
export const coverNow=card=>{
 // A photo is kept as contract.mjs photoOf reads it, in its key order, so the same photo twice writes nothing.
 const photo=card.cover_photo?photoOf(card.cover_photo):null;
 return card.cover_attachment||card.cover_colour||photo
  ?{attachment:card.cover_attachment,colour:card.cover_colour,...photo?{photo}:{},size:card.cover_size}:null;
};
/**
 * A card's cover set as asked (null takes it off), and an activity entry with the cover before and after; the same
 * cover writes nothing. An AI act's cover the person adds (#1385, store/acts.mjs) is set by it too. @param {Connection} db @param {Asker} by @param {any} card the card as read locked
 * @param {{attachment?:string|null,colour?:string|null,photo?:unknown,size?:string}|null} cover
 */
export const coverSet=async(db,by,card,cover)=>{
 const is=cover?.photo?photoOf(cover.photo):null;
 const before=coverNow(card);
 const after=cover&&(cover.attachment||cover.colour||is)
  ?{attachment:cover.attachment??null,colour:cover.colour??null,...is?{photo:is}:{},size:cover.size??card.cover_size}:null;
 if(JSON.stringify(before)===JSON.stringify(after)) return;
 await db.query('update plan_board.cards set cover_attachment=$2,cover_colour=$3,cover_size=$4,cover_photo=$5 where id=$1',
  [card.id,after?.attachment??null,after?.colour??null,after?.size??card.cover_size,after?.photo&&JSON.stringify(after.photo)]);
 Object.assign(card,{cover_attachment:after?.attachment??null,cover_colour:after?.colour??null,cover_photo:after?.photo??null,
  cover_size:after?.size??card.cover_size});
 await recordActivity(db,by,{...aboutCard(card),kind:'card.cover_changed',before:{cover:before},after:{cover:after}});
};

/**
 * An attachment deleted from its locked card, and the card's cover with it when it was the cover; its file is listed for
 * gtmworks's worker to delete from storage. A rule's "remove the attachment or link" (#1392) deletes one so too.
 * @param {Connection} db @param {Asker} by @param {any} card @param {{id:string,name:string,file?:string|null}} attachment
 */
export async function attachmentOff(db,by,card,attachment) {
 await db.query('delete from plan_board.attachments where id=$1',[attachment.id]);
 await listDropped(db,by.company,attachment.file?[attachment.file]:[]);
 await recordActivity(db,by,{...aboutCard(card),kind:'card.attachment_deleted',before:{attachment:attachment.id,name:attachment.name}});
 if(card.cover_attachment===attachment.id) await recordActivity(db,by,{...aboutCard(card),kind:'card.cover_changed',
  before:{cover:{attachment:attachment.id,colour:null,size:card.cover_size}},after:{cover:null}});
}

/**
 * A file the gate stored attached to a locked card, as the sender sent it, with an activity entry (#1375): a file
 * uploaded on the card, or one of a message emailed in (#1834, store/email.mjs). A board an Administrator asked to
 * delete (#1367) takes no new file: it is about to go. With `image`, the file is one a cover is made of.
 * @param {Connection} db @param {Asker} by @param {any} card @param {Stored} stored @param {unknown} name
 * @param {{image?:boolean}} [options]
 */
export async function fileAttached(db,by,card,stored,name,{image=false}={}) {
 const erasing=await db.query(`select 1 from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id
  and e.addon='plan-board' and e.erased_at is null and b.made_at<=e.requested_at where b.id=$1`,[card.board]);
 if(erasing.length) throw new Refused(409,'erasing');
 await takeFile(db,by.company,stored);
 const said=attachmentName(name);
 if(image&&!imageTypes.includes(stored.type)) throw new Refused(400,'notImage');
 const [row]=await db.query(`insert into plan_board.attachments as a(company_id,board_id,card_id,name,file,type,size,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
  returning ${attachmentColumns}`,[by.company,card.board,card.id,said,stored.id,stored.type,stored.size,by.person]);
 const attachment=attachmentOf(row);
 await recordActivity(db,by,{...aboutCard(card),kind:'card.attachment_added',after:{attachment}});
 return attachment;
}

/** @param {StoreFrame} frame */
export const attachmentsStore=({inCompany})=>({

  // ---------- a Plan card's attachments, cover and stickers (#1375) ----------

  /**
   * A file or a link attached to an open Plan card (story 45): a file the gate stored for the request, by the name it was
   * sent with, or a link by its address and the display text it shows (its address when none is given). With `cover`,
   * the file is an image the card's cover is made of (story 46): it is attached, then made the cover. An activity entry.
   * @param {Asker} by @param {string} cardId @param {{stored?:Stored|null,name?:unknown,url?:unknown,cover?:boolean}} asked
   */
  attach:(by,cardId,{stored=null,name,url,cover=false})=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   let attachment;
   if(stored) attachment=await fileAttached(db,by,card,stored,name,{image:cover});
   else {
    if(cover) throw new Refused(400,'notImage');
    const link=linkOf(url);
    const typed=typeof name==='string'?name.replace(/\s+/g,' ').trim():'';
    const said=typed?attachmentName(typed):[...link].slice(0,256).join('');
    const [row]=await db.query(`insert into plan_board.attachments as a(company_id,board_id,card_id,name,url,created_by) values ($1,$2,$3,$4,$5,$6)
     returning ${attachmentColumns}`,[by.company,card.board,card.id,said,link,by.person]);
    attachment=attachmentOf(row);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.attachment_added',after:{attachment}});
   }
   if(cover) await coverSet(db,by,card,{attachment:attachment.id,colour:null,size:card.cover_size});
   return {...await cardRead(db,card.id),attachment:attachment.id};
  }),
  /** An attachment renamed (a link's display text changed). @param {Asker} by @param {string} id @param {{name?:unknown}} body */
  renameAttachment:(by,id,body)=>inCompany(by,async db=>{
   const {card,attachment}=await lockedAttachment(db,by,id);
   const name=attachmentName(body.name);
   if(name!==attachment.name) {
    await db.query('update plan_board.attachments set name=$2 where id=$1',[attachment.id,name]);
    await recordActivity(db,by,{...aboutCard(card),kind:'card.attachment_renamed',before:{attachment:attachment.id,name:attachment.name},after:{attachment:attachment.id,name}});
   }
   return cardRead(db,card.id);
  }),
  /**
   * An attachment deleted from its card, and the card's cover with it when it was the cover; its file is listed for
   * gtmworks's worker to delete from storage. @param {Asker} by @param {string} id
   */
  deleteAttachment:(by,id)=>inCompany(by,async db=>{
   const {card,attachment}=await lockedAttachment(db,by,id);
   await attachmentOff(db,by,card,attachment);
   return cardRead(db,card.id);
  }),
  /**
   * A card's cover (story 46): one of its image attachments, a colour or a photo of the install's photo library, and its
   * size, half or full; null takes it off. A size alone changes the size of the cover the card has. A photo is the one
   * the gate read from the library for the request (contract.mjs photoHeaders), never one a page wrote. An activity
   * entry, with the cover before and after.
   * @param {Asker} by @param {string} cardId @param {{attachment?:unknown,colour?:unknown,photo?:unknown,size?:unknown}|null} body
   */
  setCover:(by,cardId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(body===null) { await coverSet(db,by,card,null); return cardRead(db,card.id); }
   if(body.size!==undefined&&body.size!=='half'&&body.size!=='full') throw new Refused(400,'sizeInvalid');
   const size=/** @type {string} */(body.size??card.cover_size);
   if([body.attachment,body.colour,body.photo].filter(one=>one!==undefined).length>1) throw new Refused(400,'oneChange');
   if(body.photo!==undefined) {
    const photo=photoOf(body.photo);
    if(!photo) throw new Refused(400,'photoInvalid');
    await coverSet(db,by,card,{attachment:null,colour:null,photo,size});
   } else if(body.attachment!==undefined) {
    if(typeof body.attachment!=='string'||!uuid.test(body.attachment)) throw new Refused(400,'attachmentInvalid');
    const [image]=await db.query('select id,type from plan_board.attachments where id=$1 and card_id=$2',[body.attachment.toLowerCase(),card.id]);
    if(!image) throw new Refused(400,'attachmentInvalid');
    if(!imageTypes.includes(image.type)) throw new Refused(400,'notImage');
    await coverSet(db,by,card,{attachment:image.id,colour:null,size});
   } else if(body.colour!==undefined) {
    if(!coverColours.includes(/** @type {any} */(body.colour))) throw new Refused(400,'colourInvalid');
    await coverSet(db,by,card,{attachment:null,colour:/** @type {string} */(body.colour),size});
   } else {
    if(body.size===undefined) throw new Refused(400,'oneChange');
    if(!card.cover_attachment&&!card.cover_colour&&!card.cover_photo) throw new Refused(400,'noCover');
    await coverSet(db,by,card,{attachment:card.cover_attachment,colour:card.cover_colour,photo:card.cover_photo,size});
   }
   return cardRead(db,card.id);
  }),

  /**
   * Who may read a file (#1375): an attachment's file, and one an Agent's comment handed (#1384), whoever opens its card
   * (#1674: an archived card's, whoever opens its archive alone); a board's background, whoever reads it; a person's uploaded sticker, that person,
   * and whoever reads a board where it is placed on a card. Its name, type and size, and `send`: the file the gate sends
   * from the Company's folder, its own or, while a copy is not written yet, its source's (#1655, #1774, #1788), as a
   * description image's is (#1719). The missing page for anyone else.
   * @param {Asker} by @param {string} file the file's id in storage
   */
  fileOf:(by,file)=>inCompany(by,async db=>{
   const id=idOf(file);
   const [attached]=await db.query('select card_id as card,name,type,size from plan_board.attachments where file=$1 and company_id=$2',[id,by.company]);
   if(attached) {
    // Read as its card is opened (#1674): an archived card's by whoever opens its archive alone.
    await readCardFile(db,by,attached.card);
    // A copy is read from where its source is until the worker has written it, so a copied attachment is there at once.
    const [waiting]=await db.query('select coalesce(w.source,w.file) as send from public.plan_board_file_writes w where w.company_id=$1 and w.file=$2',[by.company,id]);
    return {name:attached.name,type:attached.type,size:Number(attached.size),send:waiting?.send??id};
   }
   // A file an Agent handed with its comment (#1384), read by whoever reads its board, as an attachment is.
   const [handed]=await db.query(`select c.card_id as card,f.name,f.type,f.size from plan_board.comment_files f join plan_board.comments c on c.id=f.comment_id
    where f.file=$1 and f.company_id=$2`,[id,by.company]);
   if(handed) { await readCardFile(db,by,handed.card); return {name:handed.name,type:handed.type,size:Number(handed.size)}; }
   // A board's uploaded background (#1382): read by whoever reads the board. A copy of it is not written yet (#1774): its
   // source is sent meanwhile, as a copied description image reads from its own (#1719).
   const [ground]=await db.query('select id,name,background_type as type from plan_board.boards where background_file=$1 and company_id=$2',[id,by.company]);
   if(ground) {
    await readBoard(db,by,ground.id);
    const [waiting]=await db.query('select coalesce(w.source,w.file) as send from public.plan_board_file_writes w where w.company_id=$1 and w.file=$2',[by.company,id]);
    return {name:`background.${ground.type.slice(6)}`,type:ground.type,size:null,send:waiting?.send??id};
   }
   const [upload]=await db.query('select id,person_id as person,type from plan_board.sticker_uploads where file=$1 and company_id=$2',[id,by.company]);
   if(!upload) throw notFound();
   const named={name:`sticker.${upload.type.slice(6)}`,type:upload.type,size:null};
   if(by.person&&upload.person===by.person) return named;
   for(const {board} of await db.query('select distinct board_id as board from plan_board.card_stickers where upload=$1',[upload.id])) {
    if((await accessOf(db,by,board)).reads) return named;
   }
   throw notFound();
  }),
});
