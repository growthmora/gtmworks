import { supabase } from '@/lib/supabase';
import { attachmentHeaders } from '@/lib/attachments.mjs';
import { permitted, routeAllowed } from '@/lib/route-permissions.mjs';
import { uuid } from '@/lib/conversations';
import { exportConversation } from '@/lib/conversation-session-marks';

// One of the person's own Conversations as the Engine exports its session (#1261; docs/engine-probes/session-delete.md):
// the Engine's own JSON file, fetched by gtmworks and never by an address the browser holds, named by the Conversation's
// title. gtmworks adds no format of its own and keeps nothing; an export leaves no Activity log row. The row is read as
// the person, so a Conversation that is not theirs, a hidden Agent's, and anything that is not a Conversation are not
// found, as for a person outside the Company. An Engine that cannot be reached is a service down (503), never a
// Conversation that is gone.
export async function GET(_request:Request,{params}:{params:Promise<{slug:string,id:string}>}) {
 const {slug,id}=await params;
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!uuid.test(id)) return new Response('Not found',{status:404});
 const {data:company}=await db.from('companies').select('id').eq('slug',slug).maybeSingle();
 if(!company||!await permitted(db,'viewer',company.id,user.id)) return new Response('Not found',{status:404});
 if(!await routeAllowed(db,'app/c/[slug]/conversations/[id]/export/route.ts','GET',company.id,user.id)) return new Response('Forbidden',{status:403});
 const file=await exportConversation(db,company.id,id);
 if(file.state==='found') return new Response(file.body.buffer,{headers:attachmentHeaders({name:`${exportName(file.title)}.json`,content_type:'application/json'})});
 if(file.state==='missing') return new Response('Not found',{status:404});
 return new Response(file.state==='tooLarge'?'Too large':'Service unavailable',{status:file.state==='tooLarge'?413:503});
}

// A file name from the title: no character a file system refuses, no control character, at most 100 characters.
const exportName=(title:string)=>Array.from(title.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g,' ').replace(/\s+/g,' ').trim()).slice(0,100).join('').trim()||'conversation';
