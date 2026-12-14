import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { changeCompanyOrchestration, readCompanyOrchestration } from '@/lib/company-orchestration.mjs';
import { serviceDb } from '@/lib/company-engine.mjs';
import { reply, reading, writing } from '../guard';

// The Kanban board's orchestration settings (spec #2118, #2163; ADR 0050 item 6): an Administrator reads the board's
// orchestrator Agent, its default Agent, its two switches and the Agents' descriptions, and changes one setting a
// request. The settings are the Engine's own, on its Kanban plugin's routes (lib/engine/orchestration.mjs); gtmworks keeps
// none of them. The read and the write are the Administrator's alone: the route's Role entry is Owner, so a Manager, a
// Contributor and a Viewer are refused before anything reaches the Engine, and a person who is no Member finds no such
// board. No answer names a profile, the Engine's address or its key: an Agent is named by its own id and name.
const file='app/api/board/orchestration/route.ts';
const settingsRefusals:Record<string,[string,number]>={invalid:['orchestrationInvalid',400],notAllowed:['boardNotAllowed',403],noEngine:['boardNoEngine',503],
 unreachable:['boardUnreachable',503],refused:['orchestrationFailed',502],failed:['orchestrationFailed',502]};

export async function GET(request:NextRequest) {
 try {
  const who=await reading(request,({db,company,person})=>routePermission(db,file,'GET',company,person)); if('answer' in who) return who.answer;
  const read=await readCompanyOrchestration(who.db,{company:who.company});
  if(read.state==='found') return reply({settings:read.settings,agents:read.agents});
  const [error,status]=settingsRefusals[read.state]??['orchestrationFailed',500]; return reply({error},status);
 } catch { return reply({error:'orchestrationFailed'},500); }
}

export async function PUT(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'PUT',company,person),{raw:8192,error:'orchestrationInvalid'}); if('answer' in who) return who.answer;
  const changed=await changeCompanyOrchestration(who.db,{company:who.company,person:who.person,change:who.sent.change},{store:serviceDb()});
  if(changed.state==='changed') return reply({changed:true,logged:changed.logged});
  const [error,status]=settingsRefusals[changed.state]??['orchestrationFailed',500]; return reply({error},status);
 } catch { return reply({error:'orchestrationFailed'},500); }
}
