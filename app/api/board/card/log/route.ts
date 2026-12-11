import { NextRequest } from 'next/server';
import { isTaskId } from '@/lib/task-id.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { openCompanyCard } from '@/lib/company-card.mjs';
import { readTaskLog } from '@/lib/engine/handle/task-window.mjs';
import { reading, reply } from '../../guard';

// A Task's worker log (spec #2118, #2158): the last bytes its Agent's worker wrote on the Engine (GET /tasks/{id}/log),
// read through the Task the reader may see. Any Member reads it, a Viewer included; no answer names the Engine, its
// address, its key or the path it keeps the log at.
const file='app/api/board/card/log/route.ts';

export async function GET(request:NextRequest) {
 try {
  const who=await reading(request,({db,company,person})=>routePermission(db,file,'GET',company,person)); if('answer' in who) return who.answer;
  const card=request.nextUrl.searchParams.get('card');
  if(!isTaskId(card)) return reply({error:'cardInvalid'},400);
  const open=await openCompanyCard(who.db,{company:who.company,card,me:who.person,board:who.board});
  if(open.state==='missing'||open.state==='invalid') return reply({error:'cardNotFound'},404);
  if(open.state!=='found') return reply({error:open.state==='noEngine'?'cardNoEngine':'cardUnreachable'},503);
  const log=await readTaskLog(who.company,open.card.id,{tail:100000,board:who.board});
  if(log.state==='found') return reply({exists:log.exists,content:log.content,size:log.size,truncated:log.truncated});
  if(log.state==='missing') return reply({error:'cardNotFound'},404);
  return reply({error:log.state==='noEngine'?'cardNoEngine':'cardUnreachable'},503);
 } catch { return reply({error:'cardFailed'},500); }
}
