import { createHash } from 'node:crypto';
import { attachmentHeaders, isPlayable } from './attachments.mjs';
import { byteRange } from './byte-range.mjs';

// The answer of a route that hands over a file a chat's message carries, a private Conversation's (#880) or a Team chat's
// (#4445), read from the Engine for this one request and kept nowhere. It has the headers every person's file has
// (lib/attachments.mjs): a raster image, a video or a sound inline, so the page draws or plays it (#2481), anything else
// downloaded. A video or sound answers `Range` requests (206, `Content-Range`), so a player seeks and begins without taking
// the whole file: the file is read from the Engine as before (25 MB at most) and cut here. `cache` is the browser's alone
// (`private`). A file that is not there is a 404, one over the limit a 413, and an Engine or a work sandbox that cannot be
// read now a 503, never a file that is gone.
export const fileNotFound=()=>new Response('Not found',{status:404});
export const fileNotNow=()=>new Response('Could not be read now',{status:503,headers:{'Retry-After':'30','Cache-Control':'no-store'}});
// An Agent's file may be replaced under the same key, so the browser keeps it for a minute and revalidates it with the
// bytes' ETag after that (#3891).
export const agentFileCache='private, max-age=60';

/** What a HEAD asks: whether the file can be handed over, and its size when it can, read with none of its bytes. The size is a
 * header of its own, since a server in between may leave out or change a HEAD's Content-Length.
 * @param {{state:'found',size?:number|null}|{state:'missing'|'notNow'|'tooLarge'}} read */
export function fileLook(read) {
 if(read.state!=='found') return new Response(null,{status:read.state==='tooLarge'?413:read.state==='missing'?404:503,headers:{'Cache-Control':'no-store'}});
 return new Response(null,{headers:{'Cache-Control':agentFileCache,...(read.size===null||read.size===undefined?{}:{'X-File-Size':String(read.size)})}});
}

/** @param {Request} request @param {{state:'found',name:string,type:string,body:Uint8Array}|{state:'missing'|'notNow'|'tooLarge'}} read @param {string} [cache] */
export function fileAnswer(request,read,cache=agentFileCache) {
 if(read.state==='tooLarge') return new Response('Too large',{status:413});
 if(read.state!=='found') return read.state==='missing'?fileNotFound():fileNotNow();
 const body=/** @type {ArrayBuffer} */(read.body.buffer);
 /** @type {Record<string,string>} */
 const headers={...attachmentHeaders({name:read.name,content_type:read.type},{media:true}),'Cache-Control':cache};
 // The bytes are told by a tag of their own (#2481, #3891): a client that kept them asks with it and is answered 304,
 // and a Range is honoured only for the same bytes: a file an Agent replaced between two requests is answered whole
 // (If-Range), never as a part of two versions.
 const etag=`"${createHash('sha1').update(read.body).digest('hex').slice(0,20)}"`; headers.ETag=etag;
 const noneMatch=request.headers.get('if-none-match');
 if(noneMatch?.split(',').some(tag=>{ const each=tag.trim(); return each===etag||each===`W/${etag}`; }))
  return new Response(null,{status:304,headers:{'Cache-Control':cache,ETag:etag,'X-Content-Type-Options':'nosniff'}});
 if(!isPlayable(read.type)) return new Response(body,{headers});
 const size=read.body.byteLength; const range=byteRange(request.headers.get('if-range')&&request.headers.get('if-range')!==etag?null:request.headers.get('range'),size);
 if(range==='unsatisfiable') return new Response(null,{status:416,headers:{...headers,'Content-Range':`bytes */${size}`}});
 if(range==='whole') return new Response(body,{headers:{...headers,'Accept-Ranges':'bytes','Content-Length':String(size)}});
 const [start,end]=range; const part=read.body.slice(start,end+1);
 return new Response(/** @type {ArrayBuffer} */(part.buffer),{status:206,headers:{...headers,'Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${size}`,'Content-Length':String(part.byteLength)}});
}
