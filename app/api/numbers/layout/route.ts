import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { changeNumbersLayout, changeOf } from '@/lib/numbers-tiles.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// One change to how the Company lays out Numbers (#4202): a tile put on the page or taken off it, a tile moved, or the first
// layout again. An Administrator's and a Manager's, who are also the only ones the layout is for. The answer is the layout
// kept, another person's changes meanwhile included; the page itself reads it as it is drawn (app/c/[slug]/numbers/page.tsx).
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'numbersNotAllowed'},403);
  const raw=await request.text(); if(raw.length>1000) return reply({error:'numbersInvalid'},400);
  let body:{company?:unknown,person?:unknown,change?:unknown}|null=null; try { body=JSON.parse(raw); } catch { body=null; }
  const company=body?.company, change=changeOf(body?.change);
  if(!isUuid(company)||!change) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,'app/api/numbers/layout/route.ts','POST',company,user.id)) return reply({error:'numbersNotAllowed'},403);
  // The person the page was drawn for: after another tab signed in as someone else, its change is not made as theirs (as
  // app/api/sidebar/view).
  if(body?.person!==user.id) return reply({error:'readerChanged'},409);
  const kept=await changeNumbersLayout(db,{company,change});
  return kept?reply({state:'kept',...kept}):reply({error:'numbersNotSaved'},503);
 } catch { return reply({error:'numbersNotSaved'},503); }
}
