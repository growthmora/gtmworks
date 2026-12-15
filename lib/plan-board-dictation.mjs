import { createClient } from '@supabase/supabase-js';
import { companyEngine } from './engine/handle.mjs';
import { supabaseSettings } from './supabase-settings.mjs';
import { bodyLengthRefused } from './attachments.mjs';

// Dictation in a Plan board's text boxes (#3421, spec #3414 "Dictation"): the Add-on's page records, as the Conversation's
// microphone does (app/composer-mic.tsx), and sends the recording to the gate's own path (contract.mjs dictationPath). The
// gate asks the Add-on whether the person may write in that box on that board (addons/plan-board/store/dictation.mjs),
// then has the Company's Engine turn it into words on the main Agent's profile, in its listening language. No new speech
// service: the Engine's own speech-to-text (lib/engine/speech.mjs). Nothing keeps the recording: no row, no file, no log
// line; the answer is its words, or why there are none (no provider set: the Owner is told where to set one).

/** @type {any} */
let service;
/** The server's own client, to read which Agent is the Company's main one for a Guest too. */
function serviceDb(env=process.env) {
 if(service!==undefined) return service;
 const url=supabaseSettings(env).url, key=env.SUPABASE_SERVICE_ROLE_KEY;
 service=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
 return service;
}
const said=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
// The longest recording the Engine takes (lib/engine/speech.mjs), as a data URL in JSON.
const largestBody=Math.ceil(25*1024*1024/3)*4+2048;

/**
 * The main Agent's profile's speech, on the Company's Engine: null when the Company has no main Agent or no Engine.
 * @param {string} company @param {{db?:any,engine?:typeof companyEngine}} [options]
 */
async function mainSpeech(company,{db=serviceDb(),engine=companyEngine}={}) {
 if(!db) return null;
 // The main Agent, on the Company's own Engine profile (company_profile_agent): the service role reads no Agent's
 // `is_default`, only its id and profile.
 const {data:agent,error}=await db.rpc('company_profile_agent',{c:company});
 if(error||typeof agent!=='string') return null;
 const {data,error:readError}=await db.from('hermes_agents').select('profile').eq('id',agent).maybeSingle();
 if(readError||!data?.profile) return null;
 const handle=await engine(company);
 return handle?.on(data.profile)?.speech??null;
}

/**
 * A dictation request of a board's page, answered: GET reads the listening language and the longest recording, POST
 * turns one recording into words. The Add-on is asked first, by `mayWrite`, whether the person may write in the box.
 * @param {Request} request
 * @param {{company:string,slug:string,owner:boolean,box:string|null,mayWrite:(box:string)=>Promise<Response|null>,speech?:(company:string)=>Promise<any>}} asked
 */
export async function planBoardDictation(request,{company,slug,owner,box,mayWrite,speech=mainSpeech}) {
 if(request.method!=='GET'&&request.method!=='POST') return said({error:'notFound'},404);
 if(!box) return said({error:'boxInvalid'},400);
 const writing=request.method==='POST';
 if(writing&&bodyLengthRefused(request.headers.get('content-length'),largestBody)) return said({error:'dictationTooLarge'},413);
 const refused=await mayWrite(box);
 if(refused) return refused;
 const engine=await speech(company).catch(()=>null);
 if(!engine) return said({state:'unavailable',owner,slug});
 if(!writing) {
  const read=await engine.dictation().catch(()=>({state:'unreachable',language:null,limit:120}));
  return said({language:read.state==='found'?read.language:null,limit:read.limit});
 }
 /** @type {any} */
 let body;
 try {
  const raw=await request.text();
  if(raw.length>largestBody) return said({error:'dictationTooLarge'},413);
  body=JSON.parse(raw);
 } catch { return said({error:'dictationInvalid'},400); }
 if(typeof body?.dataUrl!=='string'||!body.dataUrl.startsWith('data:audio/')||typeof body.mimeType!=='string'||!body.mimeType.startsWith('audio/')) return said({error:'dictationInvalid'},400);
 const heard=await engine.transcribe({dataUrl:body.dataUrl,mimeType:body.mimeType}).catch(()=>({state:'unreachable'}));
 if(heard.state==='transcribed') return said({text:heard.text});
 if(heard.state==='unavailable') return said({state:'unavailable',owner,slug});
 return said({state:'failed'},502);
}
