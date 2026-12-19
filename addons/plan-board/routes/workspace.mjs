import { fileHeaders, gateHeaders } from '../contract.mjs';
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
 * How many boards an export reads at once (#2861): a large workspace waits for the slowest of a few reads at a time, not
 * the sum of every board's, and leaves the store's other connections (frame.mjs, five) to the people using the boards.
 */
export const boardsAtOnce=3;
/**
 * Every board of the Company the Administrator reads, each as its export holds it, in the order the store lists them; a
 * board gone or closed to them between the list and its read is left out. The boards are read a few at a time
 * (`boardsAtOnce`). @param {any} store @param {any} by @param {(board:string)=>Promise<any>} read
 */
export async function eachBoard(store,by,read) {
 const boards=await store.workspaceBoards(by);
 /** @type {any[]} */
 const found=new Array(boards.length);
 const gone=Symbol('gone');
 let next=0;
 const reader=async()=>{
  for(let at=next++;at<boards.length;at=next++) {
   try { found[at]=await read(boards[at].id); }
   catch(error) { if(!(error instanceof Refused)) throw error; found[at]=gone; }
  }
 };
 await Promise.all(Array.from({length:Math.min(boardsAtOnce,boards.length)},reader));
 return found.filter(board=>board!==gone);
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
 // The JSON with every board's attached files beside it (#3704, Include attachments): the archive's entries, named for
 // the gate, which writes the ZIP from the Company's stored files (lib/plan-board-gate.mjs archiveOf). A file is put under
 // its board's folder and its card's number, so two files of one name stay apart.
 ['GET',/^\/api\/workspace\/export\.zip$/,async(store,by,_,request)=>{
  const boards=await eachBoard(store,by,async board=>boardJson(await exportedRead(store,by,board),await exportedActivityOf(store,by,board),new Date()));
  const files=boards.flatMap((/** @type {any} */ board)=>[...(board.lists??[]),...(board.archivedLists??[])].flatMap((/** @type {any} */ list)=>list.cards??[])
   .concat(board.archivedCards??[]).flatMap((/** @type {any} */ card)=>(card.attachments??[]).filter((/** @type {any} */ one)=>one.file)
    .map((/** @type {any} */ one)=>({name:`attachments/${fileNameOf(board.name??'board')}-${String(board.id).slice(0,8)}/${card.number??fileNameOf(card.name??'card')}-${String(one.id).slice(0,8)}-${one.name.replace(/[\\/]/g,'-')}`,file:one.file}))));
  await store.workspaceExported(by,{format:'zip',boards:boards.length});
  const json=fileOf(request,'json');
  return [200,{texts:[{name:json,text:JSON.stringify({exportedAt:new Date().toISOString(),boards},null,1)}],files},{...saved(fileOf(request,'zip'),'application/zip'),[fileHeaders.archive]:'1'}];
 }],
 ['GET',/^\/api\/workspace\/export\.csv$/,async(store,by,_,request)=>{
  const boards=await eachBoard(store,by,async board=>({read:await exportedRead(store,by,board),comments:await store.commentCounts(by,board)}));
  // A card's link is its own address in gtmworks's frame, as a board's CSV writes it.
  const prefix=String(request.headers[gateHeaders.prefix]??'').replace(/\/addon$/,'');
  const origin=String(request.headers[gateHeaders.origin]??'');
  const csv=workspaceCsv(boards,{words:wordsOf(),link:card=>`${origin}${prefix}/c/${card}`});
  await store.workspaceExported(by,{format:'csv',boards:boards.length});
  return [200,Buffer.from(csv,'utf8'),saved(fileOf(request,'csv'),'text/csv; charset=utf-8')];
 }],
];
