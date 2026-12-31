import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isTab, mostTabs } from '@/lib/chat-tabs.mjs';
import type { InstallTabs } from '@/lib/open-tabs';
import { isUuid } from '@/lib/uuid.mjs';

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

// The tabs a person has open in a Company, kept for them on the install (#5795, public.open_tabs) so their next device has them:
// addresses in their order, for that person alone, whatever their Role. Written over the list the device last read, `was`, with
// the `revision` the device gives its own; over any other, nothing is written. Either way the answer is what is kept now, which
// the device joins with its own (app/chat-tabs-store.ts). `person` is the one the page was drawn for, as in the sidebar's poll,
// whose answer brings the list to the other devices (app/api/sidebar).
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  const {company,person,was,revision,tabs}=await request.json().catch(()=>null)??{} as Record<string,unknown>;
  if(!isUuid(company)||!isUuid(revision)||was!==null&&!isUuid(was)||!Array.isArray(tabs)||tabs.length>mostTabs||!tabs.every(tab=>typeof tab==='string'&&isTab(tab))) return reply({error:'openTabsInvalid'},400);
  if(person!==user.id) return reply({error:'readerChanged'},409);
  const permission=await routePermission(db,'app/api/open-tabs/route.ts','POST',company,user.id);
  if(permission==='failed') return reply({error:'openTabsUnavailable'},503);
  if(permission==='refused') return reply({error:'openTabsRefused'},404);
  const {data,error}=await db.rpc('keep_open_tabs',{c:company,was,made:revision,tabs});
  if(error) return reply({error:'openTabsUnavailable'},503);
  return data?reply(data as InstallTabs):reply({error:'openTabsRefused'},404);
 } catch { return reply({error:'openTabsUnavailable'},503); }
}
