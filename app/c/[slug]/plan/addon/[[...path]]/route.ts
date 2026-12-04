import type { NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { planBoardAnswer } from '@/lib/plan-board-gate.mjs';

// The Plan board Add-on (#1366, ADR 0045): every page, API route and file under /c/<slug>/plan/addon, for an active
// Member of that Company, and the missing page for everyone else (lib/plan-board-gate.mjs, the gate). gtmworks's frame
// around it is app/c/[slug]/plan; its sockets are the web server's (scripts/web-server.mjs).
export const dynamic='force-dynamic';
async function answer(request:NextRequest,{params}:{params:Promise<{slug:string}>}) {
 const {slug}=await params;
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 return planBoardAnswer(request,{db,person:user?.id,slug,pathname:request.nextUrl.pathname,search:request.nextUrl.search,
  allowed:company=>routePermission(db,'app/c/[slug]/plan/addon/[[...path]]/route.ts',request.method,company,user?.id)});
}
export { answer as GET, answer as HEAD, answer as POST, answer as PUT, answer as PATCH, answer as DELETE, answer as OPTIONS };
