import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readCompanyCharts } from '@/lib/numbers-charts.mjs';
import { parsePeriod } from '@/lib/numbers.mjs';
import { knownZone } from '@/lib/time-zone.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The period's spend (`of=spend`), or its leads and sales (`of=sales`), by day and by channel (#4201), each from the App
// its figure is read from. An Administrator and a Manager only, as the figures. A GET: nothing in the App changes.
const file='app/api/numbers/charts/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  const query=request.nextUrl.searchParams; const company=query.get('company'),of=query.get('of');
  if(!isUuid(company)||of!=='spend'&&of!=='sales') return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await readCompanyCharts(db,{company,of,days:parsePeriod(query.get('period'))==='30'?30:7,zone:knownZone(query.get('tz'))}));
 } catch { return reply({state:'unread'}); }
}
