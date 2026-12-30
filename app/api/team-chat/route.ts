import { hasThing } from '@/lib/carried-boards.mjs';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { mentionsMost } from '@/lib/team-chat-marks.mjs';
import { sawTeamChat, sendTeamChat, teamChatPage } from '@/lib/team-chat';
import { keepWriterAfter } from '@/lib/team-chat-writer-row';
import { carriedAsked } from '@/lib/carried-check.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { messageTooLong } from '@/lib/message-length.mjs';
import { drawnWords, pressedPage, pressRefusal } from '@/lib/page-press.mjs';
import { bodyLengthRefused, turnFileRefusal, turnFilesProblem, turnRequestBytes } from '@/lib/attachments.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { asOneRequest } from '@/lib/one-request.mjs';

// An Agent's team chat (#1027, ADR 0037): the page reads it (GET) while the Agent is writing, and one person's message
// goes to the Engine's Bot Chat as one Run (POST). The page's own render reads it too; neither keeps a message.
// A message with files (#2084) goes as a form: the same fields, and the files as `files`, checked by the rule a private
// Conversation's box and route use (lib/attachments.mjs turnFilesProblem). Each file goes to the Engine on its way to the Run
// (lib/team-chat.ts sendTeamChat) and is kept nowhere here: not in the database, not in storage, not on disk.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refuse=(error:string,status:number)=>reply({error},status);

export const GET=(request:NextRequest)=>asOneRequest(()=>read(request));
async function read(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const agent=params.get('agent');
  const offset=Number(params.get('offset')??0);
  const run=params.get('run'); const reactedSince=params.get('reacted');
  if(!isUuid(company)||!isUuid(agent)||!Number.isSafeInteger(offset)||offset<0||run!==null&&!/^[\w.:-]{1,200}$/.test(run)
   // The moment the read before gave (#5083), in the words the database wrote it in.
   ||reactedSince!==null&&!/^\d{4}-\d\d-\d\dT[\d:.]{8,18}(?:Z|[+-]\d\d:\d\d)$/.test(reactedSince)) return refuse('teamChatFailed',400);
  // Signed out, refused and could not be checked are three answers (#4225): a Role that could not be read refuses nobody.
  const allowed=await routePermission(db,'app/api/team-chat/route.ts','GET',company,user.id);
  if(allowed==='failed') return refuse('teamChatUnread',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  const page=await teamChatPage(db,{company,agent,make:false,offset,...(run?{run}:{}),...(reactedSince?{reactedSince}:{})});
  if(page.state==='missing') return refuse('teamChatNotFound',404);
  if(page.state==='failed') return refuse('teamChatFailed',503);
  if(page.state==='unread') return refuse('teamChatUnread',503);
  // The page's read of its newest messages, made only while it is shown, is the reader seeing the chat (#1028).
  // A tab nobody is looking at reads on and has seen nothing: its person is still told of a mention there (#5084).
  if(offset===0&&!request.nextUrl.searchParams.has('hidden')) await sawTeamChat(db,{company,agent,readAt:page.readAt});
  return reply({agent:page.agent,writer:page.writer,messages:page.record.messages,writing:page.writing,failedMessage:page.failedMessage,runEnd:page.runEnd,more:page.more,nextOffset:page.nextOffset,reacted:page.reacted});
 } catch { return refuse('teamChatFailed',500); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  const form=(request.headers.get('content-type')||'').startsWith('multipart/form-data');
  let body:Record<string,unknown>; let files:File[]=[];
  if(form) {
   // A page of another site cannot send files in a Member's name; a message no chat could take is refused before its bytes
   // are read, and a chunked form, which declares no length, is refused too rather than read without a bound.
   if(crossSiteWrite(request.headers)) return refuse('teamChatNotAllowed',403);
   if(bodyLengthRefused(request.headers.get('content-length'),turnRequestBytes)) return refuse('attachFilesRequestRefused',413);
   let fields:FormData; try { fields=await request.formData(); } catch { return refuse('teamChatFailed',400); }
   const field=(name:string)=>{ const value=fields.get(name); return typeof value==='string'?value:undefined; };
   // A form sends a text's line breaks as CRLF; the message is read back as the Member typed it.
   body={company:field('company'),agent:field('agent'),sendKey:field('sendKey'),message:field('message')?.replace(/\r\n/g,'\n'),carry:field('carry'),
    ...(field('answers')?{answers:Number(field('answers'))}:{}),...(field('mentions')?{mentions:field('mentions')!.split(',')}:{})};
   // Every file is passed to the check, an empty one included: it is refused with the line, never silently dropped.
   files=fields.getAll('files').filter((file):file is File=>file instanceof File);
  } else {
   try { body=await request.json() as Record<string,unknown>; } catch { return refuse('teamChatFailed',400); }
  }
  // The board open beside the chat and the Tasks and nodes put into the message (#5173), by ids alone.
  const carry=body&&typeof body==='object'?carriedAsked(body.carry):null; const put=hasThing(carry);
  // A message may be files alone, a Task or a node alone, words alone, or all of them.
  if(!carry||!isUuid(body.company)||!isUuid(body.agent)
   ||!isUuid(body.sendKey)||typeof body.message!=='string'||!body.message.trim()&&!files.length&&!put)
   return refuse('teamChatFailed',400);
  const problem=files.length?turnFilesProblem(files,body.message):null;
  if(problem) return refuse(turnFileRefusal(problem),400);
  // Words past the limit have their own answer, the Conversation's (lib/message-length.mjs, #1585).
  if(messageTooLong(body.message)) return refuse('conversationTooLong',400);
  // The message it answers (#5083), by the number the page draws it by; a press answers none.
  const answers=body.answers;
  if(answers!==undefined&&(!Number.isSafeInteger(answers)||(answers as number)<0||body.pressed!==undefined)) return refuse('teamChatFailed',400);
  // The Members it mentions (#5084), by their ids; a press mentions none.
  const mentions=body.mentions;
  if(mentions!==undefined&&(!Array.isArray(mentions)||mentions.length>mentionsMost||!mentions.every(isUuid)||new Set(mentions).size!==mentions.length||body.pressed!==undefined)) return refuse('teamChatFailed',400);
  // A press on a button of a page the Agent made (#4565) is words alone, no longer than a button may send, and names its page.
  if(body.pressed!==undefined) {
   if(typeof body.pressed!=='string'||files.length||carry.length) return refuse('teamChatFailed',400);
   const why=pressRefusal(body.message);
   if(why) return refuse(why,400);
   Object.assign(body,{message:drawnWords(body.message)});
  }
  const company=body.company, agent=body.agent;
  const allowed=await routePermission(db,'app/api/team-chat/route.ts','POST',company,user.id);
  if(allowed==='failed') return refuse('teamChatFailed',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  const staged=await Promise.all(files.map(async file=>({name:file.name,type:file.type,body:new Uint8Array(await file.arrayBuffer())})));
  const sent=await sendTeamChat(db,{company,agent,person:user.id,message:body.message,sendKey:body.sendKey,files:staged,...(carry.length?{carry}:{}),...(answers===undefined?{}:{answers:answers as number}),...(mentions===undefined?{}:{mentions:mentions as string[]}),...(typeof body.pressed==='string'?{pressed:pressedPage(body.pressed)}:{})});
  if(sent.state==='notFound') return refuse('teamChatNotFound',404);
  if(sent.state==='notAllowed') return refuse('teamChatNotAllowed',403);
  if(sent.state==='filesRefused') return refuse('teamChatFilesRefused',502);
  // A board, a Task or a node it may not carry (#5173): nothing went, and the words stay in the box.
  if(sent.state==='refused') return refuse(sent.error,sent.status);
  // The message it answers is no longer in the chat (#5083): the words stay in the box.
  if(sent.state==='answeredGone') return refuse('teamChatAnsweredGone',409);
  // One it mentions may no longer read the chat, or their name is not in the words (#5084): the words stay in the box.
  if(sent.state==='mentionGone') return refuse('teamChatMentionGone',409);
  // A try that cannot tell whether an earlier one sent it (#2842): the page takes its copy back and says so.
  if(sent.state==='unresolved') return refuse('teamChatMaybeSent',409);
  if(sent.state!=='started') return refuse('teamChatFailed',502);
  await keepWriterAfter(db,sent.engine,{company,agent,run:sent.run});
  return reply({state:'started',run:sent.run,...(sent.refs?{refs:sent.refs}:{})},202);
 } catch { return refuse('teamChatFailed',500); }
}
