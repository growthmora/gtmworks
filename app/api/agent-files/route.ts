import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { agentFileDelete, agentFileUpload, agentFolderMake, agentLibrary } from '@/lib/agent-files.mjs';
import { libraryUploadLimit } from '@/lib/library-rules.mjs';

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

// A person changes the Agent's Library (#1260, #1263): the same people as read it, checked here (the permission table)
// and again by the database (check_library_change), and one Activity log row names who did it and the path. Every write
// comes from this site only (crossSiteWrite), with a body type a form cannot send. The folder and the name pass #194's
// path guard (lib/engine/files.mjs), so a path that would leave the Agent's folder is refused before the Engine is
// asked. No answer carries a path: a name already there is `agentLibraryExists` (409), a folder still holding files
// `agentLibraryNotEmpty` (409), a file over the upload limit `agentLibraryTooLarge` (413, with the limit), the work
// sandbox not answering `agentLibrarySandboxStopped` (503).
const changed=(state:string,done:string,body:object)=>{
 if(state===done) return reply(body);
 if(state==='invalid') return reply({error:'agentLibraryInvalid'},400);
 if(state==='missing') return reply({error:'agentLibraryMissing'},404);
 if(state==='notAllowed') return reply({error:'agentLibraryNotAllowed'},403);
 if(state==='notEmpty') return reply({error:'agentLibraryNotEmpty'},409);
 if(state==='exists') return reply({error:'agentLibraryExists'},409);
 if(state==='tooLarge') return reply({error:'agentLibraryTooLarge',limit:libraryUploadLimit},413);
 if(state==='sandboxStopped') return reply({error:'agentLibrarySandboxStopped'},503);
 if(state==='failed') return reply({error:'agentLibraryFailed'},500);
 return reply({error:'agentLibraryUnreadable'},state==='refused'?502:503);
};
type Place={company:string,agent:string,folder:string,name:string};
// The signed-in person and the place a JSON write names, or the answer that refuses it.
async function jsonWrite(request:NextRequest,method:'POST'|'DELETE',roots:string[]):Promise<{db:Awaited<ReturnType<typeof supabase>>,place:Place,root:string}|NextResponse> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return reply({error:'agentLibraryNotAllowed'},401);
 if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'agentLibraryNotAllowed'},403);
 const raw=await request.text(); if(raw.length>2000) return reply({error:'agentLibraryInvalid'},400);
 type Body={company?:unknown,agent?:unknown,root?:unknown,folder?:unknown,name?:unknown};
 let body:Body|null=null;
 try { const read=JSON.parse(raw) as unknown; body=read&&typeof read==='object'?read as Body:null; } catch { body=null; }
 if(!body||typeof body.company!=='string'||!uuid.test(body.company)||typeof body.agent!=='string'||!uuid.test(body.agent)) return reply({error:'agentLibraryInvalid'},400);
 const root=body.root===undefined&&method==='POST'?'work':body.root;
 if(typeof root!=='string'||!roots.includes(root)) return reply({error:'agentLibraryInvalid'},400);
 if(body.folder!==undefined&&typeof body.folder!=='string'||typeof body.name!=='string') return reply({error:'agentLibraryInvalid'},400);
 if(!await routeAllowed(db,'app/api/agent-files/route.ts',method,body.company,user.id)) return reply({error:'agentLibraryNotAllowed'},403);
 return {db,root,place:{company:body.company,agent:body.agent,folder:body.folder??'',name:body.name}};
}

// One file or one empty folder of any of the three roots deleted.
export async function DELETE(request:NextRequest) {
 try {
  const asked=await jsonWrite(request,'DELETE',['work','images','videos']);
  if(asked instanceof NextResponse) return asked;
  return changed((await agentFileDelete(asked.db,{...asked.place,root:asked.root})).state,'deleted',{deleted:true});
 } catch { return reply({error:'agentLibraryFailed'},500); }
}

// One folder made in the work folder (#1263).
export async function POST(request:NextRequest) {
 try {
  const asked=await jsonWrite(request,'POST',['work']);
  if(asked instanceof NextResponse) return asked;
  return changed((await agentFolderMake(asked.db,asked.place)).state,'made',{made:true});
 } catch { return reply({error:'agentLibraryFailed'},500); }
}

// One file uploaded to the work folder (#1263): its bytes are the body (application/octet-stream), the place is the
// query (company, agent, folder, name). Its length is named first, so a file over the upload limit is refused before a
// byte of it is read; the body is then read up to that length and no further.
export async function PUT(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'agentLibraryNotAllowed'},401);
  if(request.headers.get('content-type')!=='application/octet-stream'||crossSiteWrite(request.headers)) return reply({error:'agentLibraryNotAllowed'},403);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'), agent=params.get('agent'), folder=params.get('folder')??'', name=params.get('name');
  if(!company||!uuid.test(company)||!agent||!uuid.test(agent)||!name) return reply({error:'agentLibraryInvalid'},400);
  const size=Number(request.headers.get('content-length'));
  if(!request.headers.get('content-length')||!Number.isSafeInteger(size)||size<0) return reply({error:'agentLibraryInvalid'},411);
  if(size>libraryUploadLimit) return reply({error:'agentLibraryTooLarge',limit:libraryUploadLimit},413);
  if(!await routeAllowed(db,'app/api/agent-files/route.ts','PUT',company,user.id)) return reply({error:'agentLibraryNotAllowed'},403);
  const body=await bodyUpTo(request,size);
  if(!body) return reply({error:'agentLibraryInvalid'},400);
  return changed((await agentFileUpload(db,{company,agent,folder,name,body})).state,'uploaded',{uploaded:true});
 } catch { return reply({error:'agentLibraryFailed'},500); }
}
// The body's bytes when there are exactly `size` of them; null for fewer or more.
async function bodyUpTo(request:NextRequest,size:number):Promise<Uint8Array|null> {
 const reader=request.body?.getReader(); if(!reader) return size===0?new Uint8Array(0):null;
 const body=new Uint8Array(size); let at=0;
 for(;;) {
  const {done,value}=await reader.read();
  if(done) break;
  if(at+value.byteLength>size) { await reader.cancel().catch(()=>{}); return null; }
  body.set(value,at); at+=value.byteLength;
 }
 return at===size?body:null;
}
