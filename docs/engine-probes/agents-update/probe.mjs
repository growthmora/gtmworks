// Probe of #4492: what the pinned Engine tells of its work, and how it lets nothing new begin before one Company's Agents
// are updated, on a throwaway Engine with the fake model. The hold and its end are the installer's own (scripts/install.sh,
// agents_hold_code and agents_let_go). Run it through run.sh beside it. One line per answer, with no ids and no times, so
// two runs print the same lines.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {api,docker,engine,main,fail,makeProfile,manage,must,runs,sleep,startRun,waitRun} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='ag-00000000000000000000000000004492', q=`profile=${PROFILE}`;
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);
const until=async(what,seconds,test)=>{ const end=Date.now()+seconds*1000; for(;;) { const got=await test(); if(got) return got; if(Date.now()>end) fail(what,`nothing within ${seconds} s`); await sleep(300); } };
const python=code=>docker('exec','-u','hermes','-w','/opt/hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',code);
const work=()=>JSON.parse(python(`
import json
from pathlib import Path
from gateway.control_socket import query_gateway_control
got = query_gateway_control(Path('/opt/data'), 'active-work', timeout=8) or {}
print(json.dumps({'active': got.get('active_agents'), 'kinds': sorted(unit['kind'] for unit in got.get('active_work', []))}))
`));
const gateway=()=>{ const got=work(); return `active_agents ${got.active}, kinds ${got.kinds.join(', ')||'none'}`; };
const management=async()=>{ const got=await must('the idle proof',manage('/api/health/idle')); return `idle ${got.idle}${got.reason?`, reason ${got.reason}`:''}`; };
const both=async()=>`the gateway's active-work ${gateway()}; the management listener's idle proof ${await management()}`;

const installer=readFileSync('scripts/install.sh','utf8');
const cut=(from,to)=>{ const at=installer.indexOf(from); if(at<0) throw new Error(`scripts/install.sh has no ${from}`); return installer.slice(at+from.length,installer.indexOf(to,at+from.length)); };
const mark=cut('\nagents_hold_mark="','"\n'), code=cut("\nagents_hold_code='","\n'\n");
const hold=(seconds=0)=>execFileSync('docker',['exec','-i','-u','hermes',engine.container,'/opt/hermes/.venv/bin/python','-',String(seconds),mark],{input:code,encoding:'utf8'}).trim();
const letGo=()=>execFileSync('sh',['-ec',`agents_hold_mark="${mark}"; node_image=node:22.14.0-alpine3.21; engine_folder() { :; }; engine_line() { echo ${process.env.ENGINE_VOLUME}; }\nagents_let_go() {${cut('\nagents_let_go() {','\n}\n')}\n}\nagents_let_go first`]);
const asked=async text=>(await (await fetch(`${process.env.MODEL_ADDRESS}/requests`)).json()).filter(one=>one.tools?.length&&one.users.at(-1)?.includes(text)).length;

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={})=>new Promise(resolve=>{ const at=++id; waiting.set(at,resolve); ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params})); });
 return {ws,events,call,ready:ready.then(()=>call('client.capabilities',{server_requests:true}))};
}
const came=(socket,type,text)=>until(`${type} with ${text}`,90,()=>socket.events.some(event=>event.type===type&&event.payload?.text?.includes(text)));

await main(async()=>{
 console.log(`Engine ${engine.image}`);
 await makeProfile(PROFILE);
 const socket=openSocket(); await socket.ready;
 answer('1.1','with nothing running',await both());

 const session=(await socket.call('session.create',{profile:PROFILE})).result.session_id;
 await socket.call('prompt.submit',{session_id:session,text:'hold\nDELAY 9\nREPLY first whole reply'});
 await until('the model has it',30,()=>asked('first whole reply'));
 answer('1.2','with a private Conversation\'s Turn running',await both());
 answer('1.3','a hold asked for meanwhile answers',hold());
 await came(socket,'message.complete','first whole reply');
 answer('1.4','and that Turn','ends with its whole reply');
 letGo(); await sleep(2500);
 await socket.call('prompt.background',{session_id:session,text:'beside\nDELAY 6\nREPLY done beside'});
 await until('the model has it',30,()=>asked('done beside'));
 answer('1.5','with a /bg task running',await both());
 await came(socket,'background.complete','done beside');
 const long=await startRun(PROFILE,'a Run\nDELAY 9\nREPLY whole Run');
 await until('the model has it',30,()=>asked('whole Run'));
 answer('1.6','with a Run going',await both());
 answer('1.7','a hold that waits for running work answers',hold(30));
 answer('1.8','and that Run ended',(await waitRun(PROFILE,long.run_id)).output);

 const sent=await socket.call('prompt.submit',{session_id:session,text:'MARK-prompt\nREPLY no'});
 answer('2.1','under the hold, a message on the Conversation\'s socket is answered',sent.error?`error ${sent.error.code} ${sent.error.message}`:`status ${sent.result?.status}`);
 const run=await api(runs(PROFILE),{method:'POST',body:{input:'MARK-run\nREPLY no'}});
 answer('2.2','under the hold, a new Run is answered',`${run.status} ${run.json?.error?.code??run.json?.status??''}`);
 const job=(name,schedule)=>must(`make ${name}`,manage(`/api/cron/jobs?${q}`,{method:'POST',body:{name,prompt:`MARK-${name}\nREPLY ok`,schedule,deliver:'local'}}));
 const soon=new Date(Date.now()+20000);
 await job('hourly',`${(soon.getUTCMinutes()+(soon.getUTCSeconds()?1:0))%60} * * * *`); await job('once',soon.toISOString());
 await must('make a Card',manage('/api/plugins/kanban/tasks',{method:'POST',body:{title:'MARK-card',body:'MARK-card\nREPLY ok',assignee:PROFILE}}));
 await sleep(95000);
 answer('2.3','a Routine, a one-time Routine and a Card that came due under the hold began',`${await asked('MARK-hourly')}, ${await asked('MARK-once')}, ${await asked('MARK-card')}`);

 socket.ws.close();
 docker('restart',engine.container);
 await until('the Engine answers again',180,async()=>(await api('/health').catch(()=>null))?.status===200&&(await manage('/api/profiles').catch(()=>null))?.status===200);
 answer('3.1','the next process of the Engine',python(`
from agent import estop
from gateway.drain_control import drain_requested
print(f'still holds its emergency stop: {estop.is_engaged()}; its drain: {drain_requested()}')`));
 letGo();
 await until('the Routines and the Card begin',150,async()=>await asked('MARK-hourly')&&await asked('MARK-once')&&await asked('MARK-card'));
 await sleep(65000);
 answer('3.2','once let go, the Routine and the one-time Routine ran',`${await asked('MARK-hourly')}, ${await asked('MARK-once')}`);
 answer('3.3','a new Run is taken again',(await startRun(PROFILE,'MARK-after\nREPLY ok')).run_id?'yes':'no');
});
process.exit(0);
