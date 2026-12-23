import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { installCompanySkillHub, readCompanySkillHub, readCompanySkillHubSkill, removeCompanySkillHub, searchCompanySkillHub, updateCompanySkillHub } from '@/lib/company-skill-hub.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Skills screen's hub (#1259): an Administrator searches the Engine's skills hub (`search`), reads one Skill with the
// Engine's scan before any install (`skill`), and reads which hub Skills the Company and each Agent hold, with their
// updates (no `search` and no `skill`; `check=false` reads each place's own record alone, at once); and installs one for an Agent or for the Company, takes its update, or removes it
// (POST `action`). lib/company-skill-hub.mjs asks the database again whether the person is an Administrator before the
// Engine is asked, and logs each change the Engine confirms. A Member who is not an Administrator is refused here.
const file='app/api/skill-hub/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
// Each state the service answers, with its status; the error code is the state's.
const statuses:Record<string,number>={found:200,installed:200,updated:200,removed:200,invalid:400,notAllowed:403,notOwn:404,absent:404,
 exists:409,shared:409,current:409,edited:409,noEngine:409,refused:422,unreachable:503};
function answer({state,...body}:{state:string,[key:string]:unknown}) {
 // The running Engine's plugin does not read or update hub Skills yet (#4491): every place says that in one line.
 if(state==='older') return reply({error:'agentsOlder'},409);
 const status=statuses[state]??502;
 return status===200?reply({state,...body}):reply({error:`skillHub${state[0].toUpperCase()}${state.slice(1)}`,...(body.name?{name:body.name}:{})},status);
}
async function signedIn(company:unknown,method:'GET'|'POST') {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {db,refused:reply({error:'skillHubNotAllowed'},401)};
 if(!isUuid(company)) return {db,refused:reply({error:'skillHubInvalid'},400)};
 if(!await routeAllowed(db,file,method,company,user.id)) return {db,refused:reply({error:'skillHubNotAllowed'},403)};
 return {db,refused:null};
}
export async function GET(request:NextRequest) {
 try {
  const asked=request.nextUrl.searchParams; const company=asked.get('company');
  const {db,refused}=await signedIn(company,'GET');
  if(refused) return refused;
  const search=asked.get('search'); const skill=asked.get('skill');
  return answer(search!==null?await searchCompanySkillHub(db,{company:company!,query:search})
   :skill!==null?await readCompanySkillHubSkill(db,{company:company!,identifier:skill})
   :await readCompanySkillHub(db,{company:company!,check:asked.get('check')!=='false'}));
 } catch { return reply({error:'skillHubFailed'},502); }
}
export async function POST(request:NextRequest) {
 try {
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'skillHubNotAllowed'},403);
  const raw=await request.text(); if(raw.length>2000) return reply({error:'skillHubInvalid'},400);
  let body; try { body=JSON.parse(raw); } catch { return reply({error:'skillHubInvalid'},400); }
  const {db,refused}=await signedIn(body?.company,'POST');
  if(refused) return refused;
  const place={company:body.company as string,agent:body.agent};
  if(body.action==='install') return answer(await installCompanySkillHub(db,{...place,identifier:body.identifier}));
  if(body.action==='update') return answer(await updateCompanySkillHub(db,{...place,name:body.name,force:body.force??false}));
  if(body.action==='remove') return answer(await removeCompanySkillHub(db,{...place,name:body.name}));
  return reply({error:'skillHubInvalid'},400);
 } catch { return reply({error:'skillHubFailed'},502); }
}
