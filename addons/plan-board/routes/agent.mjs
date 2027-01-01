import { Refused } from '../refused.mjs';
import { storedOf } from './attachments.mjs';
import { boardAsked, bodyOf, id, largestCardBody, largestComment } from './requests.mjs';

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

/**
 * A member Agent's own routes (#3421, ADR 0068): the boards it is on, a card as its tool reads it, and a card made and a
 * file attached once for the key its tool names. Its other acts are a board Member's own routes (`memberAgentReaches`).
 * @type {Route[]}
 */
export const memberAgentTools=[
 ['GET',/^\/api\/agent\/boards$/,async(store,by)=>[200,await store.agentBoards(by)]],
 ['GET',new RegExp(`^/api/agent/cards/${id}$`,'i'),async(store,by,[card])=>[200,await store.agentCardRead(by,card)]],
 ['POST',new RegExp(`^/api/agent/lists/${id}/cards$`,'i'),async(store,by,[list],request)=>{
  const made=await store.agentAddCard(by,list,await bodyOf(request,largestCardBody));
  return [made.repeated?200:201,made];
 }],
 ['POST',new RegExp(`^/api/agent/cards/${id}/move$`,'i'),async(store,by,[card],request)=>[200,await store.agentMove(by,card,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/agent/cards/${id}/attachments$`,'i'),async(store,by,[card],request)=>{
  const file=storedOf(request);
  if(!file) { request.resume(); throw new Refused(400,'noFile'); }
  const made=await store.agentAttach(by,card,{stored:file.stored,name:file.name,key:request.headers['x-plan-board-key']});
  return [made.repeated?200:201,made];
 }],
];
/** Any id, to say which of a board Member's routes a member Agent reaches by a path each matches. */
const anId='00000000-0000-4000-8000-000000000000';
/**
 * A board Member's routes a member Agent reaches, by their method and a path each matches (#3421, spec #3414 "Tools"):
 * its board's read; a card changed (name, description, dates, archive and restore, a move), its members, labels, Custom
 * Fields and cover; a checklist and its items added, ticked and removed; a comment; the channels of its Content section (#5840); its content submitted for review (#5555), put on hold and
 * taken off it; and it said to be another channel of a card, or no more (#5556). Who may do each is the store's to say
 * from its member row and Board role, as for a person: an Observer Agent is refused every change. Nothing that changes a
 * board's settings, members or rules is among them.
 */
export const memberAgentReaches=Object.freeze([
 ['GET',`/api/boards/${anId}`],
 ['PATCH',`/api/cards/${anId}`],
 ['POST',`/api/cards/${anId}/members`],['DELETE',`/api/cards/${anId}/members/${anId}`],
 ['POST',`/api/cards/${anId}/labels`],['DELETE',`/api/cards/${anId}/labels/${anId}`],
 ['PUT',`/api/cards/${anId}/fields/${anId}`],
 ['PUT',`/api/cards/${anId}/cover`],['DELETE',`/api/cards/${anId}/cover`],
 ['POST',`/api/cards/${anId}/checklists`],['POST',`/api/checklists/${anId}/items`],['PATCH',`/api/items/${anId}`],['DELETE',`/api/items/${anId}`],
 ['POST',`/api/cards/${anId}/comments`],
 ['POST',`/api/cards/${anId}/content`],['PUT',`/api/cards/${anId}/content/hold`],['DELETE',`/api/cards/${anId}/content/hold`],
 ['PUT',`/api/cards/${anId}/piece`],['DELETE',`/api/cards/${anId}/piece`],
 ['POST',`/api/cards/${anId}/content/channels`],['PATCH',`/api/cards/${anId}/content/channels/${anId}`],
]);
