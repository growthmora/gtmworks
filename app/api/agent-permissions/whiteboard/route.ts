import { NextResponse, type NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { isPrint, isRoutineId } from '@/lib/routine-print.mjs';
import { allowRoutineAgain, giveBoardPermission, permissionRefusal, readBoardPermissions, takeBackPermission } from '@/lib/whiteboard-permissions.mjs';

// An Agent's standing permissions for a whiteboard (#5427, ADR 0100): read by whoever sees the Agent; given, allowed again and taken back
// by an Administrator, signed in here. The database checks each again, and that no Agent and no Outside assistant asks in their name.
const file='app/api/agent-permissions/whiteboard/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refused=(word:unknown,fault:unknown=word)=>{
 const known=permissionRefusal(word); if(known) return reply({error:known.error},known.status);
 logActionFailure('agent whiteboard permission',fault); return reply({error:'permissionFailed'},500);
};
const ended=(done:object)=>'refused' in done?refused(done.refused):'error' in done?refused((done.error as {message?:string}|null)?.message,done.error):reply(done);
async function caller(method:'GET'|'POST',company:unknown,agent:unknown) {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {no:reply({error:'permissionNotAllowed'},401)} as const;
 if(!isUuid(company)||!isUuid(agent)) return {no:refused('permissionInvalid')} as const;
 const allowed=await routePermission(db,file,method,company,user.id);
 return allowed==='allowed'?{db,company,agent} as const:{no:refused(allowed==='failed'?'permissionFailed':'permissionNotAllowed')} as const;
}
export async function GET(request:NextRequest) {
 try {
  const query=request.nextUrl.searchParams;
  const asked=await caller('GET',query.get('company'),query.get('agent')); if('no' in asked) return asked.no;
  const read=await readBoardPermissions(asked.db,{company:asked.company,agent:asked.agent,choices:query.get('choices')==='1'});
  if('error' in read) return ended(read);
  return read.state==='found'?reply(read):refused(read.state==='missing'?'permissionNoAgent':'permissionFailed');
 } catch(error) { return refused(null,error); }
}
type Shown={id:string,print:string};
const isShown=(value:unknown):value is Shown=>{ const one=value as Shown|null; return isRoutineId(one?.id)&&isPrint(one?.print); };
export async function POST(request:NextRequest) {
 try {
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return refused('permissionNotAllowed');
  const raw=await request.text(); const body=raw.length>32000?null:await Promise.resolve(raw).then(JSON.parse).catch(()=>null) as Record<string,unknown>|null;
  const asked=await caller('POST',body?.company,body?.agent); if('no' in asked) return asked.no;
  const {db,company,agent}=asked;
  if(body?.action==='give') {
   const {board,writes,words='',routines}=body;
   if(!isUuid(board)||typeof writes!=='boolean'||typeof words!=='string'||words.length>2000||!Array.isArray(routines)||!routines.length||!routines.every(isShown)) return refused('permissionInvalid');
   return ended(await giveBoardPermission(db,{company,agent,board,writes,words,routines:routines.map(({id,print})=>({id,print}))}));
  }
  if(!isUuid(body?.permission)) return refused('permissionInvalid');
  if(body.action==='again'&&isShown(body.routine)) return ended(await allowRoutineAgain(db,{company,agent,permission:body.permission,routine:body.routine}));
  if(body.action==='take back') return ended(await takeBackPermission(db,{company,permission:body.permission}));
  return refused('permissionInvalid');
 } catch(error) { return refused(null,error); }
}
