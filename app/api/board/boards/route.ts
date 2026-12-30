import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { archiveCompanyBoard, editCompanyBoard, makeCompanyBoard, readCompanyBoards, readCompanyBoardStart } from '@/lib/company-boards.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { memberRole } from '@/lib/shared-reads.mjs';
import { forgetKanbanNames } from '@/lib/tab-boards.mjs';
import { reading, reply, writing } from '../guard';

// The Company's Kanban boards (#2162). GET lists the Engine's boards for the switcher, which every Member reads, with what
// the board page starts from (#4908); a board's work folder goes to a Member who may write alone. POST makes one, PATCH
// changes one and DELETE archives one, each for an Administrator or a Manager alone; the
// server refuses every other Role here, before anything reaches the Engine, and the database checks it again on the
// Activity log row. No answer names the Engine, its address, its key or a profile.
const file='app/api/board/boards/route.ts';
const failures:Record<string,[string,number]>={invalid:['boardInvalid',400],folderInvalid:['boardFolderInvalid',400],taken:['boardSlugTaken',409],missing:['boardNotFound',404],refused:['boardUnreachable',503],
 noEngine:['boardNoEngine',503],unreachable:['boardUnreachable',503],failed:['boardFailed',500]};
// What a person sets on a board beside its name; what is not named is left as it is.
const fields=({description,icon,folder,project}:Record<string,unknown>)=>({description,icon,folder,project});

export async function GET(request:NextRequest) {
 try {
  const who=await reading(request,({db,company,person})=>routePermission(db,file,'GET',company,person)); if('answer' in who) return who.answer;
  const {data:member}=await memberRole(who.db,who.company,who.person);
  const [read,start]=await Promise.all([readCompanyBoards(who.db,{company:who.company,folders:roleAtLeast(member?.role,'contributor')}),readCompanyBoardStart(who.db,{company:who.company})]);
  // The board opens without the Engine's defaults and Projects when only those do not answer.
  if(read.state==='found') return reply({boards:read.boards,...start.state==='found'?{defaults:start.defaults,projects:start.projects}:{}});
  const [error,status]=failures[read.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const made=await makeCompanyBoard(who.db,{company:who.company,slug:who.sent.slug,name:who.sent.name,...fields(who.sent)});
  if(made.state==='made') return reply({board:made.board});
  const [error,status]=failures[made.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function PATCH(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'PATCH',company,person)); if('answer' in who) return who.answer;
  const edited=await editCompanyBoard(who.db,{company:who.company,board:who.sent.board,name:who.sent.name,was:who.sent.was,...fields(who.sent)});
  if(edited.state==='edited') { forgetKanbanNames(who.company); return reply({board:edited.board}); }
  const [error,status]=failures[edited.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function DELETE(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'DELETE',company,person)); if('answer' in who) return who.answer;
  const archived=await archiveCompanyBoard(who.db,{company:who.company,board:who.sent.board,name:who.sent.name});
  if(archived.state==='archived') { forgetKanbanNames(who.company); return reply({archived:who.sent.board}); }
  const [error,status]=failures[archived.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
