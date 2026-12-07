import { uuid } from '../contract.mjs';
import { imageTypes } from '../files.mjs';
import { Refused } from '../refused.mjs';
import { lockedCard, readBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { takeFile } from './copies.mjs';
import { aboutCard } from './rows.mjs';

// The images of a Plan card's description (#1373, #1701), read by whoever reads the board. Each is kept in the install's
// storage under the Company as an attachment is (#1719, contract.mjs fileHeaders), at its row's id; the row keeps its
// name, type and size, and who put it there.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./copies.mjs').Stored} Stored */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** A file's name as its sender gave it: its folders and control characters dropped, at most 255 characters, or `image`. @param {unknown} value */
function fileName(value) {
 const name=(typeof value==='string'?value:'').replace(/^.*[\\/]/,'').replace(/[\u0000-\u001f\u007f]/g,'').trim();
 return name?[...name].slice(0,255).join(''):'image';
}

/** @param {StoreFrame} frame */
export const descriptionFilesStore=({inCompany})=>({

  /**
   * An image put on a Plan card from its description's editor (#1373): pasted, dropped or chosen, the file the gate
   * stored for the request (#1719), a PNG, JPEG, GIF or WebP as the gate read it from its own bytes, up to 10 MiB. It is
   * the card's file, an activity entry, and the description names it by its address, `files/<id>`.
   * @param {Asker} by @param {string} cardId @param {{name?:unknown,stored:Stored}} file
   */
  addFile:(by,cardId,{name,stored})=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(!stored.size) throw new Refused(400,'fileEmpty');
   if(!imageTypes.includes(stored.type)) throw new Refused(415,'imageOnly');
   await takeFile(db,by.company,stored);
   const [file]=await db.query(`insert into plan_board.files(id,company_id,board_id,card_id,name,type,size,added_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
    returning id,name,type,size`,[stored.id,by.company,card.board,card.id,fileName(name),stored.type,stored.size,by.person]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.file_added',after:{file:file.id,name:file.name,type:file.type,size:file.size}});
   return {...file,address:`files/${file.id}`};
  }),
  /**
   * A file of a Plan card, for anyone who reads its board (a visitor a public board's), or null: its name and type, and
   * where it is read from (#1719). `send`, the file in the Company's folder the gate sends: its own, or while its copy
   * is not written yet, the one it is copied from; or `bytes`, while an image carried from before (or the one it is copied
   * from) is not written yet.
   * @param {Asker} by @param {string} id
   * @returns {Promise<{name:string,type:string,send:string}|{name:string,type:string,bytes:Buffer}|null>}
   */
  async file(by,id) {
   if(!uuid.test(id)) return null;
   try {
    return await inCompany(by,async db=>{
     const [found]=await db.query('select board_id as board,name,type from plan_board.files where id=$1 and company_id=$2',[id.toLowerCase(),by.company]);
     if(!found) return null;
     await readBoard(db,by,found.board);
     // Its own write, or its source's while it is a copy: bytes while one waits with them, else the file to send.
     const [waiting]=await db.query(`select coalesce(w.source,w.file) as send,coalesce(w.bytes,s.bytes) as bytes from public.plan_board_file_writes w
      left join public.plan_board_file_writes s on s.company_id=w.company_id and s.file=w.source where w.company_id=$1 and w.file=$2`,[by.company,id.toLowerCase()]);
     if(waiting?.bytes) return {name:found.name,type:found.type,bytes:waiting.bytes};
     return {name:found.name,type:found.type,send:waiting?.send??id.toLowerCase()};
    },{snapshot:true});
   } catch(error) { if(error instanceof Refused&&error.status===404) return null; throw error; }
  },
});
