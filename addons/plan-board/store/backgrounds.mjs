import { photoOf } from '../contract.mjs';
import { imageTypes } from '../files.mjs';
import { Refused } from '../refused.mjs';
import { boardFor } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { listDropped, takeFile } from './copies.mjs';

// A board's background (#1382, spec #1365 story 19): a colour or a gradient of gtmworks's palette, an image a Member
// uploaded, or a photo of the install's photo library. The image's bytes are in the install's storage under the Company,
// which gtmworks's gate keeps (contract.mjs fileHeaders); a photo is kept as the gate read it from the library with the
// install owner's key (contract.mjs photoHeaders), with whom it is by, which the board shows as its attribution. Its
// Members and Admins change it; each change is an activity entry that reaches everyone on the board.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {import('./copies.mjs').Stored} Stored */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The colours a background may be, a list's (DESIGN.md), and its gradients, as the database checks them (0014_backgrounds.sql). */
export const backgroundColours=Object.freeze(['green','amber','red','violet','blue','sky','teal','rose','indigo','slate','dawn','ocean','meadow','dusk']);
/**
 * A board's background as the page draws it: null for none, else `{colour}`, `{image}` (its file's id, read at
 * api/files/<id>) or `{photo}` (as photoOf keeps it).
 * @typedef {null|{colour:string}|{image:string}|{photo:NonNullable<ReturnType<typeof photoOf>>}} Background
 */
/** @param {{colour:string|null,file:string|null,photo:unknown}} row @returns {Background} */
export const backgroundOf=row=>row.colour?{colour:row.colour}:row.file?{image:row.file}:row.photo?photoOf(row.photo)&&{photo:/** @type {any} */(photoOf(row.photo))}:null;
/** A board's background, read. @param {Connection} db @param {string} board @returns {Promise<Background>} */
export async function backgroundRead(db,board) {
 const [row]=await db.query('select background_colour as colour,background_file as file,background_photo as photo from plan_board.boards where id=$1',[board]);
 return row?backgroundOf(row):null;
}
/**
 * What an activity entry says of a background: its colour, that it is an uploaded image, or the photo's id and whom it
 * is by. @param {Background} background
 */
const said=background=>background===null?null:'colour' in background?{colour:background.colour}:'image' in background?{image:background.image}
 :{photo:background.photo.id,by:background.photo.by};

/** @param {StoreFrame} frame */
export const backgroundsStore=({inCompany})=>({
  /**
   * A board's background set (story 19) by one of its Members or Admins: `{colour}`, a file the gate stored for the
   * request (`stored`, a raster image), a photo the gate read from the library (`photo`), or null for none. The file it
   * had before, if any, is listed for gtmworks's worker to delete from storage; the same background writes nothing. An
   * activity entry with the background before and after.
   * @param {Asker} by @param {string} boardId
   * @param {{colour?:unknown,stored?:Stored|null,photo?:unknown}|null} asked
   */
  setBackground:(by,boardId,asked)=>inCompany(by,async db=>{
   const access=await boardFor(db,by,boardId,'member');
   const [was]=await db.query('select background_colour as colour,background_file as file,background_photo as photo from plan_board.boards where id=$1',[access.id]);
   const before=backgroundOf(was);
   /** @type {{colour:string|null,file:string|null,type:string|null,photo:object|null}} */
   const next={colour:null,file:null,type:null,photo:null};
   if(asked?.stored) {
    // A board an Administrator asked to delete takes no new file: it is about to go (#1367).
    const erasing=await db.query(`select 1 from plan_board.boards b join public.addon_erasures e on e.company_id=b.company_id
     and e.addon='plan-board' and e.erased_at is null and b.made_at<=e.requested_at where b.id=$1`,[access.id]);
    if(erasing.length) throw new Refused(409,'erasing');
    await takeFile(db,by.company,asked.stored);
    if(!imageTypes.includes(asked.stored.type)) throw new Refused(400,'notImage');
    Object.assign(next,{file:asked.stored.id,type:asked.stored.type});
   } else if(asked&&asked.photo!==undefined) {
    const photo=photoOf(asked.photo);
    if(!photo) throw new Refused(400,'photoInvalid');
    next.photo=photo;
   } else if(asked) {
    if(typeof asked.colour!=='string'||!backgroundColours.includes(asked.colour)) throw new Refused(400,'colourInvalid');
    next.colour=asked.colour;
   }
   const after=backgroundOf(next);
   if(JSON.stringify(before)===JSON.stringify(after)) return {id:access.id,background:before};
   await db.query('update plan_board.boards set background_colour=$2,background_file=$3,background_type=$4,background_photo=$5 where id=$1',
    [access.id,next.colour,next.file,next.type,next.photo&&JSON.stringify(next.photo)]);
   if(was.file&&was.file!==next.file) await listDropped(db,by.company,[was.file]);
   // The entry carries the whole background after, so every open page of the board draws it as it comes.
   await recordActivity(db,by,{board:access.id,kind:'board.background',before:{background:said(before)},after:{background:after}});
   return {id:access.id,background:after};
  }),
});
