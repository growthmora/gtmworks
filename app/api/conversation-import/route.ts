import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { bodyLengthRefused } from '@/lib/attachments.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { importConversation } from '@/lib/conversation-import.mjs';
import { foreignFormRoom, foreignLogLimit, foreignSources } from '@/lib/foreign-log.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The server's own client: only it writes the Conversation that holds the session the Engine's import answered.
const service=()=>createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

// Continue from another app (#1498): a person's Claude Code or Codex session file, as a form of `company`,
// `conversation` (the new Conversation's id, chosen by the page, so a retry is the same import), `agent`, `source`
// (`claude` or `codex`) and `file`, becomes their own Conversation with that Agent (lib/conversation-import.mjs). Any
// Member who may write; a Viewer is refused here and by the database again. A file past the Engine's own limit is refused
// before its bytes are read, and a form that declares no length too. Nothing of the file is logged or kept here.
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'conversationNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('multipart/form-data')||crossSiteWrite(request.headers)) return reply({error:'conversationNotAllowed'},403);
  if(bodyLengthRefused(request.headers.get('content-length'),foreignLogLimit+foreignFormRoom)) return reply({error:'conversationImportTooLarge'},413);
  const form=await request.formData();
  const field=(name:string)=>{ const value=form.get(name); return typeof value==='string'?value:undefined; };
  const company=field('company'), conversation=field('conversation'), agent=field('agent'), source=field('source'), file=form.get('file');
  if(!isUuid(company)||!isUuid(conversation)||!isUuid(agent)||!foreignSources.includes(source as never)||!(file instanceof File)) return reply({error:'conversationImportFailed'},400);
  if(file.size>foreignLogLimit) return reply({error:'conversationImportTooLarge'},413);
  if(!await routeAllowed(db,'app/api/conversation-import/route.ts','POST',company,user.id)) return reply({error:'conversationNotAllowed'},403);
  const done=await importConversation(db,service(),{company,person:user.id,conversation,agent,source:source as typeof foreignSources[number],data:new Uint8Array(await file.arrayBuffer())});
  return done.state==='imported'?reply({conversation:done.conversation}):reply({error:done.error},done.status);
 } catch { logActionFailure('conversation',new Error('Conversation import failed')); return reply({error:'conversationImportFailed'},500); }
}
