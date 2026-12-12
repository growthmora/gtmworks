import { Refused } from '../refused.mjs';
import { fileAnswer, storedOf } from './attachments.mjs';
import { bodyOf, id } from './requests.mjs';

// The AI acts on a Plan card (#1385, store/acts.mjs): the routes a person's page asks an act, reads their own acts and
// adds or dismisses what the main Agent suggested; and the routes of the main Agent's tools in an act's Run, which
// gtmworks's route for the tools alone reaches, as the Agent acting for the person who asked (contract.mjs,
// gateHeaders.act). app.mjs answers such a request with `actTools` alone, and a person's with none of them: its name does
// not end in `Routes`, so areas.mjs never adds it to a person's. The Agent reaches no other route of the Add-on: it reads
// and suggests, and changes no card.
/** @typedef {import('./requests.mjs').Route} Route */

/** An image answered as a stored file: the gate sends it from the Company's folder (contract.mjs, fileHeaders.send). */
const imageAnswer=(/** @type {{file:string,type:string,name:string}} */ image)=>/** @type {[number,Buffer,Record<string,string>]} */(
 [200,Buffer.alloc(0),fileAnswer({name:image.name,type:image.type},image.file,false)]);

/** @type {Route[]} */
export const actsRoutes=[
 ['POST',new RegExp(`^/api/cards/${id}/acts$`,'i'),async(store,by,[card],request)=>[201,await store.askAct(by,card,await bodyOf(request))]],
 // A card made from an image: the image comes as the file the gate stored for the request.
 ['POST',new RegExp(`^/api/lists/${id}/acts$`,'i'),async(store,by,[list],request)=>{
  const file=storedOf(request);
  if(!file) { request.resume(); throw new Refused(400,'noFile'); }
  return [201,await store.askCardFromImage(by,list,{stored:file.stored})];
 }],
 // A board the person describes, proposed by the main Agent (#2451): asked, and the newest one undecided read.
 ['POST',/^\/api\/board-acts$/,async(store,by,_ids,request)=>[201,await store.askBoardAct(by,await bodyOf(request))]],
 ['GET',/^\/api\/board-acts$/,async(store,by)=>[200,await store.boardAct(by)]],
 ['GET',new RegExp(`^/api/boards/${id}/acts$`,'i'),async(store,by,[board])=>[200,await store.actsOn(by,board)]],
 ['GET',new RegExp(`^/api/acts/${id}/suggested$`,'i'),async(store,by,[act])=>imageAnswer(await store.actImage(by,act,'suggested'))],
 ['GET',new RegExp(`^/api/acts/${id}/sent$`,'i'),async(store,by,[act])=>imageAnswer(await store.actImage(by,act,'sent'))],
 ['POST',new RegExp(`^/api/acts/${id}/add$`,'i'),async(store,by,[act],request)=>{ request.resume(); return [200,await store.addAct(by,act)]; }],
 // Dismissing changes nothing on the board, so a Viewer may dismiss what was offered them as well.
 ['POST',new RegExp(`^/api/acts/${id}/dismiss$`,'i'),async(store,by,[act],request)=>{ request.resume(); return [200,await store.dismissAct(by,act)]; },true],
];

/** The board an Agent's request names, if any, from its query. @param {import('node:http').IncomingMessage} request */
const boardAsked=request=>new URL(request.url??'/','http://plan-board').searchParams.get('board')??undefined;
/** @type {Route[]} */
export const actTools=[
 ['GET',/^\/api\/agent\/card$/,async(store,by,_ids,request)=>[200,await store.agentActRead(by,{board:boardAsked(request)})]],
 // The board, as the person it acts for reads it, through the board's own read.
 ['GET',/^\/api\/agent\/board$/,async(store,by,_ids,request)=>{
  const act=await store.agentActBoard(by,{board:boardAsked(request)});
  return [200,await store.contents(by,act.board)];
 }],
 ['GET',/^\/api\/agent\/image$/,async(store,by)=>imageAnswer(await store.agentActImage(by))],
 ['POST',/^\/api\/agent\/suggestion$/,async(store,by,_ids,request)=>[201,await store.agentSuggest(by,await bodyOf(request,256*1024))]],
 ['POST',/^\/api\/agent\/suggestion\/image$/,async(store,by,_ids,request)=>{
  const file=storedOf(request);
  if(!file) { request.resume(); throw new Refused(400,'noFile'); }
  return [201,await store.agentSuggestImage(by,{stored:file.stored})];
 }],
];
