import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { agentEngine, nothingConnected } from '@/lib/engine/handle.mjs';
import { bodyLengthRefused } from '@/lib/attachments.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { voicePreferencesFromRow } from '@/lib/voice-preferences.mjs';
import { dictationDoneLine } from '@/lib/diagnostics.mjs';

// Voice dictation (#160): one recording becomes text on the Engine, for the Agent the Member is writing to, on that
// Agent's own profile. The recording is the only thing this route receives
// and nothing keeps it: no row and no file, and the answer is its words or why there are none. Each POST writes one
// `dictation_done` timing line (#3587, docs/production-logs.md): the recording's size and type and how long the read and
// the Engine took, never its words, its audio or the person.
// A Member may dictate only for an Agent they see in their own Company (the row-level policies decide, as on every read);
// a hidden Agent or another Company's Agent is not found, and so is any place that is not an Agent: a Channel left with
// Channels (#923).
const file = 'app/api/dictation/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const maxBody=Math.ceil(25*1024*1024/3)*4+2048;

// The Agent whose profile listens: the one named, as the reader sees it under their own session (the Engine handle), so
// an Agent they cannot see reads as absent.
async function spokenFor(db:Awaited<ReturnType<typeof supabase>>,company:string,{agent}:{agent?:unknown}) {
 if(!isUuid(agent)) return null;
 return agentEngine(db,{company,agent});
}

async function respond(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'dictationNotAllowed'},401);
  const writing=request.method==='POST';
  if(writing&&(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers))) return reply({error:'dictationNotAllowed'},403);
  // The recording is refused before its bytes are read when the request declares no length, or one past the limit:
  // reading first would take whatever a chunked body streams.
  if(writing&&bodyLengthRefused(request.headers.get('content-length'),maxBody)) return reply({error:'dictationTooLarge'},413);
  const reading=performance.now();
  const raw=writing?await request.text():'';
  if(raw.length>maxBody) return reply({error:'dictationTooLarge'},413);
  const body=writing?JSON.parse(raw):Object.fromEntries(request.nextUrl.searchParams);
  const readMs=performance.now()-reading;
  if(!isUuid(body.company)) return reply({error:'dictationNotFound'},404);
  const {data:company}=await db.from('companies').select('id,slug').eq('id',body.company).maybeSingle();
  if(!company) return reply({error:'dictationNotFound'},404);
  const agent=await spokenFor(db,body.company,body);
  if(!agent||agent.state==='missing'||agent.state==='invalid') return reply({error:'dictationNotFound'},404);
  if(!await routeAllowed(db,file,request.method,body.company,user.id)) return reply({error:'dictationNotAllowed'},403);
  const engine=agent.engine?.speech;
  if(!engine) return reply({error:'dictationNotFound'},404);
  if(!writing) {
   // The listening language is the Agent profile's own. The longest recording is the reader's own override when they chose
   // one (#1481, people.voice_longest_recording), else the Agent profile's `voice.max_recording_seconds`: one person's
   // choice never reaches the profile others share.
   const [read,{data:person}]=await Promise.all([engine.dictation(),db.from('people').select('voice_longest_recording,voice_turn_end,voice_thinking_sound').eq('id',user.id).maybeSingle()]);
   const own=voicePreferencesFromRow(person).longestRecording;
   return reply({language:read.state==='found'?read.language:null,limit:own??read.limit});
  }
  if(typeof body.dataUrl!=='string'||!body.dataUrl.startsWith('data:audio/')) return reply({error:'dictationInvalid'},400);
  if(typeof body.mimeType!=='string'||!body.mimeType.startsWith('audio/')) return reply({error:'dictationInvalid'},400);
  const asking=performance.now();
  const heard=await engine.transcribe({dataUrl:body.dataUrl,mimeType:body.mimeType});
  const engineMs=performance.now()-asking;
  // The recording's size from its base64 alone, its padding taken off: nothing of it is decoded here.
  const encoded=body.dataUrl.length-body.dataUrl.indexOf(',')-1;
  const bytes=Math.max(0,Math.floor(encoded*3/4)-(body.dataUrl.endsWith('==')?2:body.dataUrl.endsWith('=')?1:0));
  const state=heard.state==='refused'?'failed':heard.state;
  try { console.log(dictationDoneLine({company:body.company,agent:body.agent,bytes,mimeType:body.mimeType,state,ms:{read:readMs,engine:engineMs}})); } catch { /* A broken log never breaks a dictation. */ }
  if(heard.state==='transcribed') return reply({text:heard.text});
  // No provider (#430): the line under the box tells an Owner where to set one, and anyone else that the Owner must.
  if(heard.state==='unavailable') {
   const {data:owner,error}=await db.rpc('is_company_owner',{c:body.company});
   return reply({state:'unavailable',owner:!error&&owner===true,slug:company.slug});
  }
  // The Engine is away (#5357), as while it restarts: `again` when nothing connected, so the recording never reached it and
  // sending it again cannot be heard twice. A call that timed out may have been heard, so it is the person's to send again.
  if(heard.state==='unreachable') return reply({state:'unreachable',again:nothingConnected.has(heard.cause??'')},503);
  return reply({state:'failed'},502);
 } catch { return reply({error:'dictationFailed'},400); }
}
export const GET=respond;
export const POST=respond;
