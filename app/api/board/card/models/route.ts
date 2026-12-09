import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { readModelOptions } from '@/lib/engine/handle/task-window.mjs';
import { reading, reply } from '../../guard';

// The models a Task may be given (spec #2118, #2158): the Engine's own model options, read on its management listener
// (GET /model-options). Any Member reads them, a Viewer included; only a Member who may write changes a Task's model. No
// answer names the Engine, its address or its key.
const file='app/api/board/card/models/route.ts';

export async function GET(request:NextRequest) {
 try {
  const who=await reading(request,({db,company,person})=>routePermission(db,file,'GET',company,person)); if('answer' in who) return who.answer;
  const read=await readModelOptions(who.company);
  if(read.state==='found') return reply({providers:read.providers});
  return reply({error:read.state==='noEngine'?'boardNoEngine':'boardUnreachable'},503);
 } catch { return reply({error:'boardFailed'},500); }
}
