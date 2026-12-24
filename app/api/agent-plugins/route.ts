import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { installCompanyAgentPlugin, readAgentPluginsOf, removeCompanyAgentPlugin, switchCompanyAgentPlugin } from '@/lib/company-agent-plugins.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// An Agent's plugins from Hermes's own catalogue (#4564). GET: which it has, for any Member who sees the Agent: the box a reply
// left asks whether its plugin is there by now. POST `action` (install, switch, remove): an Administrator's alone, checked here and
// again by the database for the person of this session, whatever the request says. The keys typed in the box are in the request's
// body: they go to the Agent's Engine and are in no answer, log or error of this route.
const file='app/api/agent-plugins/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
// An act's own ends (on, off, removed) are answers, a plugin that did not run included. Anything else is an error by its state's name.
const statuses:Record<string,number>={invalid:400,notAllowed:403,missing:404,notOwn:409,noEngine:409,exists:409,heldOff:409,older:409,kept:422,unreachable:503};
function answer({state,why,said}:{state:string,why?:string,said?:string}) {
 if(['on','off','removed'].includes(state)) return reply({state,...(why?{why}:{})});
 if(state==='older') return reply({error:'agentsOlder'},409);
 return reply({error:`agentPlugin${state[0].toUpperCase()}${state.slice(1)}`,...(why?{why}:{}),...(said?{said}:{})},statuses[state]??502);
}
async function signedIn(company:unknown,method:'GET'|'POST') {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {db,refused:reply({error:'agentPluginNotAllowed'},401)};
 if(!isUuid(company)) return {db,refused:reply({error:'agentPluginInvalid'},400)};
 if(!await routeAllowed(db,file,method,company,user.id)) return {db,refused:reply({error:'agentPluginNotAllowed'},403)};
 return {db,refused:null};
}
export async function GET(request:NextRequest) {
 try {
  const asked=request.nextUrl.searchParams; const company=asked.get('company');
  const {db,refused}=await signedIn(company,'GET');
  if(refused) return refused;
  const read=await readAgentPluginsOf(db,{company:company!,agent:asked.get('agent')});
  return read.state==='found'?reply({own:read.own,plugins:read.plugins}):answer(read);
 } catch { return reply({error:'agentPluginFailed'},502); }
}
export async function POST(request:NextRequest) {
 try {
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'agentPluginNotAllowed'},403);
  const raw=await request.text(); if(raw.length>200_000) return reply({error:'agentPluginInvalid'},400);
  let body; try { body=JSON.parse(raw); } catch { return reply({error:'agentPluginInvalid'},400); }
  const {db,refused}=await signedIn(body?.company,'POST');
  if(refused) return refused;
  const which={company:body.company as string,agent:body.agent,plugin:body.plugin};
  if(body.action==='install') return answer(await installCompanyAgentPlugin(db,{...which,commit:body.commit,keys:body.keys??{}}));
  if(body.action==='switch') return answer(await switchCompanyAgentPlugin(db,{...which,on:body.on}));
  if(body.action==='remove') return answer(await removeCompanyAgentPlugin(db,which));
  return reply({error:'agentPluginInvalid'},400);
 } catch { return reply({error:'agentPluginFailed'},502); }
}
