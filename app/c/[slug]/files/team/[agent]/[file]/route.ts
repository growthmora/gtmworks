import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { readTeamChatFile } from '@/lib/team-chat';
import { isUuid } from '@/lib/uuid.mjs';
import { fileAnswer, fileLook, fileNotFound, fileNotNow } from '@/lib/reply-file-answer.mjs';

// One file an Agent's message in a Team chat hands over (#4445), by its key under its message, read from the folder of the
// Agent that wrote it each time (lib/team-chat.ts readTeamChatFile) and answered as a private Conversation's is
// (lib/reply-file-answer.mjs): the address holds no path and gtmworks keeps no copy. Whoever may read the Team chat opens it, a
// Viewer included, checked on every request: the file is part of a message the team already reads. Someone outside the
// Company, a Member who is not shown the Agent and a key no message holds all find the missing page, alike.
// HEAD answers whether the file can be handed over and its size, for its chip, with none of its bytes read.
export async function GET(request:Request,{params}:{params:Promise<{slug:string,agent:string,file:string}>}) {
 const {slug,agent,file}=await params;
 if(!isUuid(agent)) return fileNotFound();
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return fileNotFound();
 const company=await db.from('companies').select('id').eq('slug',slug).maybeSingle();
 if(company.error) return fileNotNow();
 if(!company.data) return fileNotFound();
 const allowed=await routePermission(db,'app/c/[slug]/files/team/[agent]/[file]/route.ts','GET',company.data.id,user.id);
 if(allowed==='failed') return fileNotNow();
 if(allowed!=='allowed') return fileNotFound();
 const look=request.method==='HEAD';
 const read=await readTeamChatFile(db,{company:company.data.id,agent,file,look});
 return look?fileLook(read):fileAnswer(request,read);
}
export const HEAD=GET;
