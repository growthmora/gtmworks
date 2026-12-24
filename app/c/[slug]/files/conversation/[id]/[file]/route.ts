import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { fileKey, readConversationFile } from '@/lib/conversation-messages';
import { isUuid } from '@/lib/uuid.mjs';
import { agentFileCache, fileAnswer, fileLook, fileNotFound, fileNotNow } from '@/lib/reply-file-answer.mjs';

// One file of a Conversation whose messages are the Engine's (#880), by its key under its message: a person's image,
// read from the message in the Engine's session that carried it to the Agent, or a file the Agent's reply named by a
// MEDIA line, read from that Agent's own work folder in the Company's work sandbox. gtmworks keeps no copy of either
// (lib/conversation-messages.ts readConversationFile). Only the Conversation's own person reads it, answered as every
// chat's file is (lib/reply-file-answer.mjs).
// Another Member, someone outside the Company and a file the Conversation does not hold all find the missing page,
// alike; an Engine or a work sandbox that cannot be read now answers 503, never a file that is gone.
// The `[id]` here is the Conversation's. HEAD answers whether an Agent's file can be handed over and its size, for its chip,
// with none of its bytes read.
// A person's image's bytes never change under its key, so the browser keeps it as immutable; an Agent's file is kept as
// lib/reply-file-answer.mjs says. The answer stays private: only the Conversation's own person's browser may keep either.
const personImageCache='private, max-age=31536000, immutable';

export async function GET(request:Request,{params}:{params:Promise<{slug:string,id:string,file:string}>}) {
 const {slug,id,file}=await params;
 if(!isUuid(id)) return fileNotFound();
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return fileNotFound();
 const company=await db.from('companies').select('id').eq('slug',slug).maybeSingle();
 if(company.error) return fileNotNow();
 if(!company.data) return fileNotFound();
 const allowed=await routePermission(db,'app/c/[slug]/files/conversation/[id]/[file]/route.ts','GET',company.data.id,user.id);
 if(allowed==='failed') return fileNotNow();
 if(allowed!=='allowed') return fileNotFound();
 const look=request.method==='HEAD'&&fileKey.exec(file)?.[1]!=='i';
 const read=await readConversationFile(db,{company:company.data.id,person:user.id,conversation:id,file,look});
 if(look) return fileLook(read);
 return fileAnswer(request,read,fileKey.exec(file)?.[1]==='i'?personImageCache:agentFileCache);
}
export const HEAD=GET;
