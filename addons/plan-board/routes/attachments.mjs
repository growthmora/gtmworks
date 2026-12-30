import { fileHeaders, uploadHeader, uuid } from '../contract.mjs';
import { viewable } from '../files.mjs';
import { bodyOf, id, photoOfRequest } from './requests.mjs';

// The routes of a Plan card's attachments and cover (#1375, #1701, #1775), and how a file is answered.
/** @typedef {import('./requests.mjs').Route} Route */
/**
 * The file gtmworks's gate stored for a request (#1375, contract.mjs fileHeaders), with the name the page sent it by;
 * null when the request carries none. @param {import('node:http').IncomingMessage} request
 */
export function storedOf(request) {
 const id=request.headers[fileHeaders.stored], size=Number(request.headers[fileHeaders.size]), type=request.headers[fileHeaders.type];
 if(typeof id!=='string'||!uuid.test(id)||!Number.isSafeInteger(size)||size<0||typeof type!=='string') return null;
 let name='';
 try { name=decodeURIComponent(String(request.headers[uploadHeader]??'')); } catch { name=''; }
 return {stored:{id:id.toLowerCase(),size,type},name};
}
/**
 * How a file is answered (#1375): the gate sends it from storage in this answer's place, the file `id` names (none when
 * the Add-on answers with its bytes itself, #1719). An image (not drawn as a page: no SVG) or a PDF is shown in place;
 * any other file is saved, never opened as a page of gtmworks's address. An image shown in place is kept by the browser
 * for the file's life (its id never changes, #3916); a download, a PDF and every other answer is never kept.
 * With `play` an MP4 video is answered to be played in place, and never kept (#5555): its address says nothing of who
 * asks, so the next person signed in on this browser would be played it with nobody asked whether they may.
 * @param {{name:string,type:string}} file @param {string|null} id @param {boolean} save @param {boolean} [play]
 */
export function fileAnswer(file,id,save,play=false) {
 const inPlace=!save&&(viewable(file.type)||(play&&file.type==='video/mp4'));
 const plays=inPlace&&file.type==='video/mp4', kept=inPlace&&!plays&&file.type!=='application/pdf';
 const named=encodeURIComponent(file.name).replace(/['()*]/g,mark=>`%${mark.charCodeAt(0).toString(16).toUpperCase()}`);
 return {...(id?{[fileHeaders.send]:id}:{}),'Content-Type':inPlace?file.type:'application/octet-stream',
  'Content-Disposition':`${inPlace?'inline':'attachment'}; filename*=UTF-8''${named}`,
  'Cache-Control':kept?'private, max-age=31536000, immutable':'private, no-store','X-Content-Type-Options':'nosniff',
  ...(file.type==='application/pdf'&&inPlace?{}:{'Content-Security-Policy':`sandbox; default-src 'none'; img-src 'self'${plays?"; media-src 'self'":''}`})};
}

/** @type {Route[]} */
export const attachmentsRoutes=[
 // A Plan card's attachments, cover and stickers (#1375). A file comes as the file the gate stored for the request; a
 // link as JSON. A file deleted is named for the gate to delete from storage.
 ['POST',new RegExp(`^/api/cards/${id}/attachments$`,'i'),async(store,by,[card],request)=>{
  const file=storedOf(request);
  const cover=new URL(request.url??'/','http://plan-board').searchParams.get('cover')==='true';
  if(file) return [201,await store.attach(by,card,{stored:file.stored,name:file.name,cover})];
  const body=await bodyOf(request);
  return [201,await store.attach(by,card,{url:body.url,name:body.name})];
 }],
 ['PATCH',new RegExp(`^/api/attachments/${id}$`,'i'),async(store,by,[attachment],request)=>[200,await store.renameAttachment(by,attachment,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/attachments/${id}$`,'i'),async(store,by,[attachment])=>[200,await store.deleteAttachment(by,attachment)]],
 ['PUT',new RegExp(`^/api/cards/${id}/cover$`,'i'),async(store,by,[card],request)=>{
  const photo=photoOfRequest(request);
  if(photo!==undefined) { request.resume(); return [200,await store.setCover(by,card,{photo})]; }
  // A body names an attachment, a colour or a size alone: a photo is kept only as the gate read it from the library.
  const body=await bodyOf(request);
  if(body.photo!==undefined) return [400,{error:'photoInvalid'}];
  return [200,await store.setCover(by,card,{attachment:body.attachment,colour:body.colour,size:body.size})];
 }],
 ['DELETE',new RegExp(`^/api/cards/${id}/cover$`,'i'),async(store,by,[card])=>[200,await store.setCover(by,card,null)]],
];
