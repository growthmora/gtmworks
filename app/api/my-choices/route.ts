import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';

// The person's own Reduce motion and Show suggested actions (#3704, Settings › Your account), kept on their own row
// (public.set_my_choices) so they follow them to every device, and read by gtmworks's own pages and passed to the Plan board
// frame; and When an Agent answers (#5081, public.set_answers_told), on its own. Only what is sent changes. `person` says whose page sent it: another tab may have signed someone else in since, and
// that page's choices are not theirs (409), as for Your profile.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function PUT(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'notAllowed'},403);
  if(await routePermission(db,'app/api/my-choices/route.ts','PUT',null,user.id)!=='allowed') return reply({error:'notAllowed'},403);
  const raw=await request.text(); if(raw.length>500) return reply({error:'accountChoicesNotSaved'},400);
  const body=JSON.parse(raw);
  if(body.person!==user.id) return reply({error:'profileOtherPerson'},409);
  if(body.answersTold!==undefined) {
   if(typeof body.answersTold!=='boolean') return reply({error:'accountChoicesNotSaved'},400);
   const {data,error}=await db.rpc('set_answers_told',{told:body.answersTold});
   return error?reply({error:'accountChoicesNotSaved'},500):reply({answersTold:data});
  }
  const flag=(value:unknown)=>typeof value==='boolean'?value:value===undefined?null:undefined;
  const reduce=flag(body.reduceMotion), suggestions=flag(body.showSuggestions);
  if(reduce===undefined||suggestions===undefined||(reduce===null&&suggestions===null)) return reply({error:'accountChoicesNotSaved'},400);
  const {data,error}=await db.rpc('set_my_choices',{new_reduce_motion:reduce,new_show_suggestions:suggestions});
  if(error) return reply({error:'accountChoicesNotSaved'},500);
  return reply(data as object);
 } catch { return reply({error:'accountChoicesNotSaved'},400); }
}
