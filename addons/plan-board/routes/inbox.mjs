import { Refused } from '../refused.mjs';
import { bodyOf } from './requests.mjs';
import { receivingOf } from './email.mjs';

// The routes of the Inbox's "More" menu (#2596): the person's own address for mailing cards into their Drawer, and their
// Drawer's archived cards. A card is sent back from the archive by the route every Plan card has (routes/cards.mjs, `archived`).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const inboxRoutes=[
 // The address at the install's receiving domain; refused while the install receives no email.
 ['GET',/^\/api\/me\/inbox\/email$/,async(store,by,_,request)=>{
  const domain=receivingOf(request);
  return [200,{address:`${(await store.inboxEmail(by)).token}@${domain}`}];
 }],
 // A new address (`renew`), which the old one no longer reaches.
 ['PUT',/^\/api\/me\/inbox\/email$/,async(store,by,_,request)=>{
  const domain=receivingOf(request);
  const body=await bodyOf(request);
  if(body.renew!==undefined&&typeof body.renew!=='boolean') throw new Refused(400,'renewInvalid');
  return [200,{address:`${(await store.inboxEmail(by,{renew:body.renew===true})).token}@${domain}`}];
 }],
 ['GET',/^\/api\/me\/inbox\/archived$/,async(store,by)=>[200,await store.inboxArchived(by)]],
];
