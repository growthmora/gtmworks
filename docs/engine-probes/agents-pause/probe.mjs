// Probe of #5938: what Hermes's own stop holds on the pinned Engine, and what gtmworks's plugin adds to it. The Engine's own
// scheduler, dispatcher and webhook listener start the work, the probes' fake model keeps each request, and the chats are asked as
// gtmworks asks them. Run it through run.sh; `node probe.mjs stop`, `chats` or `pause` asks one part on a stack that is up.
import {createHmac,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {forgetTurns,openTurns,runCommand,sendTurn} from '../../../lib/engine/turns.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {markOwnerSession} from '../../../lib/engine/plugin.mjs';
import {runTeamChatCommand} from '../../../lib/engine/turns/team-command.mjs';
import {api,engine,fail,main,makeProfile,manage,must,restartEngine,sleep} from '../engine-stack/engine.mjs';

const LEAD=`co-${'5'.repeat(32)}`, NORA=`ag-${'6'.repeat(32)}`, BEN=`ag-${'7'.repeat(32)}`;
// Another Company on the same Engine: its main Agent and its Agent.
const OTHER=`co-${'8'.repeat(32)}`, ZOE=`ag-${'9'.repeat(32)}`;
const SECRET='probe-secret-that-is-long-enough-0000', LISTENER=engine.run.replace(/:\d+$/,':8644');
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const until=async(what,seconds,test)=>{ for(const by=Date.now()+seconds*1000;;) { const got=await test(); if(got) return got; if(Date.now()>by) fail(what,`not within ${seconds} s`); await sleep(500); } };
const asked=async(mark,since=0)=>(await (await fetch(`${process.env.MODEL_ADDRESS}/timings?contains=${encodeURIComponent(mark)}`)).json()).timings.filter(one=>one.tools&&one.at>=since);
const inEngine=script=>execFileSync('docker',['exec','-i','-u','10000','-w','/opt/hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',script],{encoding:'utf8'}).trim();
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const mark=()=>`MARK-${randomUUID().slice(0,8)}`;

// Hermes's own stop, written by its own function in one profile's home, and lifted there.
const stop=(...profiles)=>inEngine(`from agent import estop
from hermes_constants import set_hermes_home_override, reset_hermes_home_override
for name in ${JSON.stringify(profiles)}:
    token = set_hermes_home_override("/opt/data/profiles/" + name)
    try: estop.engage("the probe's")
    finally: reset_hermes_home_override(token)`);
const lift=(...profiles)=>inEngine(`import os
for name in ${JSON.stringify(profiles)}: os.unlink("/opt/data/profiles/" + name + "/ESTOP")`);

const routine=async(profile,prompt,schedule)=>(await must('make a Routine',manage(`/api/cron/jobs?profile=${profile}`,{method:'POST',body:{name:`Probe ${randomUUID().slice(0,8)}`,prompt,schedule,deliver:'local'}}))).id;
const trigger=(profile,id)=>manage(`/api/cron/jobs/${id}/trigger?profile=${profile}`,{method:'POST',timeout:60000});
const removeRoutine=(profile,id)=>must('delete a Routine',manage(`/api/cron/jobs/${id}?profile=${profile}`,{method:'DELETE'}));
// The Engine's own ledger of a Routine's runs, oldest first.
const ledger=(profile,id)=>JSON.parse(inEngine(`import json
from pathlib import Path
from hermes_cli.web_server_cron import _cron_store_scope
from cron.executions import list_executions
with _cron_store_scope(Path("/opt/data/profiles/${profile}")):
    print(json.dumps([row["status"] for row in reversed(list_executions(job_id="${id}", limit=50))]))`).split('\n').at(-1));
// Every minute of the next `count`, and no time after them for the rest of the day.
const next=count=>{ const at=Array.from({length:count},(_,n)=>new Date(Date.now()+(n+1)*60000)); return `${at.map(one=>one.getUTCMinutes()).join(',')} ${[...new Set(at.map(one=>one.getUTCHours()))].join(',')} * * *`; };
const task=async(profile,body)=>(await must('make a Task',manage('/api/plugins/kanban/tasks',{method:'POST',body:{title:`Probe ${randomUUID().slice(0,8)}`,body,assignee:profile}}))).task.id;
const readTask=id=>must('read a Task',manage(`/api/plugins/kanban/tasks/${id}`));
const event=async(profile,text)=>{
 const name=`${profile}-probe`, raw=JSON.stringify({text}), at=String(Math.floor(Date.now()/1000));
 inEngine(`import json
route = {"description": "probe", "events": [], "secret": "${SECRET}", "deliver": "log", "skills": [], "prompt": "{text}", "profile": "${profile}", "copied_by": "gtmworks", "created_at": "2026-12-26T00:00:00Z"}
for path in ("/opt/data/webhook_subscriptions.json", "/opt/data/profiles/${profile}/webhook_subscriptions.json"):
    try: held = json.load(open(path))
    except FileNotFoundError: held = {}
    held["${name}"] = route
    json.dump(held, open(path, "w"))`);
 const response=await fetch(`${LISTENER}/p/${profile}/webhooks/${name}`,{method:'POST',body:raw,headers:{'Content-Type':'application/json','X-Request-ID':randomUUID(),'X-Webhook-Timestamp':at,'X-Webhook-Signature-V2':createHmac('sha256',SECRET).update(`${at}.${raw}`).digest('hex')}});
 await response.text(); return response.status;
};

// A private Conversation, as gtmworks opens one; its goal and its loop are set by the Engine's own commands.
async function privateChat(profile) {
 const conversation=randomUUID(), opened=await openTurns(conn(profile),{conversation,session:null});
 if(opened.state!=='open') fail('open a Conversation',JSON.stringify(opened));
 const say=async text=>{ const sent=await sendTurn({conversation,text}); if(!['started','queued'].includes(sent.state)) fail('send',JSON.stringify(sent)); return sent; };
 const command=(name,arg)=>runCommand({conversation,name,arg,dispatch:true});
 return {conversation,session:opened.session,say,command,goal:async words=>{ const set=await command('/goal',words); if(!set.message) fail('/goal',JSON.stringify(set)); await say(set.message); }};
}
async function teamChat(profile) {
 const {session}=await openBotChat(conn(profile),{name:profile.slice(0,2)}); const agent=randomUUID(), company=randomUUID();
 const say=async input=>{ const run=await sendBotChat(conn(profile),{session,input,idempotencyKey:randomUUID()}); if(typeof run!=='string') fail('send',JSON.stringify(run)); return run; };
 const command=(name,arg)=>runTeamChatCommand(conn(profile),{agent,company,name,arg});
 return {session,say,command,goal:async words=>{ const set=await command('/goal',words); if(set.state!=='send') fail('/goal',JSON.stringify(set)); await say(set.message); }};
}
// How many Turns called the model with this mark in the next seconds, from now.
const goesOn=async(marks,seconds)=>{ const from=Date.now(); await sleep(seconds*1000); return Promise.all(marks.map(async one=>(await asked(one,from)).length>0)); };

async function hermes() {
 console.log('Hermes\'s own stop, in one Agent\'s profile');
 const missed=mark(), held=mark(), sent=mark(), hand=mark();
 const chat=await privateChat(NORA), team=await teamChat(NORA), goal=mark(), teamGoal=mark(), loop=mark();
 await chat.goal(`${goal}\nDELAY 2\nREPLY more`); await team.goal(`${teamGoal}\nDELAY 2\nREPLY more`);
 const looped=await privateChat(NORA); const set=await looped.command('/loop',`10s ${loop} REPLY looked`); console.log('   /loop:',JSON.stringify(set).slice(0,200)); if(set.message) await looped.say(set.message);
 await until('both goals go on',60,async()=>(await asked(goal)).length>2&&(await asked(teamGoal)).length>2);
 const job=await routine(NORA,`${missed}\nREPLY done`,next(3)), by=Date.now()+200000;
 const byHand=await routine(NORA,`${hand}\nREPLY done`,'0 5 1 1 *');
 stop(NORA); const from=Date.now();
 const made=await task(NORA,`${held}\nREPLY done`);
 const event1=await event(NORA,`${sent}\nREPLY done`);
 const own=mark(), teamOwn=mark();
 await (await privateChat(NORA)).say(`${own}\nREPLY here`);
 answer('H1 a private Conversation answers',Boolean(await until('the private reply',60,async()=>(await asked(own)).length)),true);
 const run=await trigger(NORA,byHand); await sleep(15000);
 answer('H2 Run now on a Routine: the Engine\'s answer, and whether it ran',[run.status,(await asked(hand)).length>0],[200,true]);
 answer('H3 a goal of a private Conversation goes on',(await goesOn([goal],15))[0],true);
 answer('H4 a goal of a Team chat goes on',(await goesOn([teamGoal],15))[0],true);
 answer('H5 a loop of a private Conversation goes on',(await goesOn([loop],30))[0],true);
 await chat.command('/goal','clear'); await team.command('/goal','clear'); await looped.command('/loop','stop');
 await sleep(5000); await team.say(`${teamOwn}\nREPLY here`);
 answer('H6 a Team chat answers',Boolean(await until('the team reply',60,async()=>(await asked(teamOwn)).length)),true);
 await sleep(Math.max(0,by-Date.now()));
 answer('H7 a Routine whose time came three times: runs',(await asked(missed)).length,0);
 answer('H8 an outside event: the Engine\'s answer, and whether its Run started',[event1,(await asked(sent)).length>0],[202,false]);
 answer('H9 a Task of that one Agent: whether its Run started',(await asked(held)).length>0,true);
 lift(NORA); await sleep(130000);
 answer('H10 after the lift the Routine ran once',(await asked(missed)).length,1);
 answer('H11 and the event never came back',(await asked(sent)).length,0);
 await removeRoutine(NORA,job); await removeRoutine(NORA,byHand);
}

// gtmworks's Pause, through the plugin's own route, as gtmworks presses it for a person.
const PERSON='20000000-0000-4000-8000-000000000001';
const press=(act,scope,{main:of=LEAD,reason=''}={})=>must(`${act} ${scope}`,manage(`/api/plugins/gtmworks/pause?profile=${of}`,{method:'POST',body:{act,scope,person:PERSON,reason}}));
const chatOf=async profile=>({...await privateChat(profile),profile});

async function chats() {
 console.log('gtmworks\'s Pause of one Agent, and its chats');
 const chat=await privateChat(NORA), team=await teamChat(NORA), goal=mark(), teamGoal=mark(), loop=mark();
 const looped=await privateChat(NORA); await looped.command('/loop',`30s ${loop} REPLY looked`);
 await chat.goal(`${goal}\nDELAY 20\nREPLY more`); await team.goal(`${teamGoal}\nDELAY 20\nREPLY more`);
 await until('both goals go on by themselves',90,async()=>(await asked(goal)).length>1&&(await asked(teamGoal)).length>1);
 await press('pause',NORA,{reason:'the probe'}); await sleep(6000);
 // The model answers each 20 seconds after it was asked; a Turn that was ended no longer waits for it.
 const own=mark(), teamOwn=mark(), from=Date.now();
 await chat.say(`${own}\nREPLY here`); await team.say(`${teamOwn}\nREPLY here`);
 await until('both are answered',60,async()=>(await asked(own)).length&&(await asked(teamOwn)).length);
 answer('P1 with one Agent paused while its goals work, its private and its Team chat answer a person within 5 seconds',Date.now()-from<5000,true);
 answer('P2 and its goal, its Team chat\'s goal and its loop go on',await goesOn([goal,teamGoal,loop],40),[false,false,false]);
 await press('lift',NORA); await sleep(4000);
 answer('P3 after the lift they go on by themselves',await goesOn([goal,teamGoal,loop],45),[true,true,true]);
 await chat.command('/goal','clear'); await team.command('/goal','clear'); await looped.command('/loop','stop');
}

const standing=async(of=LEAD)=>(await must('read what is paused',manage(`/api/plugins/gtmworks/pause?profile=${of}`))).standing.map(({scope,by,person,reason})=>({scope,by,person,reason}));
const turnDone=async(chat,words)=>until('the reply',90,async()=>{ const {messages}=await must('read the session',manage(`/api/sessions/${encodeURIComponent(chat.session)}/messages?profile=${chat.profile}&order=latest&limit=8`)); return messages.some(one=>one.role==='assistant'&&String(one.content).includes(words))&&messages; });
// Work that asks the model again every 50 seconds, four times: a Run that was ended never does.
const long=one=>`${one}\nDELAY 50\n${'CALL todo {"todos":[]}\n'.repeat(3)}REPLY done`;
const calls=async marks=>Promise.all(marks.map(async one=>(await asked(one)).length));

async function pauses() {
 console.log('gtmworks\'s Pause of a whole Company, beside another Company on the same Engine');
 const [task1,routine1,event1,task2,routine2]=Array.from({length:5},mark);
 const jobs=[[NORA,await routine(NORA,long(routine1),next(1))],[ZOE,await routine(ZOE,long(routine2),next(1))]];
 const cut=await task(NORA,long(task1)), others=await task(ZOE,long(task2)); await event(NORA,long(event1));
 await until('all five work',150,async()=>(await calls([task1,routine1,event1,task2,routine2])).every(Boolean));
 await press('pause','team',{reason:'the probe'}); const from=Date.now();
 const over=await until('the running Task and the Routine\'s Run are ended',60,async()=>{ const read=await readTask(cut); return read.task.status!=='running'&&!['running','claimed'].includes((await ledger(NORA,jobs[0][1])).at(-1))&&read; });
 console.log('   ended after',Date.now()-from,'ms'); await sleep(5000);
 const all=[task1,routine1,event1,task2,routine2], had=await calls(all);
 answer('P4 the Task that worked: its status, and how its Run ended',[over.task.status,over.runs.at(-1).outcome,over.runs.at(-1).error],['ready','reclaimed','manual_reclaim: gtmworks: paused']);
 answer('P5 the Routine\'s Run that worked ended as',(await ledger(NORA,jobs[0][1])).at(-1),'cancelled');
 await sleep(60000);
 answer('P6 the paused Company\'s Task, Routine\'s Run and outside event asked the model again in the next minute, and the other Company\'s Task and Routine',(await calls(all)).map((count,n)=>count>had[n]),[false,false,false,true,true]);
 const [missed,held,sent,theirs]=Array.from({length:4},mark);
 jobs.push([NORA,await routine(NORA,`${missed}\nREPLY done`,next(3))]); const by=Date.now()+200000;
 const waits=await task(NORA,`${held}\nREPLY done`); await event(NORA,`${sent}\nREPLY done`);
 await restartEngine();
 await until('they are served again',120,async()=>(await Promise.all([LEAD,NORA,ZOE].map(one=>api(`/p/${one}/v1/toolsets`).catch(()=>({status:0}))))).every(one=>one.status===200));
 forgetTurns();
 answer('P7 after the Engine\'s restart it stands',await standing(),[{scope:'team',by:'person',person:PERSON,reason:'the probe'}]);
 answer('P8 and the other Company has none',await standing(OTHER),[]);
 const theirTask=await task(ZOE,`${theirs}\nREPLY done`);
 const lead=await chatOf(LEAD); await lead.say(`CALL kanban_create {"title":"Asked while paused","body":"Say it.","assignee":"${NORA}"}\nREPLY the Task waits`);
 const made=(await turnDone(lead,'the Task waits')).find(one=>one.role==='tool'&&String(one.content).includes('"paused"'));
 answer('P9 a person\'s chat answers, and a Task asked for there comes back with why it waits',/is paused, so the Task waits/.test(String(made?.content)),true);
 await sleep(Math.max(0,by-Date.now()));
 answer('P10 a Routine whose time came three times, a waiting Task and an outside event of the paused Company, and a Task of the other: started',(await calls([missed,held,sent,theirs])).map(Boolean),[false,false,false,true]);
 answer('P11 the waiting Task still waits, with no line of it on its page',[(await readTask(waits)).task.status,(await readTask(waits)).events.map(one=>one.kind)],['ready',['created']]);
 const before=await calls([task1]); await press('lift','team'); await sleep(130000);
 answer('P12 after the lift the Routine that missed three times ran',(await calls([missed]))[0],1);
 answer('P13 the waiting Task started, and the cut one again from its beginning',[(await calls([held]))[0]>0,(await calls([task1]))[0]>before[0]],[true,true]);
 for(const [profile,id] of jobs) await removeRoutine(profile,id);
 for(const id of [cut,others,waits,theirTask]) await manage(`/api/plugins/kanban/tasks/${id}`,{method:'PATCH',body:{status:'archived'}});
}

async function one() {
 console.log('gtmworks\'s Pause of one Agent, beside another of its team, and the main Agent\'s own');
 await press('pause',NORA);
 const marks=Array.from({length:4},mark);
 const jobs=[[NORA,await routine(NORA,`${marks[0]}\nREPLY done`,next(1))],[BEN,await routine(BEN,`${marks[1]}\nREPLY done`,next(1))]];
 const tasks=[await task(NORA,`${marks[2]}\nREPLY done`),await task(BEN,`${marks[3]}\nREPLY done`)];
 await sleep(140000);
 answer('P14 one Agent paused: its Routine and its Task started, and the other Agent\'s',(await calls(marks)).map(Boolean),[false,true,false,true]);
 await press('lift',NORA);
 for(const [profile,id] of jobs) await removeRoutine(profile,id);
 for(const id of tasks) await manage(`/api/plugins/kanban/tasks/${id}`,{method:'PATCH',body:{status:'archived'}});
 // The main Agent's tool: by itself in a Routine's Run, and in a person's chat with and without the mark gtmworks writes for a Manager.
 const itself=async asks=>{ const id=await routine(LEAD,`CALL gtmworks_pause_agents ${JSON.stringify(asks)}\nREPLY done`,'0 5 1 1 *'); const had=(await ledger(LEAD,id)).length;
  await trigger(LEAD,id); await until('its Run ends',60,async()=>{ const runs=await ledger(LEAD,id); return runs.length>had&&!['running','claimed'].includes(runs.at(-1)); }); await removeRoutine(LEAD,id); return standing(); };
 const chat=await chatOf(LEAD), asks=async(asked,tools)=>{ const words=`told ${mark()}`; if(tools) { const marked=await markOwnerSession(conn(LEAD),{session:chat.session,person:PERSON,tools}); if(marked.state!=='marked') fail('mark',JSON.stringify(marked)); }
  await chat.say(`CALL gtmworks_pause_agents ${JSON.stringify(asked)}\nREPLY ${words}`); await turnDone(chat,words); return standing(); };
 const owns={scope:'team',by:'agent',person:null,reason:'Two Agents post the same ad'};
 answer('P15 the main Agent pauses its team by itself',await itself({action:'pause',reason:owns.reason}),[owns]);
 const works=mark(); const its=await task(LEAD,`${works}\nREPLY done`); await sleep(75000);
 answer('P16 and goes on working itself',(await calls([works]))[0]>0,true); await manage(`/api/plugins/kanban/tasks/${its}`,{method:'PATCH',body:{status:'archived'}});
 answer('P17 and lifts what it paused',await itself({action:'lift'}),[]);
 await press('pause','team'); const persons=[{scope:'team',by:'person',person:PERSON,reason:''}];
 answer('P18 a person\'s Pause it does not lift by itself',await itself({action:'lift'}),persons);
 answer('P19 nor when a Member with no right to it asks',await asks({action:'lift'}),persons);
 answer('P20 it does when a Manager\'s own message asks',await asks({action:'lift'},['connections','pause']),[]);
}

await main(async()=>{
 console.log(`Engine ${engine.image}`);
 const have=(await must('list profiles',manage('/api/profiles'))), names=(have.profiles??have).map(row=>row.name);
 const agents=[LEAD,NORA,BEN,OTHER,ZOE], missing=agents.filter(one=>!names.includes(one));
 for(const profile of missing) await makeProfile(profile);
 // Which Company each is of, as gtmworks writes it: the Company's shared Skills among its settings.
 inEngine(`import yaml
for name, company in ${JSON.stringify([[NORA,LEAD],[BEN,LEAD],[ZOE,OTHER]])}:
    path = "/opt/data/profiles/" + name + "/config.yaml"
    held = yaml.safe_load(open(path)) or {}
    held.setdefault("skills", {})["external_dirs"] = ["/opt/data/profiles/cs-" + company[3:] + "/skills"]
    yaml.safe_dump(held, open(path, "w"))`);
 await until('they are served',120,async()=>(await Promise.all(agents.map(one=>api(`/p/${one}/v1/toolsets`)))).every(one=>one.status===200));
 const halves={stop:hermes,chats,pause:pauses,one}, chosen=process.argv.slice(2);
 for(const [name,half] of Object.entries(halves)) if(!chosen.length||chosen.includes(name)) await half();
 forgetTurns();
 if(bad) fail('the recorded answers',`${bad} changed`);
 console.log('PROBE PASSED');
 process.exit(0);
});
