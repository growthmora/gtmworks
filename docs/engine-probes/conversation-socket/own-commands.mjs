// Probe of #1502: Hermes's own commands of spec #1460 (`/bg`, `/btw`, `/agents`, `/plan`, `/moa`, `/bundles`,
// `/suggestions`, `/blueprint`, `/whoami`, `/pause`, `/skills pending|approve|reject|diff`, `/memory pending`), run on
// the management listener's JSON-RPC socket (/api/ws) as Hermes Desktop runs each one
// (apps/desktop/src/app/session/hooks/use-prompt-actions/slash.ts and slash-desktop-commands.ts in the pinned v0.23.0):
// `/bg` and `/btw` with their own methods (`prompt.background`, `prompt.btw`), `/agents` with `subagent.list` and
// `process.list`, the others with `slash.exec`. On a throwaway Engine of the pinned image with the fake model; run it
// through own-commands.sh beside it. It prints one line per answer, with no ids and no times in it, so two runs print the
// same lines. #1757 adds 17.35 to 17.39: a /bg whose asking socket closed, heard again by a resumed session. #5549
// adds 17.40 to 17.43: what a /pause typed in one Conversation holds.
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const say=line=>console.log(line);
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);
const mark=()=>`probe ${randomUUID().slice(0,8)}`;
// Words of an answer with its ids and times taken out, on one line.
const plain=value=>String(value??'').replace(/\b(bg|btw)_[0-9a-f]{6}\b/g,'$1_<id>').replace(/\b[0-9a-f]{8}\b/g,'<id>')
 .replace(/probe [0-9a-f-]{8}/g,'<marker>').replace(/\s*\n\s*/g,' | ').trim();
const short=(value,most=160)=>{ const text=plain(value); return text.length>most?`${text.slice(0,most)}…`:text; };
const errorOf=got=>got.error?`error ${got.error.code}: ${short(got.error.message,120)}`:null;

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('close',event=>reject(new Error(`socket closed ${event.code}`)));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(frame.params); return; }
   if(frame.method) return;
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={},timeout=60000)=>new Promise((resolve,reject)=>{
  const at=++id; waiting.set(at,resolve);
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
  setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer in ${timeout/1000} s`)); },timeout);
 });
 const must=async(method,params,timeout)=>{ const got=await call(method,params,timeout); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 // The first event of `type` for `session` after those already counted (`from`), that `match` takes.
 const event=async(type,session,{from=0,match=()=>true,timeout=120000}={})=>{
  const until=Date.now()+timeout;
  for(;;) {
   const found=events.slice(from).find(each=>each.type===type&&each.session_id===session&&match(each.payload??{}));
   if(found) return found.payload??{};
   if(Date.now()>until) fail(`${type} on ${session}`,`none in ${timeout/1000} s`);
   await sleep(100);
  }
 };
 const close=()=>new Promise(resolve=>{ ws.addEventListener('close',()=>resolve(),{once:true}); setTimeout(resolve,3000); ws.close(); });
 return {ready,call,must,event,events,close};
}

const turn=async(socket,session,text)=>{
 const from=socket.events.length;
 await socket.must('prompt.submit',{session_id:session,text});
 return socket.event('message.complete',session,{from});
};
const storedRow=session=>manage(`/api/sessions/${encodeURIComponent(session)}?profile=${PROFILE}`);
const storedMessages=async session=>(await must(`read the messages of ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=100`))).messages;
const rowsOf=messages=>messages.filter(message=>message.role==='user'||message.role==='assistant').map(message=>`${message.role} "${short(message.content,60)}"`).join(', ');

// A Skill write held for approval, as an Agent's own `skill_manage` holds one while its profile's skills.write_approval is
// on (tools/skill_manager_tool.py `_apply_skill_write_gate`, tools/write_approval.py `stage_write`): the managed
// configuration holds the approval off for every profile (ADR 0062, "Every Agent learns by itself"), so the probe writes
// the held file the Engine would have written before that, in the profile's own `pending/skills/` folder.
function stageSkill(name,description) {
 const content=`---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nA Skill held for approval by the probe.\n`;
 const made=execFileSync('docker',['exec','-i','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-'],{encoding:'utf8',input:`import json, sys
sys.dont_write_bytecode = True
from hermes_constants import set_hermes_home_override
set_hermes_home_override('/opt/data/profiles/${PROFILE}')
from tools import write_approval as wa
record = wa.stage_write(wa.SKILLS, json.loads(${JSON.stringify(JSON.stringify({action:'create',name,content}))}),
                        summary=wa.skill_gist('create', '${name}', content=${JSON.stringify(content)}), origin='foreground')
print('PENDING=' + record['id'])
`});
 const id=/^PENDING=(\w+)$/m.exec(made)?.[1];
 if(!id) fail('stage a Skill write',made);
 return id;
}

await main(async()=>{
 say(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 const socket=openSocket();
 await socket.ready;
 await socket.must('client.capabilities',{server_requests:true});
 const parent=await socket.must('session.create',{profile:PROFILE});
 const live=parent.session_id;
 await turn(socket,live,`${mark()}\nREPLY the first reply`);

 // 1. /bg: a prompt in a background session of its own (prompt.background, the Desktop's and the TUI's path).
 const fromBg=socket.events.length;
 const bg=await socket.call('prompt.background',{session_id:live,text:`${mark()}\nREPLY done in the background`});
 const task=bg.result?.task_id;
 answer('17.1','prompt.background {session_id, text} answers',errorOf(bg)??`${Object.keys(bg.result).join(', ')}; task_id ${plain(task)}`);
 const done=await socket.event('background.complete',live,{from:fromBg,match:payload=>payload.task_id===task});
 answer('17.2','the background.complete event on the parent session carries',`${Object.keys(done).sort().join(', ')}; text "${short(done.text)}"`);
 const bgRow=await storedRow(task);
 answer('17.3','GET /api/sessions/<task_id>?profile= reads a stored session',bgRow.status===200?`${bgRow.status}; source ${bgRow.json?.source}; title ${bgRow.json?.title?`"${short(bgRow.json.title,60)}"`:'none'}; parent_session_id ${bgRow.json?.parent_session_id?(bgRow.json.parent_session_id===parent.stored_session_id?"the parent's":'another'):'none'}`:`${bgRow.status} ${short(bgRow.text,120)}`);
 answer('17.4','its stored messages',rowsOf(await storedMessages(task)));
 const listed=await must('list the profile\'s sessions',manage(`/api/sessions?profile=${PROFILE}&order=recent&limit=100`));
 answer('17.5','the profile\'s session list holds it',listed.sessions.some(one=>one.id===task)?'yes':'no');
 const resumed=await socket.must('session.resume',{session_id:task,profile:PROFILE});
 const again=await turn(socket,resumed.session_id,`${mark()}\nREPLY the background session goes on`);
 answer('17.6','session.resume of it, then prompt.submit',`"${short(again.text)}"; it holds ${rowsOf(await storedMessages(task))}`);
 answer('17.7','prompt.background with no text',errorOf(await socket.call('prompt.background',{session_id:live,text:''}))??'answered');

 // 2. /btw: a side question answered from a snapshot of the Conversation, while a Turn runs, which it does not stop.
 const rowsBefore=(await storedMessages(parent.stored_session_id)).length;
 const fromBtw=socket.events.length;
 await socket.must('prompt.submit',{session_id:live,text:`${mark()}\nDELAY 8\nREPLY the main reply`});
 await sleep(1500);
 const btw=await socket.call('prompt.btw',{session_id:live,text:'What did you reply first?'});
 const btwTask=btw.result?.task_id;
 answer('17.8','prompt.btw {session_id, text} during a Turn answers',errorOf(btw)??`${Object.keys(btw.result).join(', ')}; task_id ${plain(btwTask)}`);
 const side=await socket.event('btw.complete',live,{from:fromBtw,match:payload=>payload.task_id===btwTask});
 const main_=await socket.event('message.complete',live,{from:fromBtw});
 const order=socket.events.slice(fromBtw).filter(each=>each.session_id===live&&['btw.complete','message.complete'].includes(each.type)).map(each=>each.type).join(' then ');
 answer('17.9','the btw.complete event carries',`${Object.keys(side).sort().join(', ')}; question "${short(side.question)}"; text "${short(side.text)}"`);
 answer('17.10','the Turn it ran beside',`ends "${short(main_.text)}", status ${main_.status??'none'}; ${order}`);
 answer('17.11','rows the side question added to the session',String((await storedMessages(parent.stored_session_id)).length-rowsBefore-2));
 answer('17.12','prompt.btw with no text',errorOf(await socket.call('prompt.btw',{session_id:live,text:''}))??'answered');

 // 3. /agents: the Desktop reads the session's sub-agents and its background processes.
 const subagents=await socket.call('subagent.list',{session_id:live});
 answer('17.13','subagent.list {session_id} answers',errorOf(subagents)??`${Object.keys(subagents.result).join(', ')}; ${subagents.result.subagents?.length??'no'} sub-agents`);
 const processes=await socket.call('process.list',{session_id:live});
 answer('17.14','process.list {session_id} answers',errorOf(processes)??`${Object.keys(processes.result).join(', ')}; ${processes.result.processes?.length??'no'} processes`);
 const agentsExec=await socket.call('slash.exec',{session_id:live,command:'/agents'},90000);
 answer('17.15','slash.exec {command: /agents} answers',errorOf(agentsExec)??short(agentsExec.result.output??JSON.stringify(agentsExec.result)));

 // 4. The commands that run in slash.exec (the Desktop's `exec` surface).
 const exec=async(id,command)=>{
  const got=await socket.call('slash.exec',{session_id:live,command},90000);
  const result=got.result??{};
  answer(id,`slash.exec {command: ${plain(command)}} answers`,errorOf(got)??(result.type?`type ${result.type}; ${Object.keys(result).join(', ')}; message "${short(result.message,100)}"${result.notice?`; notice "${short(result.notice,120)}"`:''}`:`output "${short(result.output,240)}"`));
  return got;
 };
 await exec('17.16','/plan a launch week');
 await exec('17.17','/moa which headline is better');
 await exec('17.18','/bundles');
 await exec('17.19','/suggestions');
 await exec('17.20','/blueprint');
 await exec('17.21','/whoami');

 // 5. /pause: the global emergency stop.
 const catalog=await socket.must('commands.catalog',{session_id:live});
 const names=new Set((catalog.pairs??[]).map(pair=>pair[0]));
 answer('17.22','commands.catalog lists /pause',names.has('/pause')?'yes':'no');
 await exec('17.23','/pause');
 await exec('17.24','/pause off');

 // 6. /skills and /memory: the write approvals' review, on a held Skill write.
 await exec('17.25','/skills pending');
 const first=stageSkill('probe-held-skill','A Skill the probe held for approval.');
 const second=stageSkill('probe-rejected-skill','A second held Skill the probe rejects.');
 await exec('17.26','/skills pending');
 await exec('17.27',`/skills diff ${first}`);
 await exec('17.28',`/skills approve ${first}`);
 const after=await socket.must('commands.catalog',{session_id:live});
 const skills=await must('list the profile\'s Skills',manage(`/api/skills?profile=${PROFILE}`));
 const skillNames=(Array.isArray(skills)?skills:skills.skills??[]).map(skill=>skill.name);
 answer('17.29','the approved Skill afterwards',`commands.catalog lists /probe-held-skill: ${Object.hasOwn(after.skills??{},'/probe-held-skill')?'yes':'no'}; GET /api/skills lists it: ${skillNames.includes('probe-held-skill')?'yes':'no'}`);
 await exec('17.30',`/skills reject ${second}`);
 const later=await must('list the profile\'s Skills',manage(`/api/skills?profile=${PROFILE}`));
 answer('17.31','the rejected Skill afterwards',`GET /api/skills lists it: ${(Array.isArray(later)?later:later.skills??[]).some(skill=>skill.name==='probe-rejected-skill')?'yes':'no'}`);
 await exec('17.32','/skills pending');
 await exec('17.33','/memory pending');
 await exec('17.34','/skills approve nothing-held');

 // 1b. A /bg whose asking socket closed (#1757): the task runs on, and a new socket resumes the session that asked.
 // Does its end still reach the session, live when a resume comes before it ends, and in the missed events a resume asks
 // for by sequence number (section 8) when it ended while away?
 const gone=await socket.must('session.create',{profile:PROFILE});
 const goneLive=gone.session_id;
 const away=await socket.call('prompt.background',{session_id:goneLive,text:`${mark()}\nDELAY 8\nREPLY the background reply after the drop`});
 const awayTask=away.result?.task_id;
 await sleep(500);
 await socket.close();
 const back=openSocket();
 await back.ready;
 await back.must('client.capabilities',{server_requests:true});
 const resumedAway=await back.must('session.resume',{session_id:gone.stored_session_id,profile:PROFILE});
 answer('17.35','session.resume on a new socket after the asking socket closed, its task still running',`same live session id: ${resumedAway.session_id===goneLive?'yes':'no'}`);
 const arrived=await (async()=>{ const until=Date.now()+20000; for(;;){ const found=back.events.find(event=>event.type==='background.complete'&&event.session_id===resumedAway.session_id&&event.payload?.task_id===awayTask); if(found) return found; if(Date.now()>until) return null; await sleep(100); } })();
 answer('17.36','a task still running when its asking socket closed',`background.complete arrives on the resumed socket: ${arrived?'yes':'no'}`);
 answer('17.37','the background session\'s stored reply after the drop',rowsOf(await storedMessages(awayTask)));
 await back.close();

 // 1c. A task that ended while its asking socket was away: is its end played back to the resumed session?
 const slept=openSocket();
 await slept.ready;
 await slept.must('client.capabilities',{server_requests:true});
 const endedAway=await slept.must('session.create',{profile:PROFILE});
 const endedLive=endedAway.session_id;
 const endedSeen=slept.events.filter(event=>event.session_id===endedLive).reduce((most,event)=>Math.max(most,Number(event.seq)||0),0);
 const finished=await slept.call('prompt.background',{session_id:endedLive,text:`${mark()}\nDELAY 3\nREPLY the background reply while away`});
 const finishedTask=finished.result?.task_id;
 await sleep(500);
 await slept.close();
 await sleep(5000);
 const again2=openSocket();
 await again2.ready;
 await again2.must('client.capabilities',{server_requests:true});
 const resumedEnded=await again2.must('session.resume',{session_id:endedAway.stored_session_id,profile:PROFILE});
 const missedEnded=await again2.must('session.events.since',{session_id:resumedEnded.session_id,last_seen:endedSeen});
 const held=(missedEnded.events??[]).find(event=>event.type==='background.complete'&&event.payload?.task_id===finishedTask);
 answer('17.38','a task that ended while its asking socket was away, the missed events after a resume',held?`hold its background.complete; text "${short(held.payload?.text)}"`:`hold no background.complete (${[...new Set((missedEnded.events??[]).map(event=>event.type))].join(', ')||'none'})`);
 answer('17.39','the background session\'s stored reply while away',rowsOf(await storedMessages(finishedTask)));
 await again2.close();

 // 7. What a /pause typed in one Conversation holds (#5549): where its stop file is written, and whether a Turn on the
 // socket still runs while it stands, in that Agent's sessions and in another Agent's.
 const OTHER='other';
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===OTHER)) await makeProfile(OTHER);
 const pausing=openSocket();
 await pausing.ready;
 await pausing.must('client.capabilities',{server_requests:true});
 const stopFiles=()=>execFileSync('docker',['exec',engine.container,'find','/opt/data','-name','ESTOP'],{encoding:'utf8'}).trim().split('\n').filter(Boolean).sort().join(', ')||'none';
 const here=(await pausing.must('session.create',{profile:PROFILE})).session_id;
 const there=(await pausing.must('session.create',{profile:OTHER})).session_id;
 const pause=command=>pausing.must('slash.exec',{session_id:here,command},90000);
 // How a message sent now ends: refused at once, or the words of the Turn it started, or none within the wait.
 const sent=async(session,words)=>{
  const from=pausing.events.length;
  const got=await pausing.call('prompt.submit',{session_id:session,text:`${mark()}\nREPLY ${words}`});
  if(got.error) return errorOf(got);
  const until=Date.now()+20000;
  for(;;) {
   const end=pausing.events.slice(from).find(event=>event.session_id===session&&event.type==='message.complete');
   if(end) return `the Turn ends "${short(end.payload?.text)}", status ${end.payload?.status??'none'}`;
   if(Date.now()>until) return `no end in 20 s (${[...new Set(pausing.events.slice(from).filter(event=>event.session_id===session).map(event=>event.type))].join(', ')||'no event'})`;
   await sleep(100);
  }
 };
 await sent(here,'before the pause');
 await sent(there,'before the pause');
 await pause('/pause');
 answer('17.40',`the stop file after /pause in a Conversation of the profile ${PROFILE}`,stopFiles());
 answer('17.41','prompt.submit in that Conversation while it stands',await sent(here,'while paused'));
 answer('17.42','prompt.submit in a Conversation of another profile while it stands',await sent(there,'while paused'));
 await pause('/pause off');
 answer('17.43','after /pause off',`stop file ${stopFiles()}; prompt.submit in that Conversation: ${await sent(here,'after the pause')}`);
 await pausing.close();

 await socket.close();
});
