import { NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { bodyLengthRefused } from '@/lib/attachments.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { importCompanyBoard } from '@/lib/company-boards.mjs';
import { boardArchiveFormRoom, boardArchiveLimit } from '@/lib/board-archive-limit.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { notAllowed, reply } from '../../guard';

// A board brought in from a `tar.gz` a person chooses (#2162): the archive is put on the Engine's disk through its own
// managed files route, imported there as a new board, and the file removed again. An Administrator or a Manager alone;
// a Contributor, a Viewer and a person of another Company are refused before anything reaches the Engine. No answer
// names the Engine, its address, its key or where it keeps the file.
const file='app/api/board/boards/import/route.ts';
const formRoom=boardArchiveFormRoom;
const failures:Record<string,[string,number]>={invalid:['boardFileInvalid',400],refused:['boardUnreachable',503],
 noEngine:['boardNoEngine',503],unreachable:['boardUnreachable',503],failed:['boardFailed',500]};

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'boardNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('multipart/form-data')||crossSiteWrite(request.headers)) return reply({error:'boardNotAllowed'},403);
  if(bodyLengthRefused(request.headers.get('content-length'),boardArchiveLimit+formRoom)) return reply({error:'boardFileTooLarge'},413);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'boardInvalid'},400);
  const refused=await notAllowed({db,person:user.id,company,board:'default'},await routePermission(db,file,'POST',company,user.id),'board'); if(refused) return refused;
  const form=await request.formData();
  const chosen=form.get('file');
  if(!(chosen instanceof File)||!chosen.size) return reply({error:'boardFileInvalid'},400);
  if(chosen.size>boardArchiveLimit) return reply({error:'boardFileTooLarge'},413);
  const slug=form.get('slug');
  const imported=await importCompanyBoard(db,{company,file:{body:new Uint8Array(await chosen.arrayBuffer()),slug:typeof slug==='string'?slug:null}});
  if(imported.state==='imported') return reply({board:imported.board,renamed:imported.renamed,warnings:imported.warnings});
  const [error,status]=failures[imported.state]??failures.failed; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
