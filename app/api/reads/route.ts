import { NextRequest, NextResponse, after } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readsTogetherLine } from '@/lib/diagnostics.mjs';
import { asOneRequest } from '@/lib/one-request.mjs';
import { mostTogether, readOf } from '@/lib/together.mjs';
import { GET as boards } from '@/app/api/board/every/route';
import { GET as projects } from '@/app/api/projects/route';
import { GET as labels } from '@/app/api/conversation-labels/route';
import { GET as alerts } from '@/app/api/company-alerts/route';
import { GET as mentions } from '@/app/api/team-chat-mentions/route';
import { GET as parts } from '@/app/api/settings-parts/route';
import { GET as conversations } from '@/app/api/conversations/route';
import { GET as options } from '@/app/api/conversation-options/route';
import { GET as screen } from '@/app/api/agent-screen/route';
import { GET as routines } from '@/app/api/agent-routines/route';
import { GET as permissions } from '@/app/api/agent-permissions/route';
import { GET as apps } from '@/app/api/company-apps/route';

// Several of the app's own reads in one request (#4510; lib/together.mjs says which, and why). Each is answered by its own
// route, called here with the same cookie: it checks the person, their Role and what they may see as it does when asked
// alone, and its refusal is that read's answer and no other's. What they share for this one request is the client, who is
// signed in, their Role in each Company and the Agents they see (lib/one-request.mjs, lib/shared-reads.mjs).
//
// The answer is a line for each read as it lands: `<which> <status> <its answer>`.
const file='app/api/reads/route.ts';
const routes:Record<string,(request:NextRequest)=>Promise<Response|undefined>>={
 '/api/board/every':boards,'/api/projects':projects,'/api/conversation-labels':labels,'/api/company-alerts':alerts,'/api/team-chat-mentions':mentions,'/api/settings-parts':parts,
 '/api/conversations':conversations,'/api/conversation-options':options,'/api/agent-screen':screen,'/api/agent-routines':routines,'/api/agent-permissions':permissions,'/api/company-apps':apps,
};
// Reads answered one after another: each resumes a chat's session on the Engine (app/conversation/chat-options.tsx).
const inTurn='/api/conversation-options';
const reply=(body:object,status:number)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export const GET=(request:NextRequest)=>asOneRequest(async()=>{
 const began=performance.now();
 try {
  const asked=request.nextUrl.searchParams.getAll('read').map(readOf);
  if(!asked.length||asked.length>mostTogether||!asked.every(url=>url!==null&&Object.hasOwn(routes,url.pathname))) return reply({error:'readsInvalid'},400);
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user||!await routeAllowed(db,file,'GET',null,user.id)) return reply({error:'readsNotAllowed'},401);
  const text=new TextEncoder(); const authMs=performance.now()-began;
  const read:{url:URL,status:number,ms:number}[]=[]; let over=()=>{}; const ended=new Promise<void>(done=>{ over=done; });
  after(async()=>{ await ended; console.log(readsTogetherLine({ms:performance.now()-began,authMs,reads:read})); });
  const answer=async(url:URL,which:number,send:(line:Uint8Array)=>void)=>{
   const from=performance.now(); let line=`${which} 500 {}`,status=500;
   try {
    const address=request.nextUrl.clone(); address.pathname=url.pathname; address.search=url.search;
    const response=await routes[url.pathname](new NextRequest(address,{headers:request.headers,signal:request.signal}));
    if(response) { line=`${which} ${response.status} ${(await response.text()).replaceAll('\n',' ')}`; status=response.status; }
   } catch { /* A route answers its own failures; one that threw is that read's alone. */ }
   read.push({url,status,ms:performance.now()-from}); send(text.encode(`${line}\n`));
  };
  const body=new ReadableStream<Uint8Array>({
   async start(controller) {
    let open=true;
    const send=(line:Uint8Array)=>{ if(open) try { controller.enqueue(line); } catch { open=false; } };
    let turn=Promise.resolve();
    await Promise.all(asked.map((url,which)=>url!.pathname===inTurn?turn=turn.then(()=>request.signal.aborted?undefined:answer(url!,which,send)):answer(url!,which,send)));
    over(); if(open) try { controller.close(); } catch { /* The browser left. */ }
   },
  });
  // Text, so the server compresses it as it compresses the routes' own answers; the gateway sends each line on as it comes.
  return new Response(body,{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'}});
 } catch { return reply({error:'readsFailed'},500); }
});
