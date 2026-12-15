import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { sidebarView } from '@/lib/sidebar.mjs';
import { isUuid } from '@/lib/uuid.mjs';

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

// The person's own view of the sidebar in a Company (#3426): kept for them on the server (public.sidebar_views), so the
// same person on another browser or device sees the same view. Read and written as the signed-in person, whose row
// alone the two functions touch; any Member, a Viewer too, since everyone reads the sidebar. A view is read whole
// (lib/sidebar.mjs sidebarView), so what is kept is only ever choices the sidebar knows; `view: null` is Reset view.
// `person` is the one the asking page was drawn for: after another tab signed in as someone else, that page reads and
// keeps nothing (as the sidebar's poll, app/api/sidebar), so its saves never change the view of the person signed in now.
async function allowed(method:'GET'|'PUT',company:unknown,person:unknown) {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {refused:reply({error:'signedOut'},401)};
 if(!isUuid(company)||!isUuid(person)) return {refused:reply({error:'sidebarInvalid'},400)};
 if(person!==user.id) return {refused:reply({error:'readerChanged'},409)};
 const permission=await routePermission(db,'app/api/sidebar/view/route.ts',method,company,user.id);
 if(permission==='failed') return {refused:reply({error:'sidebarUnavailable'},503)};
 if(permission==='refused') return {refused:reply({error:'sidebarRefused'},404)};
 return {db,company:company as string};
}

export async function GET(request:NextRequest) {
 try {
  const checked=await allowed('GET',request.nextUrl.searchParams.get('company'),request.nextUrl.searchParams.get('person'));
  if('refused' in checked) return checked.refused;
  const {data,error}=await checked.db.rpc('sidebar_view',{c:checked.company});
  if(error) return reply({error:'sidebarUnavailable'},503);
  return reply({view:sidebarView(data)});
 } catch { return reply({error:'sidebarUnavailable'},503); }
}

export async function PUT(request:NextRequest) {
 try {
  const body=await request.json().catch(()=>null) as {company?:unknown,person?:unknown,view?:unknown}|null;
  if(!body||typeof body!=='object'||!('view' in body)) return reply({error:'sidebarInvalid'},400);
  const checked=await allowed('PUT',body.company,body.person);
  if('refused' in checked) return checked.refused;
  const view=body.view===null?null:sidebarView(body.view);
  const {data,error}=await checked.db.rpc('set_sidebar_view',{c:checked.company,chosen:view});
  if(error) return reply({error:'sidebarViewNotSaved'},503);
  if(data!==true) return reply({error:'sidebarRefused'},404);
  return reply({view:view??sidebarView(null)});
 } catch { return reply({error:'sidebarViewNotSaved'},503); }
}
