import { id } from './requests.mjs';

// The route of a board's activity (#1381, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const activityRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/activity$`,'i'),async(store,by,[board],request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  const before=Number(asked.get('before'));
  return [200,await store.activity(by,board,{before:Number.isSafeInteger(before)&&before>0?before:undefined,only:asked.get('only')==='comments'?'comments':undefined})];
 }],
];
