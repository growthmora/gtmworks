import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { pushInstall } from '@/lib/push-devices.mjs';

// A Company's open alerts for its Administrators (#4438): what stopped its Agents and needs a person, which the worker
// keeps (lib/company-alerts.mjs), and one or all of them marked read or unread by the Administrator for themselves.
// Reading one never ends it: it leaves the answer when its fault is over, or, for a request from outside that may never be
// sent again, when an Administrator marks it handled (#4440). Only an Administrator of that Company is answered, here and
// again in the database (administrator_alerts, mark_administrator_alerts, handle_administrator_alert). `device` is
// whether any browser of theirs is sent the same alerts with gtmworks closed (#4439), and null when that is not known or the
// install sends none.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function asked(request:NextRequest,method:'GET'|'POST',company:unknown) {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {refused:reply({error:'alertsNotAllowed'},401)} as const;
 if(!isUuid(company)) return {refused:reply({error:'alertsInvalid'},400)} as const;
 const allowed=await routePermission(db,'app/api/company-alerts/route.ts',method,company,user.id);
 if(allowed!=='allowed') return {refused:reply({error:allowed==='failed'?'alertsFailed':'alertsNotAllowed'},allowed==='failed'?503:403)} as const;
 return {db,company} as const;
}
/** Whether the Administrator turned notifications on in any browser for the Company (has_push_subscription). */
async function device(db:Awaited<ReturnType<typeof supabase>>,company:string):Promise<boolean|null> {
 if(!pushInstall()) return null;
 const {data,error}=await db.rpc('has_push_subscription',{c:company});
 if(error) logActionFailure('companyAlerts',error);
 return error?null:data===true;
}
/** The open alerts as they are now, or the refusal of the call before them. */
async function answer(db:Awaited<ReturnType<typeof supabase>>,company:string,before:{code?:string}|null=null) {
 const [{data,error},on]=before?[{data:null,error:before},null]:await Promise.all([db.rpc('administrator_alerts',{c:company}),device(db,company)]);
 if(!error) return reply({alerts:data,device:on});
 if(error.code==='42501') return reply({error:'alertsNotAllowed'},403);
 logActionFailure('companyAlerts',error);
 return reply({error:'alertsFailed'},502);
}
export async function GET(request:NextRequest) {
 try {
  const from=await asked(request,'GET',request.nextUrl.searchParams.get('company'));
  return 'refused' in from?from.refused:await answer(from.db,from.company);
 } catch(error) { logActionFailure('companyAlerts',error); return reply({error:'alertsFailed'},502); }
}
export async function POST(request:NextRequest) {
 if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'alertsNotAllowed'},403);
 try {
  const raw=await request.text(); let body=null; if(raw.length<=1000) try { body=JSON.parse(raw); } catch { /* answered below */ }
  // `alert` null is every open one, which can be read together but never handled together.
  const handled=body?.handled===true&&body.read===undefined&&isUuid(body.alert);
  if(!handled&&(typeof body?.read!=='boolean'||body.handled!==undefined||body.alert!==null&&!isUuid(body.alert))) return reply({error:'alertsInvalid'},400);
  const from=await asked(request,'POST',body.company);
  if('refused' in from) return from.refused;
  const {error}=handled?await from.db.rpc('handle_administrator_alert',{c:from.company,alert:body.alert})
   :await from.db.rpc('mark_administrator_alerts',{c:from.company,alert:body.alert,is_read:body.read});
  return await answer(from.db,from.company,error);
 } catch(error) { logActionFailure('companyAlerts',error); return reply({error:'alertsFailed'},502); }
}
