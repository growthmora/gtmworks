import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { newestBuild } from '@/lib/newest-build';
import { shippedWhatsNew } from '@/lib/whats-new.mjs';

// Update ready (#442, #917), for the install owner: the newer gtmworks on this install's channel, if there is one
// (lib/newest-build.ts), the day the reader joined and what's new as this build ships it (app/update-ready.tsx reads both
// for What's new; the server reads the list from its files, #1231). An update is install-wide, so the answer names no
// Company.
export const dynamic = 'force-dynamic';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET() {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'notAllowed'},401);
  // Install-wide, so no Company is named: the install owner alone (#917).
  if(!await routeAllowed(db,'app/api/update/route.ts','GET',undefined,user.id)) return reply({error:'notAllowed'},403);
  return reply({joined:user.created_at,update:(await newestBuild()).update,shipped:shippedWhatsNew()});
 } catch { return reply({error:'failed'},502); }
}
