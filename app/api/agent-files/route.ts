import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { agentFileDelete, agentLibrary } from '@/lib/agent-files.mjs';

// The Library of an Agent (#194, #353, #1141): one folder of one of its own Engine profile's three roots — the work
// folder, the generated images folder or the generated videos folder — each entry with its name, whether it is a folder, its size and its time. The Owner and
// Managers read it, checked here on the server (the permission table) and again by the database; a Contributor or a
// Viewer is refused. The Agent is named by its id only and the database says which profile is its (company_app_agents),
// so a hidden Agent and another Company's Agent are not found. The root is one of three names, `work`, `images` and
// `videos`, and anything else is refused here before the Engine is asked. No answer carries an Engine address or a path on its disk,
// and nothing of the request or the Engine is logged.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'agentLibraryNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  const agent=request.nextUrl.searchParams.get('agent');
  const folder=request.nextUrl.searchParams.get('folder')??'';
  const root=request.nextUrl.searchParams.get('root')??'work';
  if(typeof company!=='string'||!uuid.test(company)||typeof agent!=='string'||!uuid.test(agent)) return reply({error:'agentLibraryInvalid'},400);
  if(root!=='work'&&root!=='images'&&root!=='videos') return reply({error:'agentLibraryInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-files/route.ts','GET',company,user.id)) return reply({error:'agentLibraryNotAllowed'},403);
  const read=await agentLibrary(db,{company,agent,folder,root});
  if(read.state==='found') return reply({folder,entries:read.entries});
  if(read.state==='invalid') return reply({error:'agentLibraryInvalid'},400);
  if(read.state==='missing') return reply({error:'agentLibraryMissing'},404);
  return reply({error:'agentLibraryUnreadable'},read.state==='refused'?502:503);
 } catch { return reply({error:'agentLibraryFailed'},500); }
}

// A person deletes one file or one empty folder of the Agent's generated images or videos folder (#1260): the same people
// as read the Library, checked here (the permission table) and again by the database (check_library_change), and one
// Activity log row names who did it and the path. The body is JSON, from this site only. The root is `images` or
// `videos`: the work folder has no Engine route that writes it (docs/engine-probes/library-writes.md), and is refused
// here with any other root before the Engine is asked; the folder and the name pass #194's path guard in the driver.
// The answer carries no path: a name gone since the folder was read is missing (404), a folder still holding files is
// `agentLibraryNotEmpty` (409).
export async function DELETE(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'agentLibraryNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'agentLibraryNotAllowed'},403);
  const raw=await request.text(); if(raw.length>2000) return reply({error:'agentLibraryInvalid'},400);
  type Body={company?:unknown,agent?:unknown,root?:unknown,folder?:unknown,name?:unknown};
  let body:Body|null=null;
  try { const read=JSON.parse(raw) as unknown; body=read&&typeof read==='object'?read as Body:null; } catch { body=null; }
  if(!body||typeof body.company!=='string'||!uuid.test(body.company)||typeof body.agent!=='string'||!uuid.test(body.agent)) return reply({error:'agentLibraryInvalid'},400);
  if(body.root!=='images'&&body.root!=='videos') return reply({error:'agentLibraryInvalid'},400);
  if(body.folder!==undefined&&typeof body.folder!=='string'||typeof body.name!=='string') return reply({error:'agentLibraryInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-files/route.ts','DELETE',body.company,user.id)) return reply({error:'agentLibraryNotAllowed'},403);
  const done=await agentFileDelete(db,{company:body.company,agent:body.agent,folder:body.folder??'',name:body.name,root:body.root});
  if(done.state==='deleted') return reply({deleted:true});
  if(done.state==='invalid') return reply({error:'agentLibraryInvalid'},400);
  if(done.state==='missing') return reply({error:'agentLibraryMissing'},404);
  if(done.state==='notAllowed') return reply({error:'agentLibraryNotAllowed'},403);
  if(done.state==='notEmpty') return reply({error:'agentLibraryNotEmpty'},409);
  if(done.state==='failed') return reply({error:'agentLibraryFailed'},500);
  return reply({error:'agentLibraryUnreadable'},done.state==='refused'?502:503);
 } catch { return reply({error:'agentLibraryFailed'},500); }
}
