import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { readCompanyBoard } from '@/lib/company-board.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The board's Cards (spec #831, #834): the Company's Engine's own Kanban board, read after the page has drawn its frame
// (ADR 0030). Any Member reads it, a Viewer included; anyone else finds no such board, as the page answers them. The
// request runs as the signed-in person, so a Card of an Agent hidden from them is not in the answer, and no answer names
// the Engine, its address, its key or a profile.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'boardNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  const named=request.nextUrl.searchParams.get('board');
  const board=named===null||named===''?'default':boardSlugOf(named);
  if(!isUuid(company)||!board) return reply({error:'boardInvalid'},400);
  const allowed=await routePermission(db,'app/api/board/route.ts','GET',company,user.id);
  if(allowed==='failed') return reply({error:'boardUnreachable'},503);
  if(allowed!=='allowed') return reply({error:'boardNotFound'},404);
  // The week's own reads come with the board (#3339): Numbers shows the agents' week from this one read, archived Tasks
  // and each stopped Task's stop included, so it costs the rest of the page nothing.
  const read=await readCompanyBoard(db,{company,me:user.id,board,week:true});
  if(read.state==='found') return reply({cards:read.cards,archivedDone:read.archivedDone,main:read.main,lines:read.lines,columns:read.columns,manual:read.manual});
  return reply({error:read.state==='noEngine'?'boardNoEngine':'boardUnreachable'},503);
 } catch { return reply({error:'boardFailed'},500); }
}
