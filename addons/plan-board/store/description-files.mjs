import { uuid } from '../contract.mjs';
import { imageType, largestFile } from '../files.mjs';
import { Refused } from '../refused.mjs';
import { lockedCard, readBoard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { aboutCard } from './rows.mjs';

// The images of a Plan card's description (#1373, #1701), kept in the Add-on's schema and read by whoever reads the board.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** A file's name as its sender gave it: its folders and control characters dropped, at most 255 characters, or `image`. @param {unknown} value */
function fileName(value) {
 const name=(typeof value==='string'?value:'').replace(/^.*[\\/]/,'').replace(/[\u0000-\u001f\u007f]/g,'').trim();
 return name?[...name].slice(0,255).join(''):'image';
}

/** @param {StoreFrame} frame */
export const descriptionFilesStore=({inCompany})=>({

  /**
   * An image put on a Plan card from its description's editor (#1373): pasted, dropped or chosen, a PNG, JPEG, GIF or WebP
   * read from its own bytes, up to 10 MiB. It is the card's file, an activity entry, and the description names it by its
   * address, `files/<id>`. @param {Asker} by @param {string} cardId @param {{name?:unknown,bytes:Buffer}} file
   */
  addFile:(by,cardId,{name,bytes})=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(!bytes.length) throw new Refused(400,'fileEmpty');
   if(bytes.length>largestFile) throw new Refused(413,'fileTooLarge');
   const type=imageType(bytes);
   if(!type) throw new Refused(415,'imageOnly');
   const [file]=await db.query(`insert into plan_board.files(company_id,board_id,card_id,name,type,size,bytes,added_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
    returning id,name,type,size`,[by.company,card.board,card.id,fileName(name),type,bytes.length,bytes,by.person]);
   await recordActivity(db,by,{...aboutCard(card),kind:'card.file_added',after:{file:file.id,name:file.name,type,size:file.size}});
   return {...file,address:`files/${file.id}`};
  }),
  /**
   * A file of a Plan card, for anyone who reads its board (a visitor a public board's), or null: its name, its type and
   * its bytes. @param {Asker} by @param {string} id
   */
  async file(by,id) {
   if(!uuid.test(id)) return null;
   try {
    return await inCompany(by,async db=>{
     const [found]=await db.query('select board_id as board from plan_board.files where id=$1 and company_id=$2',[id.toLowerCase(),by.company]);
     if(!found) return null;
     await readBoard(db,by,found.board);
     const [file]=await db.query('select name,type,bytes from plan_board.files where id=$1',[id.toLowerCase()]);
     return file??null;
    },{snapshot:true});
   } catch(error) { if(error instanceof Refused&&error.status===404) return null; throw error; }
  },
});
