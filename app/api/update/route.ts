import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { checkUpdate, updateSource } from '@/lib/updates.mjs';
import { shippedWhatsNew } from '@/lib/whats-new.mjs';

// Update ready (#442, #917), for the install owner: the newer gtmworks on this install's channel, if there is one, the day
// the reader joined and what's new as this build ships it (app/update-ready.tsx reads both for What's new; the server
// reads the list from its files, #1231). An update is install-wide, so the answer names no Company. One check serves
// every reader: an answer is kept an hour and a failed check five minutes, so GitHub is asked rarely and an offline
// install does not wait on every page; a failure answers no update and shows nothing. A source the install names
// (GTMWORKS_UPDATE_SOURCE, the browser suite's fake) is asked every time, so no answer outlives it.
export const dynamic = 'force-dynamic';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const hour=3600_000, fiveMinutes=300_000;
let kept:{until:number,update:ReturnType<typeof checkUpdate>}|undefined;
// The Plan board Add-on this build pins (#1546), written beside its release sources (Dockerfile): a main build whose only
// difference is another Add-on is still an update (#3410). A build with none (a source checkout) names nothing.
const ownAddon=()=>{ try { return readFileSync(join(process.cwd(),'release-source','plan-board-image'),'utf8').trim(); } catch { return ''; } };
function newest() {
 const named=!!process.env.GTMWORKS_UPDATE_SOURCE;
 if(!kept||Date.now()>=kept.until) {
  const checked=checkUpdate({installed:process.env.GTMWORKS_VERSION,local:shippedWhatsNew(),source:updateSource(process.env.GTMWORKS_UPDATE_SOURCE),addon:ownAddon()});
  const mine=kept={until:named?0:Date.now()+hour,update:checked.catch(()=>null)};
  checked.catch(()=>{ mine.until=named?0:Date.now()+fiveMinutes; });
 }
 return kept.update;
}
export async function GET() {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'notAllowed'},401);
  // Install-wide, so no Company is named: the install owner alone (#917).
  if(!await routeAllowed(db,'app/api/update/route.ts','GET',undefined,user.id)) return reply({error:'notAllowed'},403);
  return reply({joined:user.created_at,update:await newest(),shipped:shippedWhatsNew()});
 } catch { return reply({error:'failed'},502); }
}
