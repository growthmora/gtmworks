import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { conversationReferences } from '@/lib/conversation-commands.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// "@" in a private Conversation (#1501): the files, folders and images of one folder of the Agent's own work folder, and
// the Agent's tools, for the person's own Conversation only (its row is read with their session; one not sent to yet
// names its Agent, `agent`). The page names a folder by a relative path, which is checked before the Engine is asked
// (lib/engine/files.mjs workSegments): a path outside the Agent's own folder is never listed.
const file='app/api/conversation-references/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'conversationNotAllowed'},401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const conversation=params.get('conversation'); const agent=params.get('agent'); const folder=params.get('folder')??'';
  if(!isUuid(company)||!isUuid(conversation)||agent!==null&&!isUuid(agent)||folder.length>512) return reply({error:'conversationFailed'},400);
  const allowed=await routePermission(db,file,'GET',company,user.id);
  if(allowed==='failed') return reply({error:'conversationFailed'},503);
  if(allowed!=='allowed') return reply({error:'conversationNotAllowed'},403);
  const listed=await conversationReferences(db,{company,conversation,person:user.id,folder,...(agent?{agent}:{})});
  if(listed.state!=='listed') return reply({error:listed.error},listed.status);
  return reply({entries:listed.entries,tools:listed.tools});
 } catch { return reply({error:'conversationFailed'},500); }
}
