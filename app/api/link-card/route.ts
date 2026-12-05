import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readLinkCard } from '@/lib/link-card.mjs';

// A link card's words for a reply (#1489, spec #1460 B17), asked by the page only after its person agreed to load from
// the link's site (app/reply-cards.tsx). Any signed-in person may ask: the page is on the web, and what the server reads
// is the address's own public page and its picture, never one inside the install's network (lib/link-card.mjs). Nothing
// is kept, and the browser asks no other site for anything: the picture comes back as the picture itself.
const reply=(body:object|null,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await routeAllowed(db,'app/api/link-card/route.ts','GET',undefined,user.id)) return reply(null,401);
 const address=request.nextUrl.searchParams.get('url')??'';
 if(address.length>2048) return reply(null,400);
 const card=await readLinkCard(address);
 return card?reply(card):reply(null,404);
}
