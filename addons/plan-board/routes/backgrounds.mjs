import { photoHeaders } from '../contract.mjs';
import { storedOf } from './attachments.mjs';
import { bodyOf, id } from './requests.mjs';

// The routes of a board's background (#1382, #1701): a colour, an uploaded image (a file the gate stored for the
// request, contract.mjs fileHeaders) or a photo of the install's photo library (the photo the gate read from it,
// contract.mjs photoHeaders), and none.
/** @typedef {import('./requests.mjs').Route} Route */
/**
 * The photo gtmworks's gate read from the library for the request, as it wrote it (base64url JSON); undefined when the
 * request names none. The gate writes it alone: a page's own header of that name never reaches the Add-on.
 * @param {import('node:http').IncomingMessage} request
 */
function photoOfRequest(request) {
 const written=request.headers[photoHeaders.photo];
 if(typeof written!=='string') return undefined;
 try { return JSON.parse(Buffer.from(written,'base64url').toString('utf8')); } catch { return null; }
}

/** @type {Route[]} */
export const backgroundsRoutes=[
 ['POST',new RegExp(`^/api/boards/${id}/background$`,'i'),async(store,by,[board],request)=>{
  const file=storedOf(request);
  if(!file) { request.resume(); return [400,{error:'noFile'}]; }
  return [200,await store.setBackground(by,board,{stored:file.stored})];
 }],
 ['PUT',new RegExp(`^/api/boards/${id}/background$`,'i'),async(store,by,[board],request)=>{
  const photo=photoOfRequest(request);
  if(photo!==undefined) { request.resume(); return [200,await store.setBackground(by,board,{photo})]; }
  // A body names a colour alone: a photo is kept only as the gate read it from the library, never as a page wrote it.
  const body=await bodyOf(request);
  return [200,await store.setBackground(by,board,{colour:body&&typeof body==='object'?/** @type {any} */(body).colour:undefined})];
 }],
 ['DELETE',new RegExp(`^/api/boards/${id}/background$`,'i'),async(store,by,[board])=>[200,await store.setBackground(by,board,null)]],
];
