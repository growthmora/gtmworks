import { gateHeaders, mailDomain, uuid } from '../contract.mjs';
import { wordsOf } from '../pages.mjs';
import { Refused } from '../refused.mjs';
import { bodyOf } from './requests.mjs';

// The routes of the Plan board's email (#1396): a person's choice of email notifications, and their own address for
// emailing Plan cards into a board, its list and place, a new address, and the address sent to their own email. Each is
// the person's own, so a Company Viewer reads and sets their email notifications too (the last element, true). An address
// is offered only while the install receives email (the gate's receiving domain), and email notifications only while it
// sends it (the store's `sending`).
/** @typedef {import('./requests.mjs').Route} Route */
/** @typedef {(to:string,mail:{subject:string,text:string,language:'en'|'ar'})=>Promise<void>} Mail */

const boardPath=uuid.source.slice(1,-1);
/** The domain the install receives email at, as the gate passed it; refused while it receives none. @param {import('node:http').IncomingMessage} request */
function receivingOf(request) {
 const domain=String(request.headers[gateHeaders.receiving]??'').toLowerCase();
 if(!mailDomain.test(domain)) throw new Refused(404,'noReceiving');
 return domain;
}
/** A board address as the page shows it. @param {{token:string,list:string|null,position:string}} row @param {string} domain */
const addressOf=({token,...rest},domain)=>({address:`${token}@${domain}`,...rest});

/**
 * The routes, sending with `mail` the board's address to its person (undefined while the install sends no email).
 * @param {Mail|undefined} mail @returns {Route[]}
 */
export const emailRoutes=mail=>[
 ['GET',/^\/api\/email$/,async(store,by)=>[200,await store.emailSettings(by)],true],
 ['PUT',/^\/api\/email$/,async(store,by,_,request)=>[200,await store.setEmailSettings(by,await bodyOf(request))],true],
 ['GET',new RegExp(`^/api/boards/(${boardPath})/email$`,'i'),async(store,by,[board],request)=>{
  const domain=receivingOf(request);
  return [200,addressOf(await store.boardEmail(by,board),domain)];
 }],
 // Its list and place, or a new address (`renew`), which the old one no longer reaches.
 ['PUT',new RegExp(`^/api/boards/(${boardPath})/email$`,'i'),async(store,by,[board],request)=>{
  const domain=receivingOf(request);
  const body=/** @type {{list?:unknown,position?:unknown,renew?:unknown}} */(await bodyOf(request));
  if(body.renew!==undefined&&typeof body.renew!=='boolean') throw new Refused(400,'renewInvalid');
  return [200,addressOf(await store.boardEmail(by,board,{list:body.list,position:body.position,renew:body.renew===true}),domain)];
 }],
 // The address sent to the person's own email, in their language, while the install sends email.
 ['POST',new RegExp(`^/api/boards/(${boardPath})/email/send$`,'i'),async(store,by,[board],request)=>{
  const domain=receivingOf(request);
  if(!mail) throw new Refused(404,'noEmail');
  const {address}=addressOf(await store.boardEmail(by,board),domain);
  const own=await store.ownEmail(by,board);
  const t=wordsOf(own.language);
  await mail(own.email,{subject:t('boardEmailSubject'),text:t('boardEmailText',own.board,address),language:own.language});
  return [200,{sent:true}];
 }],
];
