// One Engine's half of the probe of a summary written in a Team chat's Turn (#5505, run.sh beside it). Each case is a
// Bot Chat of its own Agent, spoken to as gtmworks speaks to it (lib/engine/bot-chat.mjs): message A is answered, then B, and a
// summary is written in its Turn. The fake model follows the newest request it is given, so a summary that asks for A
// again has A answered twice. It exits non-zero when an answer is not as recorded.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,waitRun,sleep,docker} from '../engine-stack/engine.mjs';
import {liveRows} from '../../../lib/compaction-carrier.mjs';
import {deliveryOf} from '../../../lib/team-chat-message.mjs';
import {openBotChat,readBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {readRun} from '../../../lib/engine/runs.mjs';
import {forgetWatches,watchTeamChat} from '../../../lib/engine/turns/watch.mjs';
import {stopTeamChatTurn} from '../../../lib/engine/turns/team-stop.mjs';

const mode=process.argv[2];
const TRIGGER=80000, FILLER='words '.repeat(2000);
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${mode} ${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
// Every row the Engine's store holds for a session, the archived ones too, as it wrote them.
const rowsOf=(profile,session)=>JSON.parse(docker('exec','-u','10000',engine.container,'python3','-c',`
import json, sqlite3, sys
db = sqlite3.connect(f'file:/opt/data/profiles/{sys.argv[1]}/state.db?mode=ro', uri=True, timeout=30)
db.row_factory = sqlite3.Row
print(json.dumps([{**dict(row), 'content': None if row['role'] == 'tool' else row['content']} for row in db.execute('SELECT id, role, content, display_kind, message_uid, platform_message_id AS delivery, active, compacted, tool_calls IS NOT NULL AS tool_calls, absorbed_message_uids AS absorbed, _compressed_summary AS summary FROM messages WHERE session_id = ? ORDER BY id', (sys.argv[2],))]))`,profile,session));
// A correction, as Hermes's own Desktop sends one into a Turn (gtmworks sends none into a Team chat).
const steer=(profile,session,words)=>docker('exec','-u','10000','-w','/opt/hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',`
import asyncio, sys
from pathlib import Path
from hermes_cli.gateway_client import connect_gateway
from hermes_cli.gateway_runtime import discover_gateway_endpoint
async def main(profile, session, words):
    async with connect_gateway(discover_gateway_endpoint(Path('/opt/data/profiles') / profile, timeout=10).endpoint) as client:
        held = await client.rpc('session.resume', session_id=session, omit_messages=True)
        print(await client.rpc('session.steer', session_id=session, execution_generation=held['execution_generation'], text=words))
asyncio.run(main(*sys.argv[1:]))`,profile,session,words);
const RESTATED='[STILL IN PROGRESS', END='--- END OF CONTEXT SUMMARY';
const text=row=>String(row.content??'');

const until=async(what,find,seconds=90)=>{ for(const by=Date.now()+seconds*1000;Date.now()<by;await sleep(1000)) { const got=await find(); if(got) return got; } return fail(what,'nothing in time'); };

await main(async()=>{
 const agents=[];
 const chat=async()=>{
  const profile=`ag-${randomUUID().replaceAll('-','')}`; agents.push(profile);
  await makeProfile(profile);
  await must('set the trigger',manage(`/api/config?profile=${profile}`,{method:'PUT',body:{config:{compression:{threshold_tokens:TRIGGER}}}}));
  // A profile just made is refused until the Engine serves it.
  const {session}=await until('the chat to open',async()=>{ const got=await openBotChat(conn(profile),{name:'Lead'}); return got.state==='found'&&got; });
  const send=input=>{ const idempotencyKey=randomUUID(); return until('the send to be taken',async()=>{ const run=await sendBotChat(conn(profile),{session,input,idempotencyKey}); return typeof run==='string'&&run; }); };
  return {profile,session,send,say:async input=>waitRun(profile,await send(input),{timeout:180000}),rows:()=>rowsOf(profile,session)};
 };
 // A command prints its lines a set number of times (once, unless said): the fake model starts a request written again after a
 // summary from its first call.
 const work=(count,{wait=0,times=1}={})=>{ const key=randomUUID(); return Array.from({length:count},(_,i)=>`CALL terminal ${JSON.stringify({command:`mkdir -p /tmp/${key}-${i}; n=$(ls /tmp/${key}-${i} | wc -l); touch /tmp/${key}-${i}/$n; ${wait?`sleep ${wait}; `:''}if [ $n -lt ${times} ]; then seq ${i+1}0000 ${i+1}1900; fi`})}`); };
 const fill=async(one,count)=>{ for(let i=1;i<=count;i++) await one.say(`Message from Mona: earlier ${i}. ${FILLER}\nREPLY earlier answer ${i}`); };
 // The whole chat as gtmworks reads it, a page at a time.
 const chatOf=async one=>{
  const read=new Map();
  for(let offset=0;;offset+=50) {
   // The first read of a store just made can take longer than gtmworks waits for one, with every chat of the probe at work.
   const page=await until('the chat read',async()=>{ const got=await readBotChat(conn(one.profile),one.session,{offset}); return got.state==='found'&&got; });
   for(const row of [...page.prefix,...page.messages]) read.set(row.id,row);
   if(!page.more) return liveRows([...read.values()].sort((a,b)=>a.id-b.id));
  }
 };
 // What a case left: how often each answer was said, the message each summary in force left the Agent on (the one it restates, or
 // else the newest whose own row is still there after it), every kind the message was written with, and how often a person's chat
 // shows each message as the one it was sent as (by its delivery, or by its words for news, which has none).
 const left=async(one,{messages,replies})=>{
  const rows=one.rows(), sent=Object.fromEntries(Object.entries(messages).map(([name,which])=>[name,which(rows.filter(row=>row.role==='user'&&!row.summary))]));
  const nameOf=uid=>Object.keys(sent).find(name=>sent[name]?.message_uid===uid);
  const summary=rows.findLast(row=>row.summary&&row.active), restated=summary&&text(summary).includes(RESTATED);
  const kept=Object.keys(sent).findLast(name=>rows.some(row=>row.active&&row.id>=summary?.id&&row.message_uid===sent[name]?.message_uid));
  const absorbed=JSON.parse(summary?.absorbed??'[]').map(nameOf).filter(Boolean);
  const drawn=await chatOf(one);
  const shown=name=>drawn.filter(row=>row.display_kind===sent[name].display_kind&&(sent[name].delivery?deliveryOf(row)===deliveryOf({...sent[name],platform_message_id:sent[name].delivery}):text(row)===text(sent[name]))).length;
  return {
   said:Object.fromEntries(replies.map(reply=>[reply,new Set(rows.filter(row=>row.role==='assistant'&&!row.summary&&text(row).trim()===reply).map(row=>row.message_uid)).size])),
   summaries:new Set(rows.filter(row=>row.summary&&text(row).includes(END)).map(row=>row.message_uid)).size,
   goesOnWith:restated?absorbed.at(-1)??'another':kept??null,
   kinds:[...new Set(rows.filter(row=>row.role==='user'&&!row.summary&&row.message_uid===sent.B?.message_uid).map(row=>row.display_kind))],
   shown:{A:shown('A'),B:shown('B')},
  };
 };
 const says=words=>rows=>rows.find(row=>text(row).includes(words));
 const A='Message from Mona: what is the budget?\nREPLY the budget is ten', PLAN='Message from Nour: write the plan';
 const messages={A:says('what is the budget'),B:says('write the plan')}, replies=['the budget is ten','the plan is written'];
 const cases={
  'summarised':async one=>{ await one.say(A); await one.say([PLAN,...work(22,{wait:.4}),'REPLY the plan is written'].join('\n')); return left(one,{messages,replies}); },
  'kept':async one=>{ await fill(one,18); await one.say(A); await one.say([PLAN,...work(5),'REPLY the plan is written'].join('\n')); return left(one,{messages,replies}); },
  'twice':async one=>{ await one.say(A); await one.say([PLAN,...work(44,{wait:.2}),'REPLY the plan is written'].join('\n')); return left(one,{messages,replies}); },
  'at its start':async one=>{
   const long=Array.from({length:12},(_,i)=>`LATER CALL terminal ${JSON.stringify({command:`echo ${i}; : ${'words '.repeat(1400)}`})}`);
   await one.say(['Message from Mona: hello','REPLY hello',...long,'LATER REPLY the budget is ten'].join('\n'));
   await one.say('Message from Mona: what is the budget?'); await one.say([PLAN,FILLER.repeat(6),'REPLY the plan is written'].join('\n')); return left(one,{messages,replies});
  },
  'news':async one=>{
   await one.say(['Message from Mona: what is the budget?',`CALL kanban_create ${JSON.stringify({title:'Logo',assignee:one.profile,body:`CALL kanban_complete ${JSON.stringify({summary:'the logo'})}\nREPLY ok`})}`,'REPLY the budget is ten',...work(22,{wait:.4}).map(line=>`LATER ${line}`),'LATER REPLY the news is told'].join('\n'));
   const news=rows=>rows.find(row=>/Kanban t_|^\[kanban\]/.test(text(row)));
   await until('the news of the Task',()=>{ const rows=one.rows(); const at=rows.findIndex(row=>row===news(rows)); return at>=0&&rows.slice(at).some(row=>row.role==='assistant'&&row.active&&!row.tool_calls&&!row.summary&&['the news is told','fake reply'].includes(text(row).trim())); });
   return left(one,{messages:{A:messages.A,B:news},replies:['the budget is ten','the news is told']});
  },
  'corrected':async one=>{
   await one.say(A); const run=await one.send([PLAN,...work(12,{wait:.4}),'REPLY the plan is written'].join('\n'));
   await until('the first step',()=>one.rows().some(row=>row.role==='tool'));
   steer(one.profile,one.session,['make it shorter',...work(22,{wait:.2}),'REPLY the short plan is written'].join('\n'));
   await waitRun(one.profile,run,{timeout:180000}); return left(one,{messages:{...messages,correction:says('make it shorter')},replies:[...replies,'the short plan is written']});
  },
  'stopped':async one=>{
   const agent=randomUUID(), watch=watchTeamChat(conn(one.profile),{agent,company:randomUUID()});
   await one.say(A); const run=await one.send([PLAN,...work(22,{wait:.4}),...work(20,{wait:1,times:0}),'REPLY the plan is written'].join('\n'));
   await until('the summary',()=>one.rows().some(row=>row.summary));
   await until('the stop',async()=>(await stopTeamChatTurn(agent,conn(one.profile))).state==='stopped');
   await until('its end',async()=>(await readRun({...conn(one.profile),run})).status==='cancelled'); await sleep(4000);
   await one.say('Message from Mona: thanks\nREPLY you are welcome'); watch.leave();
   return left(one,{messages,replies:[...replies,'you are welcome']});
  },
  'the same words':async one=>{
   await one.say(['Message from Mona: hello','REPLY hello',...work(12,{wait:.2,times:2}).map(line=>`LATER ${line}`),'LATER REPLY went on'].join('\n'));
   await one.say('Message from Mona: go on'); await one.say('Message from Mona: go on');
   const mine=rows=>rows.filter((row,at)=>text(row)==='Message from Mona: go on'&&rows.findIndex(one=>one.message_uid===row.message_uid)===at);
   return left(one,{messages:{A:rows=>mine(rows)[0],B:rows=>mine(rows)[1]},replies:['went on']});
  },
 };
 const once={'the budget is ten':1,'the plan is written':1};
 const recorded={
  summarised:once,kept:once,twice:once,'at its start':once,
  news:{'the budget is ten':1,'the news is told':1},
  corrected:{'the budget is ten':1,'the plan is written':0,'the short plan is written':1},
  stopped:{'the budget is ten':1,'the plan is written':0,'you are welcome':1},
  'the same words':{'went on':2},
 };
 const only=process.env.ONLY?.split(',');
 const shown=await Promise.all(Object.entries(cases).filter(([name])=>!only||only.includes(name)).map(async([name,run])=>{
  const one=await chat(); const got=await run(one);
  if(process.env.SHOW) for(const row of one.rows()) if(row.role!=='tool'&&!row.tool_calls) console.log(name,row.id,row.role,row.display_kind,row.active,row.compacted,row.summary,row.message_uid?.slice(0,8),row.absorbed,JSON.stringify(text(row).length>400?`${text(row).slice(0,80)} … ${text(row).slice(-300)}`:text(row)));
  return [name,got];
 }));
 // One summary may be followed by another: only `twice` asks for more than one.
 for(const [name,got] of shown) answer(name,{...got,summaries:Math.min(got.summaries,name==='twice'?2:1)},{said:recorded[name],summaries:name==='twice'?2:1,goesOnWith:name==='corrected'?'correction':'B',kinds:['internal_notification'],shown:{A:1,B:1}});
 forgetWatches();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
});
