import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { exportCompanyBoard } from '@/lib/company-boards.mjs';
import { reply, writing } from '../../guard';

// A board exported to a file a person saves (#2162): the Engine writes its own archive and gtmworks streams it through,
// under the board's slug. An Administrator or a Manager alone, and only one who sees every
// Task on it; every other Role is refused before the Engine is asked.
const file='app/api/board/boards/export/route.ts';
const failures:Record<string,[string,number]>={invalid:['boardInvalid',400],missing:['boardNotFound',404],unseen:['boardExportUnseen',403],refused:['boardUnreachable',503],
 noEngine:['boardNoEngine',503],unreachable:['boardUnreachable',503],failed:['boardFailed',500]};

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const exported=await exportCompanyBoard(who.db,{company:who.company,board:who.board,me:who.person});
  if(exported.state!=='exported'||!exported.body) { const [error,status]=failures[exported.state as keyof typeof failures]??failures.failed; return reply({error},status); }
  const engine=exported.engine;
  const stream=new TransformStream();
  void exported.body.pipeTo(stream.writable).finally(()=>engine?.boards.removeArchive(exported.path)).catch(()=>{});
  return new Response(stream.readable,{headers:{'Content-Type':'application/gzip',
   'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(`${who.board}.tar.gz`)}`,'Cache-Control':'no-store'}});
 } catch { return reply({error:'boardFailed'},500); }
}
