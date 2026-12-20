import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { appUrl } from '@/lib/app-origin.mjs';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { finishCompanyAppSignIn } from '@/lib/company-apps.mjs';

// The vendor's way back after an Owner signs in to an app (#30). The Engine's own callback sits on its private listener,
// which the browser cannot reach, so gtmworks hands on the answer (code, state, error, iss) for a sign-in this person
// started and then shows the Company's apps; the Engine's page never reaches the browser. A sign-in Hermes's own
// connections tool started in a Conversation (#1133) sends the person back to that Conversation, where the Agent gave the
// link; a failed one still opens the Apps screen, which says so. The address carries a one-time code: it is never logged,
// and the next page gets no referrer.
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
const go=(path:string)=>NextResponse.redirect(appUrl(path),{status:303,headers});
export async function GET(request:NextRequest,{params}:{params:Promise<{app:string}>}) {
 const {app}=await params;
 let slug:string|null=null, outcome='failed', conversation:string|null=null;
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user||!await routeAllowed(db,'app/api/apps/callback/[app]/route.ts','GET',undefined,user.id)) return go('/');
  const search=request.nextUrl.searchParams;
  const answer=Object.fromEntries(['code','state','error','iss'].flatMap(name=>{ const value=search.get(name); return value===null?[]:[[name,value]]; }));
  ({slug,outcome,conversation=null}=await finishCompanyAppSignIn(db,{person:user.id,app,answer}));
 } catch { outcome='failed'; }
 if(conversation&&slug&&outcome==='connected') return go(`/c/${slug}/conversations/${conversation}`);
 return go(slug?settingsHref(slug,'apps',{app,...(outcome==='failed'?{signin:'failed'}:{})}):'/');
}
