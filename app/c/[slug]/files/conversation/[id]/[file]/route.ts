import { createHash } from 'node:crypto';
import { supabase } from '@/lib/supabase';
import { attachmentHeaders, isPlayable } from '@/lib/attachments.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { fileKey, readConversationFile } from '@/lib/conversation-messages';
import { isUuid } from '@/lib/uuid.mjs';
import { byteRange } from '@/lib/byte-range.mjs';

// One file of a Conversation whose messages are the Engine's (#880), by its key under its message: a person's image,
// read from the message in the Engine's session that carried it to the Agent, or a file the Agent's reply named by a
// MEDIA line, read from that Agent's own work folder in the Company's work sandbox. gtmworks keeps no copy of either
// (lib/conversation-messages.ts readConversationFile). Only the Conversation's own person reads it, with the headers
// every person's file has (lib/attachments.mjs): a raster image, a video or a sound inline, so the page draws or plays it
// (#2481), anything else downloaded. A video or sound answers `Range` requests (206, `Content-Range`), so a player
// seeks and begins without taking the whole file: the file is read from the Engine as before (25 MB at most) and cut here.
// Another Member, someone outside the Company and a file the Conversation does not hold all find the missing page,
// alike; an Engine or a work sandbox that cannot be read now answers 503, never a file that is gone.
// The `[id]` here is the Conversation's.
// A person's image's bytes never change under its key, so the browser keeps it as immutable; an Agent's file may be
// replaced under the same key, so the browser keeps it for a minute and revalidates it with the bytes' ETag after that (#3891).
// The answer stays private: only the Conversation's own person's browser may keep either.
const notFound=()=>new Response('Not found',{status:404});
const notNow=()=>new Response('Could not be read now',{status:503,headers:{'Retry-After':'30','Cache-Control':'no-store'}});
const personImageCache='private, max-age=31536000, immutable';
const agentFileCache='private, max-age=60';

export async function GET(request:Request,{params}:{params:Promise<{slug:string,id:string,file:string}>}) {
 const {slug,id,file}=await params;
 if(!isUuid(id)) return notFound();
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return notFound();
 const company=await db.from('companies').select('id').eq('slug',slug).maybeSingle();
 if(company.error) return notNow();
 if(!company.data) return notFound();
 const allowed=await routePermission(db,'app/c/[slug]/files/conversation/[id]/[file]/route.ts','GET',company.data.id,user.id);
 if(allowed==='failed') return notNow();
 if(allowed!=='allowed') return notFound();
 const read=await readConversationFile(db,{company:company.data.id,person:user.id,conversation:id,file});
 if(read.state==='found') {
  const personImage=fileKey.exec(file)?.[1]==='i';
  const cache=personImage?personImageCache:agentFileCache;
  const headers:Record<string,string>={...attachmentHeaders({name:read.name,content_type:read.type},{media:true}),'Cache-Control':cache};
  // The bytes are told by a tag of their own (#2481, #3891): a client that kept them asks with it and is answered 304,
  // and a Range is honoured only for the same bytes: a file an Agent replaced between two requests is answered whole
  // (If-Range), never as a part of two versions.
  const etag=`"${createHash('sha1').update(read.body).digest('hex').slice(0,20)}"`; headers.ETag=etag;
  const noneMatch=request.headers.get('if-none-match');
  if(noneMatch?.split(',').some(tag=>{ const each=tag.trim(); return each===etag||each===`W/${etag}`; }))
   return new Response(null,{status:304,headers:{'Cache-Control':cache,ETag:etag,'X-Content-Type-Options':'nosniff'}});
  if(!isPlayable(read.type)) return new Response(read.body.buffer as ArrayBuffer,{headers});
  const size=read.body.byteLength; const range=byteRange(request.headers.get('if-range')&&request.headers.get('if-range')!==etag?null:request.headers.get('range'),size);
  if(range==='unsatisfiable') return new Response(null,{status:416,headers:{...headers,'Content-Range':`bytes */${size}`}});
  if(range==='whole') return new Response(read.body.buffer as ArrayBuffer,{headers:{...headers,'Accept-Ranges':'bytes','Content-Length':String(size)}});
  const [start,end]=range; const part=read.body.slice(start,end+1);
  return new Response(part.buffer as ArrayBuffer,{status:206,headers:{...headers,'Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${size}`,'Content-Length':String(part.byteLength)}});
 }
 if(read.state==='tooLarge') return new Response('Too large',{status:413});
 return read.state==='missing'?notFound():notNow();
}
