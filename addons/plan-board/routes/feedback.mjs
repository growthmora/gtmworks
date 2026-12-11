import { bodyOf, id } from './requests.mjs';

// The routes of the Automation panel's feedback (#2595): sent by a board's Admin, read by the Company's Administrators.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const feedbackRoutes=[
 ['POST',new RegExp(`^/api/boards/${id}/automation-feedback$`,'i'),async(store,by,[board],request)=>[201,await store.sendFeedback(by,board,await bodyOf(request))]],
 ['GET',/^\/api\/automation-feedback$/,async(store,by,_,request)=>{
  const before=new URL(request.url??'/','http://plan-board').searchParams.get('before');
  return [200,await store.feedbackKept(by,{before:before})];
 }],
];
