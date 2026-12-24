// The probe of #4658 (run.sh beside it, docs/engine-probes/chat-routine.md): an Agent asked in a chat to do something again and
// again calls Hermes's own scheduling tool. In its Team chat the result comes back to that chat, run from the ask to the
// result; in a private Conversation nothing is sent, and the Agent is told where the result is. Exits non-zero when an answer
// is not as recorded.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';

const AGENT=`ag-${'3'.repeat(32)}`, NEW=`ag-${'4'.repeat(32)}`;
const conn={address:engine.run,managementAddress:engine.manage,profile:AGENT,key:engine.key};
let bad=0;
const answer=(id,got,want,detail='')=>{ const same=JSON.stringify(got)===JSON.stringify(want); if(!same) bad++;
 console.log(`${same?'':'ANSWER CHANGED '}${id}: ${JSON.stringify(got)}${same?'':` (recorded: ${JSON.stringify(want)})`}${detail?` | ${detail}`:''}`); };
const until=async(what,find,seconds=90)=>{ for(let i=0;i<seconds*2;i+=1) { const got=await find(); if(got) return got; await sleep(500); } return fail(what,'nothing in time'); };
const textOf=message=>typeof message.content==='string'?message.content:JSON.stringify(message.content??'');
const messages=async session=>(await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${AGENT}&order=latest&limit=100`))).messages;
const jobs=async()=>must('list the Agent\'s jobs',manage(`/api/cron/jobs?profile=${AGENT}`));
// Hermes holds this tool back until its tool search names it, so a model calls it with Hermes's `tool_call`.
const schedule=args=>`CALL tool_call ${JSON.stringify({name:'cronjob_manage',arguments:args})}`;
const make=(name,more={})=>schedule({action:'create',name,prompt:`REPLY numbers of ${name}`,schedule:'0 9 * * 1',...more});

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(AGENT);
 const {session}=await openBotChat(conn,{name:'Probe'});
 const inTeam=async words=>{ const word=`done ${randomUUID().slice(0,8)}`;
  const run=await sendBotChat(conn,{session,input:`Message from Nour:\n${words}\nREPLY ${word}`,idempotencyKey:randomUUID()}); if(typeof run!=='string') fail('send',JSON.stringify(run));
  return until(`the turn of ${word}`,async()=>{ const all=await messages(session); const end=all.findIndex(one=>one.role==='assistant'&&textOf(one).includes(word)); if(end<0) return null;
   const start=all.findIndex(one=>one.role==='user'&&textOf(one).includes(word)); return all.slice(start,end).filter(one=>one.role==='tool').map(one=>{ try { return JSON.parse(textOf(one)); } catch { return fail('the tool',textOf(one)); } }); }); };
 const ws=engineSocket(conn,{path:'/api/ws',search:{token:engine.key}}); const wait=new Map(); let id=0;
 await new Promise((ready,broke)=>{ ws.addEventListener('error',()=>broke(new Error('the socket did not open')));
  ws.addEventListener('message',message=>{ const frame=JSON.parse(message.data); if(frame.params?.type==='gateway.ready') ready(undefined); if(frame.id!==undefined) wait.get(frame.id)?.(frame); }); });
 const rpc=(method,params)=>new Promise(told=>{ const at=++id; wait.set(at,told); ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params})); });
 const opened=await rpc('session.create',{profile:AGENT,idempotency_key:`gtmworks:${randomUUID()}`}); const own=opened.result; if(!own?.session_id) fail('open a private Conversation',JSON.stringify(opened));
 const inPrivate=async words=>{ const word=`done ${randomUUID().slice(0,8)}`; await rpc('prompt.submit',{session_id:own.session_id,text:`${words}\nREPLY ${word}`});
  return until(`the private turn of ${word}`,async()=>{ const all=await messages(own.stored_session_id).catch(()=>[]); const end=all.findIndex(one=>one.role==='assistant'&&textOf(one).includes(word)); if(end<0) return null;
   const start=all.findIndex(one=>one.role==='user'&&textOf(one).includes(word)); return all.slice(start,end).filter(one=>one.role==='tool').map(one=>{ try { return JSON.parse(textOf(one)); } catch { return fail('the tool',textOf(one)); } }); }); };
 const outside=/telegram|deliver='all'|local-only|CLI/i;
 const seen=said=>[said.success,said.deliver,outside.test(said.message)];

 const [weekly]=await inTeam(make('weekly'));
 answer('R1 made in the Team chat, with no target',seen(weekly),[true,'bot-chat',false],weekly.message);
 answer('R1 with the target "origin", the chat it was asked in',seen((await inTeam(make('asked',{deliver:'origin'})))[0]),[true,'bot-chat',false]);
 const [quiet]=await inTeam(make('quiet',{deliver:'local'}));
 answer('R2 made in the Team chat to be kept only',seen(quiet).slice(0,2),[true,'local'],quiet.message);
 const [mine]=await inPrivate(make('private'));
 answer('R3 made in a private Conversation',[mine.success,mine.deliver==='bot-chat',outside.test(mine.message),/private chat: each is kept with the Routine/.test(mine.message)],[true,false,false,true],mine.message);
 const [moved]=await inPrivate(schedule({action:'update',job_id:mine.job_id,deliver:'bot-chat'}));
 answer('R3 and sent to the Team chat once the person agrees',[moved.success,(await jobs()).find(job=>job.id===mine.job_id)?.deliver],[true,'bot-chat']);
 answer('R6 the Agent is told of no command that takes it back',[weekly,quiet,mine].map(made=>/\/cron|without a card|tell_user/.test(JSON.stringify(made))),[false,false,false]);
 answer('R6 its runs have every tool a Routine has',(await jobs()).filter(job=>[mine.job_id,weekly.job_id].includes(job.id)).map(job=>job.enabled_toolsets??null),[null,null]);
 answer('R6 and changed later, with no card',(await inTeam(schedule({action:'update',job_id:weekly.job_id,schedule:'0 8 * * 1'})))[0].success,true);
 // From the ask to the result: the Routine is run now, and what it answered is read in the Team chat.
 await must('run the Routine now',manage(`/api/cron/jobs/${weekly.job_id}/trigger?profile=${AGENT}`,{method:'POST',body:{}}));
 const arrived=await until('the result in the Team chat',async()=>(await messages(session)).find(one=>one.role==='user'&&textOf(one).startsWith('[Cronjob "weekly" output')),180);
 answer('R4 a run of it',textOf(arrived).includes('numbers of weekly'),true,textOf(arrived).slice(0,120));
 answer('R4 nothing in the private Conversation',(await messages(own.stored_session_id)).some(one=>textOf(one).startsWith('[Cronjob')),false);
 // An Agent whose Team chat nobody opened yet: Hermes delivers only into one that is there, so it is opened first.
 await makeProfile(NEW); const born=(await rpc('session.create',{profile:NEW,idempotency_key:`gtmworks:${randomUUID()}`})).result;
 const word=`done ${randomUUID().slice(0,8)}`; await rpc('prompt.submit',{session_id:born.session_id,text:`${make('first',{deliver:'bot-chat'})}\nREPLY ${word}`});
 const [first]=await until('the new Agent\'s turn',async()=>{ const all=(await manage(`/api/sessions/${encodeURIComponent(born.stored_session_id)}/messages?profile=${NEW}&limit=50`)).json?.messages??[];
  return all.some(one=>one.role==='assistant'&&textOf(one).includes(word))?all.filter(one=>one.role==='tool').map(one=>JSON.parse(textOf(one))):null; });
 const chats=await must('list the new Agent\'s sessions',manage(`/api/sessions?profile=${NEW}&limit=100`));
 answer('R5 sent to a Team chat nobody had opened',[first.success,first.deliver,(chats.sessions??chats).some(one=>one.title==='Bot Chat')],[true,'bot-chat',true],JSON.stringify(first).slice(0,400));
 ws.close();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
