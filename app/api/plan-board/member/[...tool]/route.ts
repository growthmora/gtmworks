import type { NextRequest } from 'next/server';
import { planBoardMemberAnswer } from '@/lib/plan-board-member-agent.mjs';

// A member Agent's Plan board tools (#3421, lib/plan-board-member-agent.mjs): reached from the Engine with its Company's
// one key and the profile the tool runs in, which the route maps to the Agent; no cookie and no person reach it
// ('app/api/plan-board/member/[...tool]/route.ts' in lib/route-permissions.mjs, companyKey).
export const dynamic='force-dynamic';
async function answer(request:NextRequest,{params}:{params:Promise<{tool:string[]}>}) {
 const {tool}=await params;
 return planBoardMemberAnswer(request,{tool});
}
export { answer as GET, answer as POST, answer as PATCH, answer as PUT, answer as DELETE };
