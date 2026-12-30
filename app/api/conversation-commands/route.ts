import { after, NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { carriedAsked, carriedJsonChars } from '@/lib/carried-check.mjs';
import { hasThing } from '@/lib/carried-boards.mjs';
import { conversationArguments, conversationCommands, runConversationCommand } from '@/lib/conversation-commands.mjs';
import { movedTold } from '@/lib/conversation-choice';
import { bringBack } from '@/lib/conversation-session-marks';
import { isUuid } from '@/lib/uuid.mjs';
import { messageJsonChars, messageTooLong } from '@/lib/message-length.mjs';
import { imageMarkerRefusal, imageMarkerWords } from '@/lib/attachments.mjs';

// "/" in a private Conversation (#1490, ADR 0046 items 5 and 6). GET: the commands and Skills this person may run there,
// already filtered by their Role (lib/conversation-commands.mjs); the page never gets the Engine's whole catalogue;
// with `since`, the version of a list still open, held until the Engine says it changed, or 204 (#5068). POST:
// a message that begins with "/", run as a command or a Skill when it is one this person may run, refused with who can
// run it when it is not, or answered `words` when it names no command, which the page then sends as a message; or, with
// `intent: 'complete'` (#1509), what can follow the command typed, filtered the same way, with nothing run. The words
// typed go in the body, never the address, so no log of addresses holds a message not sent. The page
// names the Conversation and what was typed, never a method or a frame. Only the Conversation's own person: its row is
// read with their session, and a Conversation not sent to yet names its Agent (`agent`).
const file='app/api/conversation-commands/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const service=()=>createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
const refusals:Record<string,[string,number]>={P0002:['conversationNotFound',404],'42501':['conversationNotAllowed',403]};

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const conversation=params.get('conversation'); const agent=params.get('agent'); const since=params.get('since');
  if(!isUuid(company)||!isUuid(conversation)||agent!==null&&!isUuid(agent)||since!==null&&!isUuid(since)) return reply({error:'conversationFailed'},400);
  const allowed=await routePermission(db,file,'GET',company,user.id);
  if(allowed==='failed') return reply({error:'conversationFailed'},503);
  if(allowed!=='allowed') return reply({error:'conversationNotAllowed'},403);
  const listed=await conversationCommands(db,{company,conversation,person:user.id,...(agent?{agent}:{})},since?{since,signal:request.signal}:undefined);
  if(listed.state==='same') return new NextResponse(null,{status:204,headers:{'Cache-Control':'no-store'}});
  if(listed.state!=='listed') return reply({error:listed.error},listed.status);
  return reply({commands:listed.commands,skills:listed.skills,plugins:listed.plugins,version:listed.version});
 } catch { return reply({error:'conversationFailed'},500); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'conversationNotAllowed'},403);
  // The words escaped at worst and 5,000 characters for the other fields (lib/message-length.mjs, #1585).
  const raw=await request.text(); if(raw.length>messageJsonChars+5000+carriedJsonChars) return reply({error:'conversationTooLong'},400);
  const body=JSON.parse(raw) as {company?:unknown,conversation?:unknown,agent?:unknown,text?:unknown,sendKey?:unknown,intent?:unknown,project?:unknown,carry?:unknown}|null;
  // `complete` (#1509): `text` is the message up to the caret, a command and the words after it.
  const completing=body?.intent==='complete';
  if(!isUuid(body?.company)||!isUuid(body.conversation)||!completing&&!isUuid(body.sendKey)||body.agent!==undefined&&!isUuid(body.agent)) return reply({error:'conversationFailed'},400);
  if(completing) {
   if(typeof body.text!=='string'||body.text.length>2000) return reply({error:'conversationFailed'},400);
   const allowed=await routePermission(db,file,'POST',body.company,user.id);
   if(allowed==='failed') return reply({error:'conversationFailed'},503);
   if(allowed!=='allowed') return reply({error:'conversationNotAllowed'},403);
   const completed=await conversationArguments(db,{company:body.company,conversation:body.conversation,person:user.id,...(typeof body.agent==='string'?{agent:body.agent}:{}),text:body.text});
   if(completed.state!=='listed') return reply({error:completed.error},completed.status);
   return reply({items:completed.items,from:completed.from});
  }
  if(typeof body.text!=='string'||!body.text.trim()) return reply({error:'conversationFailed'},400);
  // A new chat of one of its Agent's projects (#4828): the project by the Engine's own id, as the message route takes it. The
  // holder reads it on the Engine and refuses one the Agent does not hold.
  if(body.project!==undefined&&!(typeof body.project==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(body.project))) return reply({error:'conversationFailed'},400);
  // The board open beside the chat (#5173), by its id; a Task or a node never goes with a command, as no attachment does.
  const carry=carriedAsked(body.carry); if(!carry) return reply({error:'conversationFailed'},400);
  if(hasThing(carry)) return reply({error:'commandWithAttachment'},400);
  if(messageTooLong(body.text)) return reply({error:'conversationTooLong'},400);
  // A command's words that would read back as an image the Engine attached are refused as a message's are (#1632).
  if(imageMarkerWords(body.text)) return reply({error:imageMarkerRefusal},400);
  const allowed=await routePermission(db,file,'POST',body.company,user.id);
  if(allowed==='failed') return reply({error:'conversationFailed'},503);
  if(allowed!=='allowed') return reply({error:'conversationNotAllowed'},403);
  const ran=await runConversationCommand(db,service(),{company:body.company,person:user.id,conversation:body.conversation,
   ...(typeof body.agent==='string'?{agent:body.agent}:{}),...(typeof body.project==='string'?{project:body.project}:{}),text:body.text,sendKey:body.sendKey as string,...(carry.length?{carry}:{})});
  if(ran.state==='failed') {
   const [error,status]=ran.code?refusals[ran.code]??['conversationFailed',500]:[ran.error??'conversationFailed',ran.status??500];
   return reply({error},status);
  }
  // A command that starts a Turn writes in the Conversation as a message does: an archived one comes back (#4217).
  if(ran.state==='started') { const {company,conversation}=body as {company:string,conversation:string}; after(()=>bringBack(db,company,conversation,user.id)); const {moved,...started}=ran; return reply({...started,engine:true,...await movedTold(db,{company,person:user.id,conversation},moved)}); }
  return reply(ran);
 } catch { return reply({error:'conversationFailed'},400); }
}
