import { bodyOf, cursorOf, id, largestComment } from './requests.mjs';

// The routes of a Plan card's comments, its history and watching it (#1376, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** The comments older than a cursor a card's history read asks for (its time, its place among a copy's comments (#1788) and its id), or the first page when it is no cursor. @param {string|null} value */
const beforeOf=value=>{
 const found=cursorOf(value,'(\\d{1,9})\\|');
 return found?{at:found.at,order:Number(found.more[0]),id:found.id}:undefined;
};
/** @type {Route[]} */
export const commentsRoutes=[
 // A Plan card's comments and history, and watching a card (#1376). Watching is the person's own, so a Viewer
 // watches too; who may comment is the store's to say.
 ['GET',new RegExp(`^/api/cards/${id}/history$`,'i'),async(store,by,[card],request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  const entries=/^\d{1,15}$/.test(asked.get('entries')??'')?Number(asked.get('entries')):undefined;
  return [200,await store.history(by,card,{before:beforeOf(asked.get('before')),entries})];
 }],
 ['POST',new RegExp(`^/api/cards/${id}/comments$`,'i'),async(store,by,[card],request)=>[201,await store.addComment(by,card,await bodyOf(request,largestComment))]],
 ['PATCH',new RegExp(`^/api/comments/${id}$`,'i'),async(store,by,[comment],request)=>[200,await store.editComment(by,comment,await bodyOf(request,largestComment))]],
 ['DELETE',new RegExp(`^/api/comments/${id}$`,'i'),async(store,by,[comment])=>[200,await store.deleteComment(by,comment)]],
 ['PUT',new RegExp(`^/api/comments/${id}/reactions$`,'i'),async(store,by,[comment],request)=>[200,await store.react(by,comment,await bodyOf(request))]],
 ['PUT',new RegExp(`^/api/cards/${id}/watch$`,'i'),async(store,by,[card],request)=>[200,await store.watchCard(by,card,await bodyOf(request))],true],
];
