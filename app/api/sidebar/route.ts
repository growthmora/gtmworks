import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { agentFaceStates } from '@/lib/agent-face-states';
import { refreshCompanyRoutines } from '@/lib/routine-runs.mjs';
import { uuid } from '@/lib/conversations';
import type { SidebarNow } from '@/app/sidebar-live';
import { readScreenHands } from '@/lib/agent-screen.mjs';
import { ReadFailed } from '@/lib/read-failed';
import { recentChats } from '@/lib/sidebar-chats';
import { approvalQueue } from '@/lib/approval-queue';
import { teamChatMarks } from '@/lib/team-chat';

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

// The sidebar's poll (app/sidebar-live): the state of each Agent the reader sees (#699), read as the reader, so a hidden Agent has no state and nothing but the state is told; the steps
// handed to the reader on an Agent's Screen in their own Conversations (#714); and, since the Shell is drawn once by the
// Company's layout (#789), the reader's recent chats (null when that read failed), how many things wait on them, and their
// team chats with something new (#1028; null when that read failed).
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'sidebarRefused'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!company||!uuid.test(company)) return reply({error:'sidebarInvalid'},400);
  // A poll for another reader than the one signed in now (another tab changed the account) gets nothing: their page
  // keeps what it shows until it is drawn again for the reader who is signed in.
  const person=request.nextUrl.searchParams.get('person');
  if(person!==null&&person!==user.id) return reply({error:'readerChanged'},409);
  // A membership read that failed is an error, not "not found" (#776, #777).
  const allowed=await routePermission(db,'app/api/sidebar/route.ts','GET',company,user.id);
  if(allowed==='failed') return reply({error:'sidebarUnavailable'},503);
  if(allowed==='refused') return reply({error:'sidebarRefused'},404);
  // The Routines each Agent's profile runs now (#1035): read behind this answer, at most once per 15 seconds, so the poll
  // never waits on the Engine. With nobody polling, nothing calls this and the Engine is asked nothing.
  void refreshCompanyRoutines(company);
  const [faces,handed,chats,waiting,team]=await Promise.all([agentFaceStates(db,company),readScreenHands(db,company),
   recentChats(db,company),approvalQueue(db,company,user.id).then(({rows})=>rows,()=>undefined),teamChatMarks(db,company).catch(()=>null)]);
  // Either of the two that could not be read is an error: the sidebar keeps what it shows, never idle faces or no steps.
  // Chats or a count that could not be read are left out, and the sidebar keeps the ones it shows.
  if(!faces.available||!handed) return reply({error:'sidebarUnavailable'},503);
  return reply({agents:faces.states,handed,chats,approvals:waiting,team} satisfies SidebarNow);
 } catch(error) {
  // A read that failed answers an error (#776): the sidebar keeps the Conversations it shows.
  if(error instanceof ReadFailed) return reply({error:'sidebarUnavailable'},503);
  logActionFailure('sidebar',new Error('Sidebar request failed')); return reply({error:'sidebarInvalid'},400);
 }
}
