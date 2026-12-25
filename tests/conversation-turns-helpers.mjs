import { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { forgetListeners } from '../lib/engine/transport.mjs';
import { downloadAgentFile, listAgentFiles } from '../lib/engine/files.mjs';
import { sendStaged } from '../lib/conversation-start.mjs';
import { retryOffer, retryWriter } from '../lib/engine/turns/retry.mjs';
import { teller } from '../lib/engine/turns/told.mjs';
import { attachReference, detachImage, forgetTurns, letRetryGo, sendTurn, subagents, turnEvents } from '../lib/engine/turns.mjs';

// The socket holder (#1473, ADR 0046 items 1 and 2): a private Conversation's Turns on the Engine's own chat socket,
// driven through the Hermes wire fake as the probe recorded the pinned Engine (tests/fake-hermes-socket.mjs). Each case
// acts as gtmworks does (open the Conversation's session, send, stop) and reads what a person's page reads: the
// Conversation's events since a number. None names a socket method or a frame.
//
// What the Turns' tests share, a file per concern since #1753 (tests/conversation-turns-*.test.mjs): the fake Engine
// each file runs its Turns on, and the readings and makings its cases use.

export const KEY='test-only-key';
export const PROFILE='chat';
// The fake Engine and the connection to it, made before a file's first case by onTheFakeEngine; a file reads them
// through these live bindings.
export let fake;
export let connection;
/** Each file's cases run on one fake Engine, made before the first and closed after the last; every case starts with
 * no Turn held and no listener left. */
export function onTheFakeEngine() {
 before(async()=>{
  fake=await fakeHermes();
  fake.settings.profiles.set(PROFILE,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
  // The profile's model is served by a switched-on provider (#2103), as Settings would leave it: a Conversation on
  // `fake-model` is never moved unless a test stops serving it.
  fake.settings.defaultCredentials['openai-codex']='test-only-codex-token';
  fake.settings.subscriptionModels['openai-codex']=['fake-model'];
  connection={address:fake.address,managementAddress:fake.managementAddress,key:KEY,profile:PROFILE};
 });
 after(()=>{ forgetTurns(); return fake.close(); });
 // These run with no database: nobody is told of an end (#5081), a retry's writer may still send, its record is moved nowhere, and no Provider is switched
 // off, unless a case says otherwise (#4324, #4482, #4988).
 beforeEach(()=>{ forgetTurns(); forgetListeners(); retryWriter.maySend=async()=>true; retryWriter.moved=async()=>{}; retryOffer.off=async()=>false; retryOffer.offered=async()=>null; teller.tell=async()=>0; });
}

// Polled, never a fixed wait.
export async function until(check,what) {
 const ends=Date.now()+5000;
 for(;;) { const got=await check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
}
// What a reader sees of a Turn's Conversation: each of the Turn's own events in its own words, without its number. The
// person's messages sent from another page are a line of their own (#1589), read where that is proven (the message tests
// in tests/conversation-turns-send.test.mjs), so a Turn's reading here is its own events.
export const read=(conversation,since=0)=>turnEvents(conversation,since).filter(event=>event.kind!=='served'&&event.kind!=='sent'&&event.kind!=='uid'&&event.kind!=='wait').map(event=>event.kind==='turn'?'turn':event.kind==='delta'?event.text:event.kind==='thought'?`thought ${event.text}`:event.kind==='end'?`end ${event.outcome}`
 :event.kind==='steer'?`steer ${event.steer.state}`:event.kind==='asking'?`asks ${event.ask.kind}`:event.kind==='settled'?`settled ${'answers' in event.settled?JSON.stringify(event.settled.answers):'choice' in event.settled?event.settled.choice:'expired' in event.settled?'expired':'closed'}`
 :`${event.step.tool} ${event.step.state}`);
export const ended=(conversation,count=1)=>until(()=>turnEvents(conversation,0).filter(event=>event.kind==='end').length>=count,'the Turn to end');
// The live session the fake holds for a stored one, to hold or release its Turn as the probe's slow model did.
export const liveOf=stored=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===stored);
// Attachments (#1494, the probe's section 18): what a person attached reaches the Engine its own way, staged as "@"
// stages its references (lib/conversation-start.mjs sendStaged), and the Agent's Turn reads it. Every file is given as
// the route gives it, its own bytes.
export const fileOf=(name,type,text)=>({name,type,body:Buffer.from(text)});
export const pixel=fileOf('shot.png','image/png','\x89PNG\r\n\x1a\nimage');
export const staging={files:{list:folder=>listAgentFiles(connection,folder),download:file=>downloadAgentFile(connection,file)},
 turns:{send:sendTurn,attach:attachReference,detach:detachImage,letRetryGo}};
export const sendWith=(conversation,{text,files=[],links=[],refs=[]})=>sendStaged(/** @type {any} */(staging),{conversation,message:text,files,links,refs});
export const userRows=session=>fake.settings.sessions.get(session).messages.filter(each=>each.role==='user').map(each=>each.content);
export const filesOn=session=>fake.settings.chat.attached.filter(each=>each.live===liveOf(session).live&&each.kind==='file').map(each=>each.name);
export const stagedAt=`/opt/data/profiles/${PROFILE}/attachments`;
// The Engine's own requests of a Turn (#1484): a question and a Permission request are the Conversation's events, kept
// with the Turn whether or not anyone reads it, and answered by the Conversation's acts.
export const asking=(conversation,kind)=>until(()=>turnEvents(conversation,0).findLast(event=>event.kind==='asking'&&event.ask.kind===kind),`the ${kind} to be asked`);
export const guarded=(key)=>({approval:()=>({command:'publish the post',description:'Publish to the page',pattern_key:key}),run:()=>({published:true})});
// A sub-agent a Turn hands work to (#1488, the probe's section 8, lines 16.1 to 16.5): delegate_task answers at once, and the sub-agent's
// events come on the Conversation's session after the Turn ended; the holder keeps each one's view by its id.
export const handOver=goal=>`CALL delegate_task ${JSON.stringify({goal,context:''})}\nREPLY handed over`;
export const subOf=(conversation,id)=>subagents(conversation).find(sub=>sub.id===id);
// A rate limit's reset (#1493): the Engine ends a Turn whose model calls the provider refused for its rate limit with the
// moment the limit lifts (section 15 of the probe). The holder retries it then, as Hermes Desktop's Retry does: the
// session cut before the person's message and its words sent again, so the Conversation holds it once.
export const rows=session=>fake.settings.sessions.get(session).messages.filter(row=>['user','assistant'].includes(row.role)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''} ${row.content.split('\n').at(-1)}`);
// #1486: a Turn lives on the Engine, not in gtmworks's process. forgetTurns() is that process starting again: every
// socket is closed and nothing it held is kept, while the fake Engine runs on.
export const restartHolder=()=>forgetTurns();
// A Step that asks the Engine's approval first, as a plugin's hook does (the probe's line 4.1): a new rule key each call.
export const guardedStep=()=>fake.settings.chat.tools.set('guarded',{approval:()=>({command:'guarded',description:'a guarded act',pattern_key:`guarded:${randomUUID()}`}),run:()=>({ran:true})});
// A session from another app (#1498): the person's uploaded log is put on the Engine's disk, imported by the Engine into
// the Agent's profile, its folder removed, and the imported session then takes the Conversation's next Turn.
export const logOf=rows=>new TextEncoder().encode(rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
export const claudeLog=(id='claude-1')=>logOf([{type:'summary',summary:'Pricing page review'},
 {type:'user',sessionId:id,message:{role:'user',content:'Review the pricing page copy'}},
 {type:'assistant',sessionId:id,message:{role:'assistant',content:'Shorten the headline.'}}]);
export const codexLog=()=>logOf([{type:'session_meta',payload:{id:'codex-1'}},
 {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Draft a launch email'}]}},
 {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Subject: We are live'}]}}]);
export const leftOnDisk=()=>[...fake.settings.fileBytes.keys()].filter(path=>/^\/opt\/data\/\.(claude|codex)\//.test(path));

// A Team chat's Agent moved (#2844): the Bot Chat of another profile, made on the fake Engine, and a Run started on a profile's chat.
export const MOVED='moved';
export async function movedChat() {
 fake.settings.profiles.set(MOVED,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 const made=await fetch(`${fake.address}/p/${MOVED}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 const id=(await made.json()).session.id;
 fake.settings.botChats.set(MOVED,{id,title:'Bot Chat'});
 fake.settings.chat.watch.trim(id,false); fake.settings.chat.watch.keep(id,false);
 return id;
}
export const startOn=async(profile,session,input)=>{
 const answer=await fetch(`${fake.address}/p/${profile}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input,session_id:session})});
 assert.equal(answer.status,202);
 return (await answer.json()).run_id;
};
// Who wrote each message, kept as the database keeps it (#4482, supabase/tests/conversation_writer_rows.sql proves its own
// functions): a record by its send's key, given its message's row and uid, and moved to the row a retry sent it again on.
export function writerRecords() {
 /** @type {{conversation_id:string,send_key:string,person_id:string,message_row:number|null,message_uid:string|null}[]} */
 const records=[]; const calls=[];
 const rpc=async(name,args)=>{
  calls.push({name,args});
  if(name==='record_conversation_writer') {
   let kept=records.find(each=>each.conversation_id===args.conversation&&each.send_key===args.send_key);
   if(!kept) records.push(kept={conversation_id:args.conversation,send_key:args.send_key,person_id:args.person,message_row:args.message_row??null,message_uid:args.message_uid??null});
   if(args.message_row&&(!args.message_uid||kept.message_row===null||kept.message_row===args.message_row)) {
    kept.message_uid=args.message_uid??(kept.message_row===args.message_row?kept.message_uid:null); kept.message_row=args.message_row;
   }
  }
  return {data:true,error:null};
 };
 return {records,calls,service:{rpc},of:conversation=>records.filter(each=>each.conversation_id===conversation).map(({person_id,message_row,message_uid})=>[person_id,message_row,message_uid]),
  moved:async({conversation,from,to})=>{
   const kept=records.find(each=>each.conversation_id===conversation&&(each.message_row===to.row||(each.message_uid&&from.uid?each.message_uid===from.uid:each.message_row===from.row)));
   if(kept) { kept.message_uid=to.uid??(kept.message_row===to.row?kept.message_uid:null); kept.message_row=to.row; }
  }};
}
