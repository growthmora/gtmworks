import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { assignCompanyCard, cardChoices, makeCompanyCard } from '@/lib/company-board-cards.mjs';
import { nodeTaskKey } from '@/lib/whiteboards/tasks.mjs';
import { refused } from '@/lib/whiteboards/caller';
import { reading, reply, withBoard, writing } from '../guard';

// New Task and a Task's Assignee (spec #831, #836, #2157; ADR 0050 items 4 and 5): GET is whom a Task may be given to (the
// Agents the reader sees), POST makes a Task on the Company's Engine with every field Hermes's create form asks (title, Agent,
// description, priority, skills, workspace and path, parent, triage, goal mode, model and thinking level) under one of the Company's Business lines (`line`, its
// slug; a typed `project` name is refused, #1161) or Whole Company, and PATCH gives one to an Agent or to nobody (`assignee`).
// `node` names the whiteboard's node the Task is made of (#5425), whose own key is then the Task's.
// A Task is given to an Agent only: there is no Member Assignee and no publishing date. An Owner, a Manager or a Contributor;
// a Viewer is refused here, before anything reaches the Engine, and a person who is no Member finds no such board. The request
// runs as the signed-in person, so the database checks the row's Role again (ADR 0004). A write answers with the board as it
// now reads, so the Task is drawn where the Engine put it; no answer names the Engine, its address, its key or a profile.
const file='app/api/board/cards/route.ts';
const failures:Record<string,[string,number]>={invalid:['cardInvalid',400],assigneeInvalid:['cardAssigneeInvalid',400],lineInvalid:['cardLineInvalid',400],parentInvalid:['cardParentInvalid',400],missing:['cardNotFound',404],busy:['cardBusy',409],
 noEngine:['boardNoEngine',503],unreachable:['boardUnreachable',503],failed:['boardUnreachable',503],notKept:['cardNotKept',500]};

export async function GET(request:NextRequest) {
 try {
  const who=await reading(request,({db,company,person})=>routePermission(db,file,'GET',company,person)); if('answer' in who) return who.answer;
  const choices=await cardChoices(who.db,{company:who.company});
  return choices?reply(choices):reply({error:'boardUnreachable'},503);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const {db,company,person,sent}=who;
  if(Object.hasOwn(sent,'project')) return reply({error:'cardLineInvalid'},400);
  let key=sent.key;
  if(sent.node!==undefined) {
   const {whiteboard,id}=Object(sent.node); const own=await nodeTaskKey(db,{company,board:whiteboard,node:id});
   if('error' in own) return refused(own.error);
   if(!('key' in own)) return own.state==='readOnly'?reply({error:'whiteboardReadOnly'},403):own.state==='gone'?reply({error:'whiteboardNotFound'},404):reply({error:'cardInvalid'},400);
   key=own.key;
  }
  const made=await makeCompanyCard(db,{company,person,key,title:sent.title,description:sent.description,assignee:sent.assignee,
   priority:sent.priority,skills:sent.skills,workspaceKind:sent.workspace_kind,workspacePath:sent.workspace_path,parents:sent.parents,triage:sent.triage,
   goalMode:sent.goal_mode,goalMaxTurns:sent.goal_max_turns,model:sent.model,provider:sent.provider,effort:sent.effort,line:sent.line,board:who.board});
  if(made.state==='made') return await withBoard(who,{made:made.id,...made.waits?{waits:true}:{}});
  // A retry whose key had made a Task, sent changed (#1744): nothing is changed, and the answer names that Task.
  if(made.state==='alreadyMade') return reply({error:'cardAlreadyMade',made:made.id},409);
  const [error,status]=failures[made.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function PATCH(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'PATCH',company,person)); if('answer' in who) return who.answer;
  const {db,company,person:me,sent}=who;
  if(!Object.hasOwn(sent,'assignee')) return reply({error:'cardInvalid'},400);
  const assigned=await assignCompanyCard(db,{company,me,card:sent.card,assignee:sent.assignee,board:who.board});
  if(assigned.state==='assigned') return await withBoard(who,{assigned:sent.card});
  const [error,status]=failures[assigned.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
