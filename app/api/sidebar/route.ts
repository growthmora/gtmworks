import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { permissionFor, requiredFor, routePermissions } from '@/lib/route-permissions.mjs';
import { agentFaceStates } from '@/lib/agent-face-states';
import { refreshCompanyRoutines } from '@/lib/routine-runs.mjs';
import { heldProjectMarks, refreshProjectMarks } from '@/lib/project-marks.mjs';
import type { SidebarNow } from '@/app/sidebar-live';
import { ReadFailed } from '@/lib/read-failed';
import { chatsAndTabs } from '@/lib/sidebar-chats';
import { approvalQueue } from '@/lib/approval-queue';
import { teamChatMarks } from '@/lib/team-chat';
import { isUuid } from '@/lib/uuid.mjs';
import { mostClosed, mostTabs } from '@/lib/chat-tabs.mjs';
import { tabBoards } from '@/lib/tab-boards.mjs';
import { openTabsKept } from '@/lib/open-tabs';
import { companyPauses } from '@/lib/company-page-reads';
import { asOneRequest } from '@/lib/one-request.mjs';

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

// The sidebar's poll (app/sidebar-live): the state of each Agent the reader sees (#699), read as the reader, so a hidden
// Agent has no state and nothing but the state is told; and, since the Shell is drawn once by the Company's layout (#789),
// the reader's recent chats (null when that read failed), how many things wait on them, and their team chats with
// something new (#1028; null when that read failed); and a mark of each such Agent's projects, read behind it (#1692).
// The reader's Role goes with it, so a page drawn for another is drawn again.
export const GET=(request:NextRequest)=>asOneRequest(()=>read(request));
async function read(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'sidebarRefused'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'sidebarInvalid'},400);
  // A poll for another reader than the one signed in now (another tab changed the account) gets nothing: their page
  // keeps what it shows until it is drawn again for the reader who is signed in.
  const person=request.nextUrl.searchParams.get('person');
  if(person!==null&&person!==user.id) return reply({error:'readerChanged'},409);
  // A membership read that failed is an error, not "not found" (#776, #777).
  const {permission:allowed,role}=await permissionFor(db,requiredFor(routePermissions,'app/api/sidebar/route.ts','GET'),company,user.id);
  if(allowed==='failed') return reply({error:'sidebarUnavailable'},503);
  if(allowed==='refused') return reply({error:'sidebarRefused'},404);
  // The Routines each Agent's profile runs now (#1035): read behind this answer, at most once per 15 seconds, so the poll
  // never waits on the Engine. With nobody polling, nothing calls this and the Engine is asked nothing.
  void refreshCompanyRoutines(company);
  // The Conversations the reader has open as tabs (#5035): no more are read than a browser keeps (lib/chat-tabs.mjs).
  const tabs=(request.nextUrl.searchParams.get('tabs')??'').split(',').filter(isUuid).slice(0,mostTabs+mostClosed);
  // And the boards (#5171), each kind's names from what holds them; one that cannot be read in time says nothing (lib/tab-boards.mjs).
  const boards=(request.nextUrl.searchParams.get('boards')??'').split(',').filter(Boolean).slice(0,mostTabs+mostClosed);
  // The install's list of the reader's tabs (#5795), told when it is another than the one this browser has.
  const had=request.nextUrl.searchParams.get('open');
  const [faces,listed,waiting,team,writer,named,kept,pauses]=await Promise.all([agentFaceStates(db,company),
   chatsAndTabs(db,company,user.id,tabs),approvalQueue(db,company,user.id).then(({waiting,available})=>available?waiting:undefined,()=>undefined),teamChatMarks(db,company).catch(()=>null),
   // Projects are shown to a reader who writes Conversations (lib/conversation-projects.mjs, the same check): only their
   // poll asks for the projects' marks or is told them (#1692).
   Promise.resolve(db.rpc('conversation_can_write',{c:company})).then(({data})=>data===true,()=>false),
   boards.length?tabBoards(db,{company,person:user.id,role:role??''},boards).catch(()=>undefined):undefined,
   had===null?undefined:openTabsKept(db,company),
   // What is paused of the Company's Agents, for the line on every screen (#5938).
   companyPauses(db,company).then(({data,error})=>error?null:data)]);
  // The marks of the Agents' projects (#1692), read behind the answer as the Routines are: a project another Member made
  // or changed shows in this reader's sidebar within the 15-second read and the 5-second poll.
  if(writer) void refreshProjectMarks(company);
  // The faces that could not be read are an error: the sidebar keeps what it shows, never idle faces. Chats or a count
  // that could not be read are left out, and the sidebar keeps the ones it shows.
  if(!faces.available) return reply({error:'sidebarUnavailable'},503);
  // Only the marks of the Agents this reader sees are told.
  const projects=writer?heldProjectMarks(company,Object.keys(faces.states)):undefined;
  // Whether the Agent a chat has open was hidden from the reader after they had it (#3467): answered only for the
  // Agent the client names and only when the Members' log holds a HIDE_AGENT line for them, so an Agent never had or
  // one deleted learns nothing.
  const hiddenFrom=async(agent:string|null)=>agent!==null&&isUuid(agent)&&!(agent in faces.states)
   &&await db.rpc('agent_hidden_from',{c:company,agent}).then(({data,error})=>!error&&data===true,()=>false);
  // `beside`: the Agent of the chat beside the page that is open (#5172).
  const beside=request.nextUrl.searchParams.get('beside');
  const [hidden,hiddenBeside]=await Promise.all([hiddenFrom(request.nextUrl.searchParams.get('watch')),beside===null?undefined:hiddenFrom(beside)]);
  return reply({agents:faces.states,asks:Object.keys(faces.asks).length?faces.asks:undefined,chats:listed?.chats??null,...(tabs.length&&listed?.tabs?{tabs:listed.tabs}:{}),boards:named,approvals:waiting,pauses,team,projects,hidden,hiddenBeside,role:role??undefined,...(kept&&kept.revision!==(had||null)?{open:{was:had||null,...kept}}:{})} satisfies SidebarNow);
 } catch(error) {
  // A read that failed answers an error (#776): the sidebar keeps the Conversations it shows.
  if(error instanceof ReadFailed) return reply({error:'sidebarUnavailable'},503);
  logActionFailure('sidebar',new Error('Sidebar request failed')); return reply({error:'sidebarInvalid'},400);
 }
}
