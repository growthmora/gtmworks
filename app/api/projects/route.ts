import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { actOnProject, generateIdea, projectFolders, readIdea, sidebarProjects, writeIdea } from '@/lib/conversation-projects.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const answer=(done:object)=>'error' in done?reply({error:(done as {error:string}).error},Number((done as {status?:unknown}).status)||500):reply(done);

// A person's projects (#1497): an Agent's folder opened as a project, the projects in the sidebar, and a project's idea
// (IDEA.md). Each is the Engine's own and is reached through lib/conversation-projects.mjs, which checks that the person
// writes Conversations in the Company, that its Conversations run on the Engine's socket, and that they see the Agent.
// This route only checks the request's shape and turns refusals into answers; nothing of a project is stored here.
// GET ?company=: the sidebar's projects. &intent=folders&agent=&folder=: the picker's folders. &intent=idea&agent=&id=: the idea.
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'projectNotAllowed'},401);
  const asked=request.nextUrl.searchParams;
  const company=asked.get('company');
  if(!isUuid(company)) return reply({error:'projectInvalid'},400);
  // A read for another reader than the one signed in now (another tab changed the account) gets nothing: the page
  // keeps what it shows and keeps nothing under this reader's key.
  const person=asked.get('person');
  if(person!==null&&person!==user.id) return reply({error:'readerChanged'},409);
  if(!await routeAllowed(db,'app/api/projects/route.ts','GET',company,user.id)) return reply({error:'projectNotAllowed'},403);
  const intent=asked.get('intent');
  if(intent===null) return answer(await sidebarProjects(db,{company,person:user.id}));
  if(intent==='folders') return answer(await projectFolders(db,{company,agent:asked.get('agent'),folder:asked.get('folder')??''}));
  if(intent==='idea') return answer(await readIdea(db,{company,agent:asked.get('agent'),id:asked.get('id')}));
  return reply({error:'projectInvalid'},400);
 } catch {
  logActionFailure('projects',new Error('Projects read failed')); return reply({error:'projectUnavailable'},503);
 }
}

// POST {company, agent, act, …}: make (folder), rename (id, name), colour (id, color), active and hidden (id, on), delete
// (id), idea (id, text, and `was`, the idea it was written over) and generate (id). Each comes from this site only (crossSiteWrite), with a body type a form cannot
// send, as the Library's writes do (app/api/agent-files). The body may be up to six times the idea's own limit, the most
// JSON's escaping can add (\u0000 for one byte); writeIdea keeps the idea itself to its limit.
export async function POST(request:NextRequest) {
 try {
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'projectNotAllowed'},403);
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'projectNotAllowed'},401);
  const raw=await request.text(); if(raw.length>6*64*1024+4096) return reply({error:'projectIdeaTooLong'},413);
  let body:Record<string,unknown>; try { body=JSON.parse(raw); } catch { return reply({error:'projectInvalid'},400); }
  if(!body||typeof body!=='object'||!isUuid(body.company)) return reply({error:'projectInvalid'},400);
  const company=body.company as string;
  if(!await routeAllowed(db,'app/api/projects/route.ts','POST',company,user.id)) return reply({error:'projectNotAllowed'},403);
  const at={company,agent:body.agent};
  switch(body.act) {
  case 'idea': return answer(await writeIdea(db,{...at,id:body.id,text:body.text,was:body.was}));
  case 'generate': return answer(await generateIdea(db,{...at,id:body.id}));
  case 'make': return answer(await actOnProject(db,{...at,act:'make',folder:body.folder,name:body.name,color:body.color}));
  case 'rename': return answer(await actOnProject(db,{...at,act:'rename',id:body.id,name:body.name}));
  case 'colour': return answer(await actOnProject(db,{...at,act:'colour',id:body.id,color:body.color}));
  case 'active': case 'hidden': return answer(await actOnProject(db,{...at,act:body.act,id:body.id,on:body.on}));
  case 'delete': return answer(await actOnProject(db,{...at,act:'delete',id:body.id}));
  default: return reply({error:'projectInvalid'},400);
  }
 } catch {
  logActionFailure('projects',new Error('Project change failed')); return reply({error:'projectUnavailable'},503);
 }
}
