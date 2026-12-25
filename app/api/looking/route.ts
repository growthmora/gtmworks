import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { looks } from '@/lib/looking.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// A person's page says that a chat with an Agent is open and visible in it, or no longer is (#5081, app/chat-told.ts): while one
// is, its answer is told to none of their browsers. Kept in this process's memory for a minute at most (lib/looking.mjs), for
// the person signed in and nobody a request names; a chat it names wrongly only keeps back what that person would be told.
export const dynamic='force-dynamic';
const reply=(status:number)=>new NextResponse(null,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply(401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply(403);
  if(await routePermission(db,'app/api/looking/route.ts','POST',null,user.id)!=='allowed') return reply(403);
  const raw=await request.text(); if(raw.length>500) return reply(400);
  const {chat,tab,at,looking}=JSON.parse(raw);
  if(!isUuid(chat)||!isUuid(tab)||!Number.isSafeInteger(at)||typeof looking!=='boolean') return reply(400);
  looks({person:user.id,chat,tab,at,looking});
  return reply(204);
 } catch { return reply(400); }
}
