import { Refused } from '../refused.mjs';
import { bodyOf, id } from './requests.mjs';
import { mostUnmarked } from '../store/notifications.mjs';

// The routes of a person's notifications (#1377); the browsers they allowed to show them are gtmworks's own (#4439,
// lib/push-devices.mjs). Each is the person's own,
// so a Company Viewer reads and marks theirs too (the last element, true); a visitor has none.
/** @typedef {import('./requests.mjs').Route} Route */
/** The query of the bell's read: a page before an id, only the unread, one filter. @param {import('node:http').IncomingMessage} request */
const pageAsked=request=>{
 const query=new URL(request.url??'/','http://plan-board').searchParams;
 const before=query.get('before');
 if(before!==null&&!/^\d{1,18}$/.test(before)) throw new Refused(400,'beforeInvalid');
 return {before:before===null?undefined:Number(before),unread:query.get('unread')==='1',filter:query.get('filter')||null,counted:query.get('cards')==='1'};
};
/** The Undo's body: as many ids as the store marks back in one write, each up to 18 digits and its comma, past the 64 KiB of
 * any other write (#3732's review). */
const largestUndo=mostUnmarked*19+1024;
/** @type {Route[]} */
export const notificationsRoutes=[
 ['GET',/^\/api\/notifications$/,async(store,by,_,request)=>[200,await store.notifications(by,pageAsked(request))]],
 ['PUT',/^\/api\/notifications\/(\d{1,18})$/,async(store,by,[note],request)=>[200,await store.markNote(by,note,await bodyOf(request))],true],
 ['POST',/^\/api\/notifications\/read$/,async(store,by,_,request)=>[200,await store.markAllNotes(by,await bodyOf(request))],true],
 // A board's own, of none of its cards: an address of its own, as an Add-on from before it would mark everything read.
 ['POST',new RegExp(`^/api/boards/${id}/notifications/read$`,'i'),async(store,by,[board],request)=>{ await bodyOf(request); return [200,await store.markAllNotes(by,{board})]; },true],
 // The Undo of a mark of all read: the ids it answered, unread again in one write (#3732).
 ['POST',/^\/api\/notifications\/unread$/,async(store,by,_,request)=>[200,await store.unmarkNotes(by,await bodyOf(request,largestUndo))],true],
];
