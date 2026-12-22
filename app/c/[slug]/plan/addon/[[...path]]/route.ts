import type { NextRequest } from 'next/server';
import { signedInUserWith, supabase } from '@/lib/supabase';
import { requiredFor, routePermissions } from '@/lib/route-permissions.mjs';
import { planBoardAnswer, planBoardKeptFile } from '@/lib/plan-board-gate.mjs';

// The Plan board Add-on (#1366, ADR 0045): every page, API route and file under /c/<slug>/plan/addon, for an active
// Member of that Company, and the missing page for everyone else (lib/plan-board-gate.mjs, the gate). gtmworks's frame
// around it is app/c/[slug]/plan; its sockets are the web server's (scripts/web-server.mjs).
export const dynamic='force-dynamic';
async function answer(request:NextRequest,{params}:{params:Promise<{slug:string}>}) {
 const {slug}=await params;
 // One of the page's own files under an admission kept for this session within the last minute (#2801, ADR 0056) is
 // answered with no question of the database; anything else is asked about in full.
 const kept=await planBoardKeptFile(request,{slug,pathname:request.nextUrl.pathname,search:request.nextUrl.search});
 if(kept) return kept;
 const db=await supabase(); const {data:{user}}=await signedInUserWith(db);
 return planBoardAnswer(request,{db,person:user?.id,slug,pathname:request.nextUrl.pathname,search:request.nextUrl.search,
  required:requiredFor(routePermissions,'app/c/[slug]/plan/addon/[[...path]]/route.ts',request.method)});
}
export { answer as GET, answer as HEAD, answer as POST, answer as PUT, answer as PATCH, answer as DELETE, answer as OPTIONS };
