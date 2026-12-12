import { gateHeaders } from '../contract.mjs';
import { boardJson, fileNameOf, workspaceCsv } from '../export.mjs';
import { wordsOf } from '../pages.mjs';
import { Refused } from '../refused.mjs';
import { exportedActivityOf, exportedRead, saved } from './board-export.mjs';
import { bodyOf } from './requests.mjs';

// The routes of the boards home's and the workspace's own states (#2458): Home's Most popular templates put away or shown
// again, the person's own; and the workspace's export, for a Company Administrator alone (the store refuses anyone
// else): every board they read as one CSV or one JSON, each board written as its own export writes it
// (routes/board-export.mjs), the export kept on the list of past exports, and that list.
/** @typedef {import('./requests.mjs').Route} Route */

/**
 * Every board of the Company the Administrator reads, each as its export holds it; a board gone or closed to them
 * between the list and its read is left out. @param {any} store @param {any} by @param {(board:string)=>Promise<any>} read
 */
async function eachBoard(store,by,read) {
 const boards=await store.workspaceBoards(by);
 const found=[];
 for(const board of boards) {
  try { found.push(await read(board.id)); }
  catch(error) { if(!(error instanceof Refused)) throw error; }
 }
 return found;
}
/** The export's file name: the Company's, as the gate names it, or the workspace's word. @param {any} request @param {string} type */
const fileOf=(request,type)=>{
 const named=String(request.headers[gateHeaders.companyName]??'');
 const name=(()=>{ try { return Buffer.from(named,'base64url').toString('utf8'); } catch { return ''; } })();
 return `${fileNameOf(name||'workspace')}.${type}`;
};

/** @type {Route[]} */
export const workspaceRoutes=[
 ['PUT',/^\/api\/me\/templates-dismissed$/,async(store,by,_,request)=>[200,await store.dismissTemplates(by,await bodyOf(request))],true],
 ['GET',/^\/api\/workspace\/exports$/,async(store,by)=>[200,await store.workspaceExports(by)]],
 ['GET',/^\/api\/workspace\/export\.json$/,async(store,by,_,request)=>{
  const boards=await eachBoard(store,by,async board=>boardJson(await exportedRead(store,by,board),await exportedActivityOf(store,by,board),new Date()));
  await store.workspaceExported(by,{format:'json',boards:boards.length});
  return [200,{exportedAt:new Date().toISOString(),boards},saved(fileOf(request,'json'),'application/json; charset=utf-8')];
 }],
 ['GET',/^\/api\/workspace\/export\.csv$/,async(store,by,_,request)=>{
  const boards=await eachBoard(store,by,async board=>({read:await exportedRead(store,by,board),comments:await store.commentCounts(by,board)}));
  const language=request.headers[gateHeaders.language]==='ar'?'ar':'en';
  // A card's link is its own address in gtmworks's frame, as a board's CSV writes it.
  const prefix=String(request.headers[gateHeaders.prefix]??'').replace(/\/addon$/,'');
  const origin=String(request.headers[gateHeaders.origin]??'');
  const csv=workspaceCsv(boards,{words:wordsOf(language),link:card=>`${origin}${prefix}/c/${card}`});
  await store.workspaceExported(by,{format:'csv',boards:boards.length});
  return [200,Buffer.from(csv,'utf8'),saved(fileOf(request,'csv'),'text/csv; charset=utf-8')];
 }],
];
