import { uuid } from '../contract.mjs';
import { bodyOf, id, largestComment } from './requests.mjs';

// The routes of a Plan card's comments, its history and watching it (#1376, #1701).
/** @typedef {import('./requests.mjs').Route} Route */
/** The cursor a card's history gives for its older comments (#1718), as the store writes it: its time, its place among a copy's comments (#1788) and its id. */
const cursorPattern=new RegExp(`^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{6}Z)\\|(\\d{1,9})\\|(${uuid.source.slice(1,-1)})$`,'i');
/** The comments older than a cursor a card's history read asks for, or the first page when it is no cursor. @param {string|null} value */
const beforeOf=value=>{
 const found=cursorPattern.exec(value??'');
 if(!found) return undefined;
 const at=found[1], read=new Date(at);
 // The store writes the comment's time in UTC: one that does not read back as its own day is no cursor (24:00, a 30 February).
 return Number.isNaN(read.getTime())||read.toISOString().slice(0,19)!==at.slice(0,19)?undefined:{at,order:Number(found[2]),id:found[3].toLowerCase()};
};
/** @type {Route[]} */
export const commentsRoutes=[
 // A Plan card's comments and history, and watching a card (#1376). Watching is the person's own, so a Viewer
 // watches too; who may comment is the store's to say.
 ['GET',new RegExp(`^/api/cards/${id}/history$`,'i'),async(store,by,[card],request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  return [200,await store.history(by,card,{before:beforeOf(asked.get('before'))})];
 }],
 ['POST',new RegExp(`^/api/cards/${id}/comments$`,'i'),async(store,by,[card],request)=>[201,await store.addComment(by,card,await bodyOf(request,largestComment))]],
 ['PATCH',new RegExp(`^/api/comments/${id}$`,'i'),async(store,by,[comment],request)=>[200,await store.editComment(by,comment,await bodyOf(request,largestComment))]],
 ['DELETE',new RegExp(`^/api/comments/${id}$`,'i'),async(store,by,[comment])=>[200,await store.deleteComment(by,comment)]],
 ['PUT',new RegExp(`^/api/comments/${id}/reactions$`,'i'),async(store,by,[comment],request)=>[200,await store.react(by,comment,await bodyOf(request))]],
 ['PUT',new RegExp(`^/api/cards/${id}/watch$`,'i'),async(store,by,[card],request)=>[200,await store.watchCard(by,card,await bodyOf(request))],true],
];
