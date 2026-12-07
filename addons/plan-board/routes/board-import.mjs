import { largestExport } from '../board-import.mjs';
import { importFailures, importHeaders } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { storedOf } from './attachments.mjs';
import { bodyOf, id } from './requests.mjs';

// The routes of a board brought in from another product's export (#1398, spec #1365 stories 99 to 101), each for a
// Company Administrator alone (the store refuses anyone else): the export read for its matching screen, the board
// written, its report read, and each attachment's file, which gtmworks's gate fetches with the Administrator's key and
// passes on stored, or with why it could not (contract.mjs importFilePath).
/** @typedef {import('./requests.mjs').Route} Route */
/** An export's body: the export itself, and the matches and name beside it. */
const largestImport=largestExport+256*1024;

/** @type {Route[]} */
export const boardImportRoutes=[
 ['POST',/^\/api\/imports\/preview$/,async(store,by,_ids,request)=>[200,await store.importPreview(by,await bodyOf(request,largestImport))]],
 ['POST',/^\/api\/imports$/,async(store,by,_ids,request)=>{
  const body=await bodyOf(request,largestImport);
  return [201,await store.importBoard(by,{exported:body.exported,matches:body.matches,name:body.name})];
 }],
 ['GET',new RegExp(`^/api/imports/${id}$`,'i'),async(store,by,[board])=>[200,await store.importReport(by,board)]],
 // Asked by the gate alone, before it fetches the file: where it is.
 ['GET',new RegExp(`^/api/imports/${id}/files/${id}$`,'i'),async(store,by,[board,attachment])=>[200,await store.importSource(by,board,attachment)]],
 ['POST',new RegExp(`^/api/imports/${id}/files/${id}$`,'i'),async(store,by,[board,attachment],request)=>{
  request.resume();
  const file=storedOf(request);
  const failed=request.headers[importHeaders.failed];
  if(file) return [200,await store.importFile(by,board,attachment,{stored:file.stored})];
  if(typeof failed==='string'&&importFailures.includes(failed)) return [200,await store.importFile(by,board,attachment,{failed})];
  throw new Refused(400,'noFile');
 }],
];
