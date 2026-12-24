import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { newestBuild } from '@/lib/newest-build';
import { isUuid } from '@/lib/uuid.mjs';

// The Plan board Add-on the newest gtmworks carries (#4535), for Settings › Add-ons, which is any Administrator's of the
// Company: its version alone, never the update itself, which is the install owner's (app/api/update). The page reads it
// once drawn, so a slow or offline check holds nothing up; `addon` is null when the check failed or cannot tell.
export const dynamic = 'force-dynamic';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'notAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'failed'},400);
  if(!await routeAllowed(db,'app/api/addon-update/route.ts','GET',company,user.id)) return reply({error:'notAllowed'},403);
  return reply({addon:(await newestBuild()).addon});
 } catch { return reply({error:'failed'},502); }
}
