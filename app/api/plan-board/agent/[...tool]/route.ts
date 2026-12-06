import type { NextRequest } from 'next/server';
import { planBoardAgentAnswer } from '@/lib/plan-board-agent.mjs';

// The three tools of an Agent mentioned on a Plan card (#1384, lib/plan-board-agent.mjs): reached from the Engine with
// its Run's grant alone, which the route reads by its hash; no cookie and no person reach it
// ('app/api/plan-board/agent/[...tool]/route.ts' in lib/route-permissions.mjs, runGrant).
export const dynamic='force-dynamic';
async function answer(request:NextRequest,{params}:{params:Promise<{tool:string[]}>}) {
 const {tool}=await params;
 return planBoardAgentAnswer(request,{tool,query:request.nextUrl.searchParams});
}
export { answer as GET, answer as POST };
