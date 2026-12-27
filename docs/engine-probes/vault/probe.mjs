// Probe of #5402, started by run.sh beside it on the pinned Engine with a Work sandbox and the plugin, as an install runs
// them. The fake model (engine-stack/fake-model.mjs) is told by each message which tools to call, so an answer below is the
// Engine's and the plugin's, never a model's choice. The person's side of a box is this probe: it answers the Engine's own
// requests on the sockets gtmworks's server holds. A verdict other than docs/engine-probes/vault.md's exits non-zero.
import {randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {engine,main,fail,must,manage,api,startRun,waitRun,sleep,docker,imageLine,filesWith} from '../engine-stack/engine.mjs';
import {provideAgent} from '../../../lib/engine/agents.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {addSignIn,changeSignIn,readSignIns,removeSignIn} from '../../../lib/engine/saved-sign-ins.mjs';

const [A,B]=['a','b'].map(letter=>`ag-${letter.repeat(32)}`);
const sandbox=process.env.SANDBOX_CONTAINER, sites=process.env.SITES_CONTAINER, model=process.env.MODEL_ADDRESS;
if(!sandbox||!sites||!model) { console.error('run this through run.sh'); process.exit(2); }
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const say=line=>console.log(line);
const check=(label,ok,why)=>{ say(`${ok?'YES':'NO '} ${label}: ${why}`); if(!ok) process.exitCode=1; };
const text=row=>typeof row.content==='string'?row.content:JSON.stringify(row.content);
const login={identifier:'owner@example.com',password:`Pw-${randomUUID()}`}, code=String(100000+Math.floor(Math.random()*899999)), second={name:'finance@example.com',password:`Second-${randomUUID()}`,next:`Next-${randomUUID()}`}, typed=[login.password,code,second.password,second.next];
const site=(host,path='/kept')=>JSON.parse(docker('exec',sites,'wget','-qO-','--header',`Host: ${host}`,`http://127.0.0.1${path}`));

// The person's answer to a request of the Engine's; undefined leaves it open.
let answer=()=>undefined;
const asked=[];
function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
   if(frame.method&&frame.id!==undefined) { asked.push({method:frame.method,params:frame.params}); const value=answer(frame); if(value!==undefined) ws.send(JSON.stringify({jsonrpc:'2.0',id:frame.id,result:{value}})); return; }
   const pending=waiting.get(frame.id); waiting.delete(frame.id); pending?.(frame);
  });
 });
 const call=(method,params={})=>new Promise(resolve=>{ waiting.set(++id,resolve); ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params})); });
 const ask=async(method,params)=>{ const got=await call(method,params); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 return {ws,events,ask,ready:ready.then(()=>ask('client.capabilities',{server_requests:true}))};
}
const messages=async(profile,session)=>(await must('read',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=oldest&limit=200`))).messages;
// The tool's own answer, out of the frame Hermes puts round what comes from outside and before the words it adds to an answer
// given twice.
const told=row=>{ const said=text(row).split('\n\n[Tool loop warning')[0].replace(/^<untrusted[\s\S]*?\n\n(?=\{)|\n<\/untrusted_tool_result>\s*$/g,''); try { return JSON.parse(said); } catch { return said; } };
async function turn(socket,profile,session,lines) {
 const ends=()=>socket.events.filter(event=>event.session_id===session.session_id&&event.type==='message.complete').length;
 const before=ends(), rows=(await messages(profile,session.stored_session_id).catch(()=>[])).length;
 await socket.ask('prompt.submit',{session_id:session.session_id,text:`${randomUUID().slice(0,8)}\n${lines.join('\n')}`});
 const until=Date.now()+240000;
 while(ends()===before) { if(Date.now()>until) fail('turn','no end'); await sleep(100); }
 return (await messages(profile,session.stored_session_id)).slice(rows).filter(row=>row.role==='tool').map(told);
}
const call=(tool,args)=>`CALL ${tool} ${JSON.stringify(args)}`;
const vault=(action,handle)=>call('browser_vault',{action,...(handle?{handle}:{})});
const terminal=command=>call('terminal',{command,timeout:40});
const go=url=>[call('terminal',{command:`chromium ${url}`,background:true}),terminal('sleep 4; echo shown')];
const screen=call('computer_use',{action:'capture',mode:'ax'}), browser=call('computer_use',{action:'capture',mode:'som',app:'chromium'});
const inEngine=script=>docker('exec','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-c',script);
const homeOf=profile=>`import os,sys; os.environ['HERMES_HOME']='/opt/data/profiles/${profile}'; sys.path.insert(0,'/opt/hermes'); `;
const page=(what,profile=A)=>terminal(`node /work/${profile}/page.mjs ${what}`);
const lease=(profile,does)=>inEngine(`${homeOf(profile)}from bots.desktop import lease; ${does}`);
const asleep=profile=>inEngine(`${homeOf(profile)}from bots.desktop import placement, sandbox_host; sandbox_host.stop(placement.terminal_environment(),'${profile}')`);

await main(async()=>{
 say(`engine ${imageLine()}`);
 for(const name of [A,B]) if((await provideAgent(connection,{name,instructions:'An Agent.'})).state!=='provided') fail('make the Agent',name);
 const socket=openSocket(); await socket.ready;
 const chat=await socket.ask('session.create',{profile:A});

 // Every command line of the Engine and of the sandbox, read again and again until the end.
 const lines=new Set(); let watching=true;
 const watchers=[engine.container,sandbox].map(async container=>{
  const child=spawn('docker',['exec','-u','0',container,'sh','-c','while :; do cat /proc/[0-9]*/cmdline /proc/[0-9]*/environ 2>/dev/null | tr "\\0" "\\n"; sleep 0.02; done']);
  child.stdout.on('data',data=>{ for(const word of typed) if(String(data).includes(word)) lines.add(container); });
  while(watching) await sleep(100);
  child.kill();
 });

 docker('exec','-u','pn',sandbox,'mkdir','-p',`/work/${A}`,`/work/${B}`);
 for(const name of [A,B]) spawnSync('docker',['exec','-i','-u','pn',sandbox,'sh','-c',`cat > /work/${name}/page.mjs`],{input:readFileSync(new URL('./page.mjs',import.meta.url))});

 say('--- 1. a saved sign-in reaches the page on the Screen');
 answer=frame=>frame.method==='vault.save_login'?JSON.stringify(login):undefined;
 let [,,,none,saved]=await turn(socket,A,chat,[screen,...go('http://shop.test/'),vault('list'),vault('save_login')]);
 say(`list with none saved: ${JSON.stringify(none)}`);
 say(`the Engine asked: ${JSON.stringify(asked)}`);
 say(`save_login answered: ${JSON.stringify(saved)}`);
 const [listed,filled,plain,encoded,tree,,after]=await turn(socket,A,chat,[vault('list'),vault('fill',saved.handle),page('read'),page('encoded'),browser,page('submit'),terminal('sleep 2')]);
 void after;
 say(`list: ${JSON.stringify(listed)}`); say(`fill answered: ${JSON.stringify(filled)}`);
 const got=site('shop.test');
 check('1-fill',saved.success&&saved.fill.success&&filled.success&&got?.email===login.identifier&&got?.password===login.password,'browser_vault fills the sign-in page in front on the Screen through the plugin\'s page backend, over the Engine\'s ssh, when it is saved and again by its handle; the site received the name and the password');

 say('--- 2. browser_vault is offered, browser_exec is not');
 const [found,ran,through]=await turn(socket,A,chat,[call('tool_search',{queries:['browser_exec','browser','run python in a browser','cdp dialog','vault sign-in']}),call('browser_exec',{code:'print(1)'}),call('tool_call',{name:'browser_exec',arguments:{code:'print(1)'}})]);
 const offered=(await (await fetch(`${model}/requests`)).json()).at(-1);
 const every=JSON.stringify(offered.tools??offered);
 say(`the search answers: ${JSON.stringify(found).slice(0,900)}`); say(`browser_exec: ${JSON.stringify(ran)}`); say(`browser_exec by tool_call: ${JSON.stringify(through)}`);
 const names=[...new Set((found.results??[]).flatMap(one=>one.matches??[]).filter(name=>name.startsWith('browser_')))];
 say(`browser tools named by the search: ${names.join(', ')}`);
 check('2-tools',names.join()==='browser_vault'&&!every.includes('browser_exec'),'the tool search and the request name browser_vault and none of Hermes\'s other browser tools, and a call of browser_exec by name runs nothing');

 say('--- 4. what an Agent can read after a fill');
 say(`the page, by the debugging port from the Agent's terminal: ${JSON.stringify(plain)}`); say(`the same, encoded: ${JSON.stringify(encoded)}`);
 say(`computer_use's names: ${JSON.stringify(tree).slice(0,1500)}`);
 const read=Buffer.from(String(JSON.stringify(encoded).match(/says ([A-Za-z0-9+/=]+)/)?.[1]??''),'base64').toString();
 check('4-tool',!JSON.stringify([saved,filled]).includes(login.password),'the tool\'s answer holds no password');
 check('4-names',!JSON.stringify(tree).includes(login.password),'the names computer_use reads hold no password');
 check('4-plain',!JSON.stringify(plain).includes(login.password),'a command that prints the filled field gets Hermes\'s mark in its place');
 check('4-encoded',read===login.password,'a command that encodes the filled field first does read it: an Agent can read a password while it is on the page');

 say('--- 5. a one-time code');
 answer=frame=>frame.method==='vault.code'?code:undefined;
 asked.length=0;
 const [entered,codeRead]=await turn(socket,A,chat,[vault('enter_code'),page('submit'),terminal('sleep 1')]);
 void codeRead;
 say(`the Engine asked: ${JSON.stringify(asked)}`); say(`enter_code answered: ${JSON.stringify(entered)}`);
 check('5-code',site('shop.test')?.otp===code,'the code the person typed reached the page');

 say('--- 6. where nothing is filled');
 asked.length=0;
 const refused=[];
 for(const url of ['http://other.test/','http://login.shop.test/']) refused.push((await turn(socket,A,chat,[...go(url),vault('fill',saved.handle)])).at(-1));
 say(`on another site: ${JSON.stringify(refused[0])}`); say(`on a subdomain: ${JSON.stringify(refused[1])}`);
 check('6-sites',refused.every(one=>one.success===false&&one.error_type==='origin_mismatch')&&site('other.test')===null&&site('login.shop.test')===null,'a sign-in is filled on neither another site nor a subdomain of its own');
 await turn(socket,A,chat,go('http://shop.test/'));
 lease(A,"lease.acquire('probe')");
 const person=await turn(socket,A,chat,[vault('fill',saved.handle),vault('save_login'),vault('enter_code')]);
 lease(A,"lease.release('probe')");
 say(`while a person has control: ${JSON.stringify(person[0])}`);
 check('6-person',person.every(one=>one.error_type==='human_has_control')&&asked.length===0,'while a person has control of the Screen nothing is filled and nothing is asked');

 say('--- 7. a person who does not give it');
 answer=frame=>frame.method==='vault.save_login'?'':undefined;
 const declined=await turn(socket,A,chat,[...go('http://other.test/'),vault('save_login'),vault('save_login'),vault('enter_code')]);
 say(`declined, then asked again in the same Turn: ${JSON.stringify(declined.slice(2))}`);
 check('7-declined',declined[2].error_type==='save_declined'&&declined[3].error_type==='asked_already'&&declined[4].error_type==='asked_already'&&asked.length===1,'an empty answer is a "Not now", and the Agent asks nobody again in that Turn');

 say('--- 3. one vault for the Company, and a Routine');
 const routine=async(name,url,...then)=>{
  const job=await must('make the Routine',manage(`/api/cron/jobs?profile=${A}`,{method:'POST',body:{name,prompt:[...go(url),...then,`REPLY ${name} done`].join('\n'),schedule:'every 12h',deliver:'local'}}));
  await must('run it',manage(`/api/cron/jobs/${job.id}/trigger?profile=${A}`,{method:'POST',body:{},timeout:120000}));
  for(let tries=0;tries<240;tries++) {
   const [run]=(await must('its runs',manage(`/api/cron/jobs/${job.id}/runs?profile=${A}&limit=1`))).runs??[];
   if(run&&(run.ended_at||run.status==='completed'||run.end_reason)) return (await messages(A,run.id??run.session_id)).filter(row=>row.role==='tool').map(told).slice(2);
   await sleep(500);
  }
  return fail('the Routine ends',name);
 };
 asked.length=0;
 const [byRoutine]=await routine('fills','http://shop.test/',vault('fill',saved.handle));
 const [missing]=await routine('misses','http://other.test/',vault('save_login'));
 say(`a Routine's fill: ${JSON.stringify(byRoutine)}`); say(`a Routine with none saved: ${JSON.stringify(missing)}`);
 check('3-routine',byRoutine.success===true&&missing.error_type==='nobody_here'&&missing.error.includes('http://other.test')&&asked.length===0,'a Routine\'s run fills a saved sign-in; one with none saved asks nobody and is told which site is missing');
 asleep(A);
 const other=await socket.ask('session.create',{profile:B});
 const seen=await turn(socket,B,other,[screen,...go('http://shop.test/'),vault('list'),vault('fill',saved.handle)]);
 say(`the other Agent's list: ${JSON.stringify(seen[3])}`); say(`its fill: ${JSON.stringify(seen[4])}`);
 say(`the folders: ${docker('exec',engine.container,'sh','-c','ls -ld /opt/data/vault /opt/data/profiles/*/vault; ls -l /opt/data/vault').replaceAll('\n',' | ')}`);
 check('3-vault',seen[4].success===true&&asked.length===0,'another Agent of the Company, in a new Conversation, fills the sign-in saved with the first, with no box');
 const reach=docker('exec','-u','pn',sandbox,'sh','-c','ls /opt/data 2>&1; find / -name "vault.json.enc" -o -name vault.key 2>/dev/null | head; true');
 say(`from the sandbox: ${reach}`);
 check('3-sandbox',!/vault/.test(reach),'the vault is on no path of the work sandbox');

 // An Agent's folder names the vault by a link: neither its export nor its end may take the Company's vault along.
 const packed=inEngine(`${homeOf(A)}import tarfile; from hermes_cli.profiles import export_profile; made=export_profile('${A}','/tmp/probe-export'); print(sorted(name for name in tarfile.open(made).getnames() if 'vault' in name)); os.remove(made)`);
 // The copy held this process still for seconds: the connection kept open meanwhile is let go before the next call.
 await sleep(1000);
 asleep(B); await must('end the other Agent',manage(`/api/profiles/${B}`,{method:'DELETE',timeout:60000}));
 const left=await turn(socket,A,chat,[vault('list')]);
 say(`vault files in the first Agent's export: ${packed.split('\n').at(-1)}; the vault once the other Agent is deleted: ${JSON.stringify(left[0].items?.length)}`);
 check('3-export',packed.split('\n').at(-1)==='[]'&&left[0].items?.length===1,'an Agent\'s export holds nothing of the vault, and deleting an Agent leaves the Company\'s vault as it was');

 say('--- 11. Settings: gtmworks\'s own calls to the vault (lib/engine/saved-sign-ins.mjs), and what an Agent then fills');
 const company={...connection,profile:'default'}; asked.length=0;
 const first=await readSignIns(company); say(`the list: ${JSON.stringify(first)}`);
 check('11-chat',first.signIns?.length===1&&first.signIns[0].id===saved.handle&&first.signIns[0].name===login.identifier&&!!first.signIns[0].savedAt,'a sign-in saved in a chat is in the list, with its site, its name and when it was saved');
 const added=await addSignIn(company,{site:'http://shop.test',name:second.name,password:second.password,label:'Finance'});
 const twice=await addSignIn(company,{site:'http://shop.test',name:second.name,password:second.password});
 const two=await readSignIns(company); const mine=two.signIns.find(one=>one.name===second.name);
 const [,...filledNew]=await turn(socket,A,chat,[screen,...go('http://shop.test/'),vault('list'),vault('fill',mine.id),page('submit'),terminal('sleep 2')]);
 say(`added: ${JSON.stringify(added)}, again: ${JSON.stringify(twice)}; the Agent's list: ${JSON.stringify(filledNew[2])}; its fill: ${JSON.stringify(filledNew[3])}`);
 check('11-add',added.state==='added'&&twice.state==='same'&&mine.label==='Finance'&&filledNew[2].items.length===2&&filledNew[3].success&&site('shop.test')?.password===second.password&&asked.length===0,'one added in Settings is filled by an Agent with no box, and the same site and name is not added twice');
 const changed=await changeSignIn(company,{id:mine.id,revision:mine.revision,password:second.next});
 const passed=await changeSignIn(company,{id:mine.id,revision:mine.revision,password:'late'});
 const now=(await readSignIns(company)).signIns.find(one=>one.id===mine.id);
 const filledNext=await turn(socket,A,chat,[...go('http://shop.test/'),vault('fill',mine.id),page('submit'),terminal('sleep 2')]);
 say(`changed: ${JSON.stringify(changed)}, over the one read before: ${JSON.stringify(passed)}; now: ${JSON.stringify(now)}`);
 check('11-change',changed.state==='changed'&&passed.state==='changedSince'&&now.name===second.name&&now.label==='Finance'&&filledNext[2].success&&site('shop.test')?.password===second.next,'the next fill has the new password, what was not given stays, and a change over one that passed is refused');
 const gone=await removeSignIn(company,{id:mine.id}); const goneTwice=await removeSignIn(company,{id:mine.id});
 const without=await turn(socket,A,chat,[vault('list'),vault('fill',mine.id)]);
 say(`removed: ${JSON.stringify(gone)}, again: ${JSON.stringify(goneTwice)}; the Agent's list: ${JSON.stringify(without[0])}; its fill: ${JSON.stringify(without[1])}`);
 check('11-remove',gone.state==='removed'&&goneTwice.state==='gone'&&without[0].items.length===1&&without[1].error_type==='unknown_handle','once removed, an Agent neither lists nor fills it, and the other of the same site stays');
 const key=docker('exec',engine.container,'sh','-c','ls -A /opt/data/vault').split('\n').find(name=>/key/.test(name)); const sum=()=>docker('exec',engine.container,'sha256sum','/opt/data/vault/vault.json.enc');
 const before=sum(); docker('exec','-u','10000',engine.container,'mv',`/opt/data/vault/${key}`,'/opt/data/probe-key');
 const locked=await readSignIns(company); const onto=await addSignIn(company,{site:'http://other.test',name:'x',password:'x'});
 docker('exec','-u','10000',engine.container,'sh','-c',`rm -f /opt/data/vault/${key}; mv /opt/data/probe-key /opt/data/vault/${key}`);
 const back=await readSignIns(company);
 say(`without its key (${key}): ${JSON.stringify(locked)}, an add: ${JSON.stringify(onto)}; with it again: ${back.signIns?.length}`);
 check('11-unopened',locked.state==='unopened'&&onto.state==='unopened'&&sum()===before&&back.signIns?.length===1,'a vault whose key is gone says it cannot be opened, is not started over, and opens as it was once the key is back');
 say('--- 8. where what was typed is kept');
 watching=false; await Promise.all(watchers);
 const found8=filesWith(typed);
 say(`files of the Engine that hold the password or the code: ${JSON.stringify(found8)}`);
 const inLogs=[engine.container,sandbox].filter(container=>{ const log=spawnSync('docker',['logs',container],{encoding:'utf8',maxBuffer:1e8}); return typed.some(word=>(log.stdout+log.stderr).includes(word)); });
 const inSandbox=docker('exec','-u','0',sandbox,'sh','-c',`grep -rlaF ${typed.map(word=>`-e ${word}`).join(' ')} /work /home/pn /tmp 2>/dev/null | head; true`);
 say(`containers whose log holds one: ${JSON.stringify(inLogs)}; files of the sandbox: ${JSON.stringify(inSandbox)}; command lines: ${JSON.stringify([...lines])}`);
 check('8-kept',found8.length===0&&!inLogs.length&&!inSandbox&&!lines.size,'neither is in a file, a log or a database of the Engine, in a file of the sandbox, or on a command line of either');
 let held=0; for(const word of typed) held+=(await (await fetch(`${model}/requests?contains=${encodeURIComponent(word)}`)).json()).count;
 check('8-model',held===0,'the model was sent neither');
 // The Screen's browser is a process of the Conversation that opened it and ends with it: closed here, not while chats.mjs uses it.
 await socket.ask('session.close',{session_id:chat.session_id}); socket.ws.close();
});
