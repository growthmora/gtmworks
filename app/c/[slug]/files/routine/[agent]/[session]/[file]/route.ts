import type { NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { readRoutineRunFile } from '@/lib/agent-routines.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { fileAnswer, fileLook, fileNotFound, fileNotNow } from '@/lib/reply-file-answer.mjs';

// One file a Routine's run handed over, by its place in the run's words, read from its Agent's folder each time and answered
// as a chat's file is (lib/reply-file-answer.mjs). Whoever may open the run's page opens it. HEAD answers whether it can be
// handed over and its size, for its chip. A run or an Agent that is not the reader's, and a file the run does not name, all
// find the missing page, alike.
export async function GET(request:NextRequest,{params}:{params:Promise<{slug:string,agent:string,session:string,file:string}>}) {
 const {slug,agent,session,file}=await params;
 if(!isUuid(agent)) return fileNotFound();
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return fileNotFound();
 const company=await db.from('companies').select('id').eq('slug',slug).maybeSingle();
 if(company.error) return fileNotNow();
 if(!company.data) return fileNotFound();
 const allowed=await routePermission(db,'app/c/[slug]/files/routine/[agent]/[session]/[file]/route.ts','GET',company.data.id,user.id);
 if(allowed==='failed') return fileNotNow();
 if(allowed!=='allowed') return fileNotFound();
 const look=request.method==='HEAD';
 const read=await readRoutineRunFile(db,{company:company.data.id,agent,session,routine:request.nextUrl.searchParams.get('routine'),file,look});
 return look?fileLook(read):fileAnswer(request,read);
}
export const HEAD=GET;
