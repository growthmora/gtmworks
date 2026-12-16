import { id } from './requests.mjs';

// Whether the person may dictate into a box of a board (#3421, store/dictation.mjs): asked by gtmworks's gate before it
// reads a recording (lib/plan-board-dictation.mjs). 204 when they may.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const dictationRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/writes$`,'i'),async(store,by,[board],request)=>{
  const box=new URL(request.url??'/','http://addon').searchParams.get('box');
  await store.mayDictate(by,board,box);
  return [204,null];
 }],
];
