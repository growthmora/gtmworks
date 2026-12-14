import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { deleteCompanyCards } from '@/lib/company-board-delete.mjs';
import { serviceDb } from '@/lib/company-engine.mjs';
import { reply, withBoard, writing } from '../guard';

// Tasks deleted for good (spec #2118, #2161; ADR 0050 items 3 and 6; the Engine's own page: the Trash drop zone,
// DELETE /tasks/{id}): DELETE takes `{company, cards}`, the Tasks a person chose (from the Trash zone, the Task window or the
// bulk bar), and deletes each on the Company's Engine, with its comments, files and Runs and no way back
// (lib/company-board-delete.mjs). An Administrator or a Manager alone: any other Role is refused here, before anything reaches the
// Engine, and the database's own function refuses them again when the Activity log row is written. A person who is no Member
// finds no such board. The answer says which Tasks were deleted and which were left (gone already, or not theirs to see), and
// carries the board as it now reads; no answer names the Engine, its address, its key or a profile.
const file='app/api/board/delete/route.ts';
const failures:Record<string,[string,number]>={invalid:['cardInvalid',400],noEngine:['boardNoEngine',503],refused:['boardUnreachable',503],unreachable:['boardUnreachable',503],failed:['boardUnreachable',503]};

export async function DELETE(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'DELETE',company,person)); if('answer' in who) return who.answer;
  const done=await deleteCompanyCards(who.db,{company:who.company,person:who.person,cards:who.sent.cards,board:who.board},{store:serviceDb()});
  if(done.state==='done') return await withBoard(who,{deleted:done.deleted,left:done.left,unlogged:done.unlogged});
  const [error,status]=failures[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
