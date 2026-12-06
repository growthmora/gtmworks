import { Refused } from '../refused.mjs';
import { storedOf } from './attachments.mjs';
import { bodyOf, id, largestComment } from './requests.mjs';

// The routes of an Agent mentioned on a Plan card (#1384, store/agent.mjs). One a person's page reads: the Agents they may
// mention. And the routes of an Agent's three tools in its Run, which gtmworks's route for the tools alone reaches, as the
// Agent acting for the Member who mentioned it (contract.mjs, gateHeaders.agent): its card, its board, and a comment on
// its card with the files it hands. app.mjs answers an Agent's request with `agentTools` alone, and a person's with none of
// them: its name does not end in `Routes`, so areas.mjs never adds it to a person's. An Agent reaches no other route of
// the Add-on, so it moves, changes, archives and joins no card.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const mentionableAgentsRoutes=[
 ['GET',/^\/api\/me\/agents$/,async(store,by)=>[200,await store.agentsFor(by)],true],
];
/** The board an Agent's request names, if any, from its query. @param {import('node:http').IncomingMessage} request */
const boardAsked=request=>new URL(request.url??'/','http://plan-board').searchParams.get('board')??undefined;
/** @type {Route[]} */
export const agentTools=[
 ['GET',/^\/api\/agent\/card$/,async(store,by,_ids,request)=>[200,await store.agentCard(by,{board:boardAsked(request)})]],
 // The board, as the Member it acts for reads it, through the board's own read.
 ['GET',/^\/api\/agent\/board$/,async(store,by,_ids,request)=>{
  const mention=await store.agentMention(by,{board:boardAsked(request)});
  return [200,await store.contents(by,mention.board)];
 }],
 ['POST',/^\/api\/agent\/comments$/,async(store,by,_ids,request)=>[201,await store.agentComment(by,await bodyOf(request,largestComment))]],
 ['POST',new RegExp(`^/api/agent/comments/${id}/files$`,'i'),async(store,by,[comment],request)=>{
  const file=storedOf(request);
  if(!file) { request.resume(); throw new Refused(400,'noFile'); }
  return [201,await store.agentCommentFile(by,comment,{stored:file.stored,name:file.name})];
 }],
];
