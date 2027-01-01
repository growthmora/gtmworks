import { cookies, headers } from 'next/headers';
import { signedInUser, supabase } from '@/lib/supabase';
import { companyOf } from '@/lib/company-reader';
import { screenReader } from '@/lib/screen-reader';
import { companyPageReads, companyPauses, sidebarViewKept } from '@/lib/company-page-reads';
import { recentChats, type SidebarChat } from '@/lib/sidebar-chats';
import { isNewFor } from '@/lib/sidebar.mjs';
import { sidebarAgents } from '@/lib/sidebar-agents';
import { companyLooks, type CompanyLooks } from '@/lib/agent-looks';
import { agentFaceStates, type AgentFaceState } from '@/lib/agent-face-states';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { teamChatMarks } from '@/lib/team-chat';
import { approvalQueue, doneQueue } from '@/lib/approval-queue';
import { planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { readyRoleNames } from '@/lib/ready-roles';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { keptWidths, panelCookies, tabsCookie, type PanelWidths } from '@/lib/panel-cookies';
import { markOpen } from '@/lib/chat-open-timing';
import type { Paused } from '@/lib/agent-paused.mjs';
import type { ScreenRead } from '@/lib/screen-read';

/** What the frame around every page of a Company is drawn from (app/company-frame.tsx), as plain data (#5783). */
export type FrameScreen={
 /** `work_mode` is the Company's first-run answer: null while its Owner has not answered. */
 company:{id:string,slug:string,name:string,work_mode:string|null},
 companies:{slug:string,name:string}[],
 name:string,role:string,canWrite:boolean,
 /** Whether the reader made the install (#915, #917): Update ready, Update now and Backup are theirs alone. */
 installOwner:boolean,
 people:{id:string,name:string,photo:string|null}[],faces:{id:string,name:string,photo:string|null}[],reduceMotion:boolean,
 /** The Agents the reader sees, the main one first; `fresh` marks one Lead made at their request until they open it (#13). */
 agents:{id:string,connection_id:string,name:string,is_default:boolean,fresh:boolean}[],
 states:Record<string,AgentFaceState>,chats:SidebarChat[]|null,looks:CompanyLooks,team:Record<string,string>|null,
 /** The Add-ons on for the Company, and when they were read: null when that read failed. */
 addons:{on:string[],at:number|null},
 view:{known:boolean,view:unknown,revision:number},
 /** What is paused of the Company's Agents (#5938); null when it could not be read, which the sidebar's poll puts right. */
 pauses:Paused[]|null,
 /** What waits on the reader and what they decided; null when it could not be read. */
 waiting:number|null,done:{count:number,more:boolean}|null,
 /** Whether this install runs the Plan board. */
 planBoard:boolean,
 /** The ready-made roles an Administrator's search box finds; null for any other Role. */
 readyRoles:ReturnType<typeof readyRoleNames>|null,
 version:string,
 /** The panels as the person left them on this device (lib/panel-cookies.ts). */
 kept:{rest:boolean,work:boolean,details:boolean,tabs:boolean,widths?:PanelWidths},
};

// The view the frame draws when its read failed: the default, not known, so the kept one is read before a change is kept.
const unknownView={known:false,view:null,revision:0};

// The sidebar's reads: they go out together, as a page's own do, each one round trip (decision 0042).
// Every Agent's state for this reader (#699) is read in one call beside the Agents themselves; a failed read leaves them
// idle, and the sidebar's poll (app/sidebar-live) follows it from there. The Company's looks are read here once for every
// face under the Shell (#697). Each comes with the
// Company's page reads, asked with the sign-in check (lib/company-page-reads, #3672), and is read on its own only when
// those failed: the Conversations and the Agents the reader is shown (lib/conversation-list), the team chats they opened
// (lib/team-chat) and what waits on them (lib/approval-queue) find it there too.
// The reader is the one the request's own sign-in check names (lib/supabase signedInUser, asked once per request), never an argument a caller may leave out.
const sidebarReads=async(id:string)=>{
 const db=await supabase();
 // The render's own id goes with its owner read (#3591, lib/open-turns-read.mjs).
 const render=renderOf(await headers());
 const [reads,{data:{user}}]=await Promise.all([companyPageReads(db,id),signedInUser()]);
 return Promise.all([
  sidebarAgents(db,id),
  agentFaceStates(db,id,undefined,render,reads?.faces).then(({states})=>states),
  recentChats(db,id,user?.id),
  companyLooks(db,id,reads?.looks),
  // The Team chats with something new for this reader (#1028), marked on their Agents' faces, from the same session-list reads as the recent chats.
  teamChatMarks(db,id).catch(()=>null),
  // The Add-ons on for this Company (#1367): each has its navigation entry while it is on, and none otherwise. `at` is when
  // they were read, null when the read failed: what the Add-ons page told the sidebar gives way only to a read (app/sidebar-addons, #3141).
  (reads?Promise.resolve({data:reads.addons_on,error:null}):db.rpc('addons_on',{c:id})).then(({data,error})=>!error&&Array.isArray(data)?{on:data as string[],at:Date.now()}:{on:[],at:null}),
  // The reader's own view of the sidebar (#3426): how they sort, group and filter it and which sections show, with its
  // revision (#3489), which each save names. A read that failed draws the default but is not known: before their first
  // change is kept, the view kept for them is read again, so a default drawn for a failed read never replaces the
  // choices they keep (app/sidebar-view).
  sidebarViewKept(db,id).then(({data,error})=>{ const kept=data as {view:unknown,revision:number}|null; return error||!kept?unknownView:{known:true,view:kept.view,revision:kept.revision}; },()=>unknownView),
  companyPauses(db,id).then(({data,error})=>error?null:data),
 ]);
};
// The count of what waits on the reader (#841) and the items they decided (#3997), shown as Inbox's Done count: numbers, since
// a Promise handed to a client component is drawn as its fallback while the page hydrates, and the server's pill already
// holds the count (#2392).
const waitingCount=async(id:string,person:string)=>approvalQueue(await supabase(),id,person).then(({waiting,available})=>available?waiting:null,()=>null);
const doneCount=async(id:string,person:string)=>doneQueue(await supabase(),id,person).then(done=>({count:done.items.length,more:done.more}),()=>null);
const keptPanels=(person:string)=>cookies().then(jar=>({rest:jar.get(panelCookies.rest)?.value!=='0',work:jar.get(panelCookies.work)?.value==='1',widths:keptWidths(name=>jar.get(name)?.value),details:jar.get(panelCookies.details)?.value!=='0',tabs:jar.get(tabsCookie)?.value===person}),()=>({rest:true,work:false,details:true,tabs:false}));

/** All that the frame of a Company's pages is drawn from (#5783): the Company's layout draws it, and GET /api/screens/frame answers it. */
export async function frameScreen({slug}:{slug:string}):Promise<ScreenRead<FrameScreen>> {
 // Every read of the reader's goes out with the sign-in check (#3672): companyOf starts the Company's page reads, named by
 // its address (lib/company-page-reads), and the frame's and the reader's Role take their parts from them once the check
 // names the person. The frame's own start as soon as the Company is found among the reader's own, beside the reads of
 // the reader's Role rather than after them; each is the reader's own, which the database checks as before.
 const of=await companyOf(slug);
 const own=of?.company?Promise.all([sidebarReads(of.company.id),waitingCount(of.company.id,of.user.id),doneCount(of.company.id,of.user.id),keptPanels(of.user.id)]):null;
 own?.catch(()=>undefined);
 const {reader,ends}=await screenReader(slug,`/c/${slug}`);
 if(ends) return ends;
 if(!own) return {kind:'missing'};
 const {company,role,user}=reader;
 const [[agents,states,chats,looks,team,addons,view,pauses],waiting,done,kept]=await own;
 markOpen('sidebar');
 return {kind:'screen',person:user.id,data:{
  company:{id:company.id,slug:company.slug,name:company.name,work_mode:company.work_mode},
  companies:reader.companies.map(({slug:at,name})=>({slug:at,name})),
  name:reader.person?.name||user.email||'',role,canWrite:reader.canWrite,installOwner:reader.installOwner,
  people:reader.people,faces:reader.faces,reduceMotion:reader.person?.reduceMotion===true,
  agents:agents.map(agent=>({id:agent.id,connection_id:agent.connection_id,name:agent.name,is_default:!!agent.is_default,fresh:isNewFor(agent,user.id)})),
  states,chats,looks,team,addons,view,pauses,waiting,done,planBoard:planBoardRuns(),
  readyRoles:roleAtLeast(role,'owner')?readyRoleNames():null,version:process.env.GTMWORKS_VERSION||'source',kept,
 }};
}
