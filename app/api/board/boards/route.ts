import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { deleteCompanyBoard, makeCompanyBoard, readCompanyBoards, renameCompanyBoard } from '@/lib/company-boards.mjs';
import { reading, reply, writing } from '../guard';

// The Company's Kanban boards (#2162). GET lists the Engine's boards for the switcher, which every Member reads. POST
// makes one, PATCH renames one and DELETE deletes one for good, each for an Administrator or a Manager alone; the
// server refuses every other Role here, before anything reaches the Engine, and the database checks it again on the
// Activity log row. No answer names the Engine, its address, its key or a profile.
const file='app/api/board/boards/route.ts';
const failures:Record<string,[string,number]>={invalid:['boardInvalid',400],taken:['boardSlugTaken',409],missing:['boardNotFound',404],refused:['boardUnreachable',503],
 noEngine:['boardNoEngine',503],unreachable:['boardUnreachable',503],failed:['boardFailed',500]};

export async function GET(request:NextRequest) {
 try {
  const who=await reading(request,({db,company,person})=>routePermission(db,file,'GET',company,person)); if('answer' in who) return who.answer;
  const read=await readCompanyBoards(who.db,{company:who.company});
  if(read.state==='found') return reply({boards:read.boards});
  const [error,status]=failures[read.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const made=await makeCompanyBoard(who.db,{company:who.company,slug:who.sent.slug,name:who.sent.name});
  if(made.state==='made') return reply({board:made.board});
  const [error,status]=failures[made.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function PATCH(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'PATCH',company,person)); if('answer' in who) return who.answer;
  const renamed=await renameCompanyBoard(who.db,{company:who.company,board:who.sent.board,name:who.sent.name,was:who.sent.was});
  if(renamed.state==='renamed') return reply({board:renamed.board});
  const [error,status]=failures[renamed.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function DELETE(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'DELETE',company,person)); if('answer' in who) return who.answer;
  const deleted=await deleteCompanyBoard(who.db,{company:who.company,board:who.sent.board,name:who.sent.name});
  if(deleted.state==='deleted') return reply({deleted:who.sent.board});
  const [error,status]=failures[deleted.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
