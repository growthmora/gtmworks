import { storedOf } from './attachments.mjs';
import { bodyOf, id } from './requests.mjs';

// The routes of stickers (#1375, #1701): a person's uploads, and those placed on a Plan card.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const stickersRoutes=[
 ['POST',new RegExp(`^/api/cards/${id}/stickers$`,'i'),async(store,by,[card],request)=>[201,await store.placeSticker(by,card,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/stickers/${id}$`,'i'),async(store,by,[sticker],request)=>[200,await store.moveSticker(by,sticker,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/stickers/${id}$`,'i'),async(store,by,[sticker])=>[200,await store.removeSticker(by,sticker)]],
 // The stickers a person uploaded: theirs alone. A Viewer places no sticker, so uploads none.
 ['GET',/^\/api\/me\/stickers$/,async(store,by)=>[200,await store.myStickers(by)]],
 ['POST',/^\/api\/me\/stickers$/,async(store,by,_,request)=>[201,await store.uploadSticker(by,storedOf(request)?.stored??null)]],
 ['DELETE',new RegExp(`^/api/me/stickers/${id}$`,'i'),async(store,by,[sticker])=>[200,await store.deleteSticker(by,sticker)]],
];
