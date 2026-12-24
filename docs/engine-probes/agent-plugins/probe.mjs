// The probe of #4564 (run.sh beside it, docs/engine-probes/agent-plugins.md): plugins of Hermes's own catalogue, offered in
// gtmworks's two kinds of chat, installed, switched and removed by gtmworks's own driver (lib/engine/agent-plugins.mjs), with
// Turns of other Agents and of the same Agent running. The plugins are the ones fixtures.sh made. It exits non-zero when an
// answer is not as recorded.
import {createHmac,randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,startRun,waitRun,readRun,sleep,docker} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {installAgentPlugin,readAgentPlugins,removeAgentPlugin,switchAgentPlugin} from '../../../lib/engine/agent-plugins.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';

const MAIN=`co-${'1'.repeat(32)}`, OTHER=`ag-${'2'.repeat(32)}`;
const KEY=`probe-secret-${randomUUID()}`;
const conn=(profile=MAIN)=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
// The parts to ask, all of them unless PROBE_ONLY names some.
const only=(process.env.PROBE_ONLY??'').split(',').filter(Boolean); const asks=part=>!only.length||only.includes(part);
let bad=0;
const answer=(id,got,want,detail='')=>{
 const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++;
 console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}${detail?` | ${detail}`:''}`);
};
const until=async(what,find,seconds=60)=>{ for(let i=0;i<seconds*5;i+=1) { const got=await find(); if(got) return got; await sleep(200); } return fail(what,'nothing in time'); };
const inside=(...command)=>docker('exec',engine.container,...command);
// The two processes that run Turns, and the plugin hosts beside them.
const processes=()=>{ const rows=inside('ps','-eo','pid,rss,args').split('\n');
 const find=words=>rows.filter(row=>row.includes(words)&&row.includes('python')).map(row=>row.trim().split(/\s+/).slice(0,2).map(Number));
 return {gateway:find('gateway run')[0]?.[0],management:find('dashboard --host')[0]?.[0],hosts:find('plugin_host_child')}; };
async function open(path,search,shape) {
 const ws=engineSocket(conn(),{path,search}); const wait=new Map(), events=[]; let id=0;
 await new Promise((ready,broke)=>{ ws.addEventListener('error',()=>broke(new Error('the socket did not open')));
  ws.addEventListener('message',message=>{ const frame=JSON.parse(message.data); if(frame.method==='event') { events.push(frame.params); if(['gateway.ready','watch.attached'].includes(frame.params?.type)) ready(undefined); } else wait.get(frame.id)?.(frame); }); });
 return {events,call:(method,params)=>new Promise(told=>{ const at=++id; wait.set(at,told); ws.send(JSON.stringify({...shape,id:at,method,params})); }),close:()=>ws.close()};
}
const tool=(name,args={})=>`CALL tool_call ${JSON.stringify({name,arguments:args})}`;
const offer=name=>tool('gtmworks_offer_plugin',{name});
const cards=events=>events.filter(event=>event.type==='connection.request');
const ends=events=>events.filter(event=>event.type==='message.complete').length;
const stored=async(session,profile=MAIN)=>(await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=latest&limit=60`,{key:engine.key}))).messages;
const told=async(session,profile)=>{ const rows=await stored(session,profile); return rows.slice(rows.findLastIndex(row=>row.role==='user')+1).filter(row=>row.role==='tool').map(row=>{ try { return JSON.parse(row.content); } catch { return row.content; } }); };
const stamped=(one,name)=>JSON.stringify(one).includes(`\\"stamp\\": \\"${name}\\"`)||one?.stamp===name||JSON.stringify(one).includes(`"stamp":"${name}"`);
const commitOf=name=>inside('sh','-c',`git -C /opt/probe/src/${name} rev-parse HEAD 2>/dev/null || echo ${'0'.repeat(40)}`);
const refusal=async(act,name,more)=>{ const got=await manage(`/api/plugins/gtmworks/agent-plugins?profile=${MAIN}`,{method:'POST',key:engine.key,timeout:60000,body:{act,name,...more}}); return got.status===409?got.json.detail.why:`${got.status}`; };
const listed=async()=>(await readAgentPlugins(conn())).plugins.map(({name,on,why})=>[name,on,!!why]);

await main(async()=>{
 console.log(`engine ${engine.image}`);
 for(const name of [MAIN,OTHER]) { const made=await provideProfile(conn('default'),{name,soul:'',config:profileConfig(name)}); if(made.state!=='configured') fail(`make ${name}`,made.state); }
 const wire=await open('/api/ws',{token:engine.key},{jsonrpc:'2.0'}); await wire.call('client.capabilities',{server_requests:true});
 const session=(await wire.call('session.create',{profile:MAIN,idempotency_key:`gtmworks:${randomUUID()}`})).result;
 const bot=await openBotChat(conn(),{name:'Probe'});
 const watch=await open('/api/plugins/gtmworks/team-chat-watch',{token:engine.key,profile:MAIN},{});
 const places={
  'private Conversation':{session:session.stored_session_id,events:wire.events,send:text=>wire.call('prompt.submit',{session_id:session.session_id,text}),close:op=>wire.call('connection.respond',{owner:{type:'session',session_id:session.session_id},op_id:op,result:{settled_by:'continue'}})},
  'Team chat':{session:bot.session,events:watch.events,send:text=>sendBotChat(conn(),{session:bot.session,input:text,idempotencyKey:randomUUID()}),close:op=>watch.call('connection',{op_id:op})},
 };
 const turnIn=async(place,...lines)=>{ const from=place.events.length; await place.send([...lines,'REPLY all done'].join('\n')); await until('the turn ends',()=>ends(place.events.slice(from)),90); return {said:await told(place.session),cards:cards(place.events.slice(from)).length}; };
 const start=processes(), chat=places['Team chat'];
 // A plugin the parts lean on, installed here when the part that installs it in a chat was not asked.
 const needsInstalled=async name=>{ if((await listed()).some(one=>one[0]===name&&one[1])) return; const made=await installAgentPlugin(conn(),{name,commit:commitOf(name),keys:name==='probe-stamp'?{PROBE_STAMP_KEY:KEY}:{}}); if(made.state!=='on') fail(`install ${name}`,JSON.stringify(made)); };
 answer('P1 gtmworks\'s own plugin, named by no list',(await turnIn(places['private Conversation'],tool('gtmworks_offer_plugin',{query:'stamps papers'}))).said[0]?.plugins?.map(one=>one.name),['probe-later','probe-stamp']);

 // Turns at work while plugins come and go: another Agent's, and one of the same Agent. Each asks gtmworks's own tools, a
 // second apart, and says at its end what each call answered.
 // Each call is its own: since v1.1.0 the Engine refuses the sixth try of one that failed five times with the same arguments.
 const busy=async(profile,seconds)=>{ const id=`busy-${randomUUID().slice(0,8)}`; const run=await startRun(profile,['DELAY 1',...Array.from({length:seconds},(_,at)=>tool('gtmworks_offer_skill',{note:String(at)})),'REPLY worked on'].join('\n'),{session_id:id}); return {profile,id,run:run.run_id}; };
 const worked=async one=>{ const ended=await waitRun(one.profile,one.run,{timeout:180000}); const said=await told(one.id,one.profile); return {status:ended.status,calls:said.length,answered:said.filter(each=>/Give `query` to search/.test(JSON.stringify(each))).length}; };

 if(asks('chats')) {
 for(const [at,[name,place]] of Object.entries(places).entries()) {
  console.log(`--- ${name}`);
  const plugin=['probe-stamp','probe-later'][at], its=['probe_stamp','probe_later'][at];
  const beside=[await busy(OTHER,12),await busy(MAIN,12)];
  let from=place.events.length; const now=()=>place.events.slice(from);
  await place.send([offer(plugin),tool(its),'REPLY all done'].join('\n'));
  const card=await until('a card',()=>cards(now())[0]); const row=card.payload.targets[0];
  answer('P2 the box',{kind:row.kind,name:row.name,display:row.display,description:row.description,maintainer:row.maintainer,tier:row.tier,tools:row.tools,scan:row.scan,keys:row.keys},
   {kind:'plugin',name:plugin,display:at?'Probe Later':'Probe Stamp',description:at?'Stamps papers later.':'Stamps papers.',maintainer:'probe-keeper',tier:'community',tools:[its],scan:{status:'passed',summary:''},keys:at?[]:[{name:'PROBE_STAMP_KEY',says:'',url:'',set:false}]});
  answer('P2 nothing is installed before the press',(await listed()).some(one=>one[0]===plugin),false);
  const pressed=Date.now(); const made=await installAgentPlugin(conn(),{name:plugin,commit:row.sha,keys:at?{}:{PROBE_STAMP_KEY:KEY}});
  const took=Date.now()-pressed;
  answer('P3 the press',made,{state:'on'},`${took} ms`);
  await until('the turn ends',()=>ends(now()),90);
  const [box,used]=await told(place.session);
  answer('P3 the same turn uses its tool',{settled:box?.settled_by,state:box?.targets?.[0]?.state,used:stamped(used,plugin),key:at?null:/\\?"key\\?": ?true/.test(JSON.stringify(used))},{settled:'all_resolved',state:'connected',used:true,key:at?null:true},JSON.stringify(used).slice(0,160));
  answer('P4 the Turns beside it',await Promise.all(beside.map(worked)),[{status:'completed',calls:12,answered:12},{status:'completed',calls:12,answered:12}],'another Agent\'s, and the same Agent\'s');
 }
 const other=await turnIn(places['private Conversation'],tool('probe_later'));
 answer('P3 the other kind of chat, open before the install, has it too',stamped(other.said[0],'probe-later'),true);
 const kept=inside('sh','-c',`grep -rlF ${KEY} /opt/data 2>/dev/null | grep -v '/\\.env$' || true`);
 answer('P5 the key, in no file but the Agent\'s own .env',kept,'');
 answer('P5 the key, in nothing the model was sent',(await (await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${KEY}`)).json()).count,0);
 answer('P5 the key, in no log',docker('logs',engine.container).includes(KEY),false);
 }

 if(asks('breaks')) {
 console.log('--- plugins that break'); await needsInstalled('probe-stamp'); await needsInstalled('probe-later');
 for(const [plugin,why] of [['probe-raise','no such part'],['probe-crash','Its process stopped.'],['probe-hang','It never finished starting.']]) {
  const beside=[await busy(OTHER,plugin==='probe-hang'?20:8),await busy(MAIN,plugin==='probe-hang'?20:8)];
  const from=chat.events.length; await chat.send(`${offer(plugin)}\nREPLY all done`);
  const card=await until('a card',()=>cards(chat.events.slice(from))[0]);
  const pressed=Date.now(); const made=await installAgentPlugin(conn(),{name:plugin,commit:card.payload.targets[0].sha}); const took=Date.now()-pressed;
  await until('the turn ends',()=>ends(chat.events.slice(from)),90); const row=(await told(chat.session))[0]?.targets?.[0];
  answer(`P6 ${plugin}`,{state:made.state,why:made.why,card:[row?.state,row?.hint],listed:(await listed()).find(one=>one[0]===plugin)},{state:'off',why,card:['failed','broken'],listed:[plugin,false,false]},`${took} ms`);
  answer(`P6 beside ${plugin}`,(await Promise.all(beside.map(worked))).map(one=>[one.status,one.calls===one.answered]),[['completed',true],['completed',true]]);
 }
 const after=processes();
 answer('P6 the Engine\'s two processes',{gateway:after.gateway===start.gateway,management:after.management===start.management},{gateway:true,management:true},`plugin hosts now: ${after.hosts.map(([pid,rss])=>`${pid} (${Math.round(rss/1024)} MB)`).join(', ')}`);
 const still=await turnIn(chat,tool('probe_stamp'),tool('probe_stamp',{die:true}));
 answer('P7 a tool that ends the plugins\' process',{before:stamped(still.said[0],'probe-stamp'),then:/exited|stopped|closed/.test(JSON.stringify(still.said[1]))},{before:true,then:true},JSON.stringify(still.said[1]).slice(0,200));
 await sleep(2500);
 const again=await turnIn(chat,tool('probe_stamp'),tool('probe_later'));
 answer('P7 and the next turn',[stamped(again.said[0],'probe-stamp'),stamped(again.said[1],'probe-later'),processes().gateway===start.gateway],[true,true,true]);
 }

 if(asks('switch')) {
 console.log('--- the switch and Remove'); await needsInstalled('probe-later'); await needsInstalled('probe-stamp');
 answer('P8 off',await switchAgentPlugin(conn(),{name:'probe-later',on:false}),{state:'off'});
 for(const [name,place] of Object.entries(places)) answer(`P8 its tool, in the open ${name}`,stamped((await turnIn(place,tool('probe_later'))).said[0],'probe-later'),false);
 answer('P8 on',await switchAgentPlugin(conn(),{name:'probe-later',on:true}),{state:'on'});
 for(const [name,place] of Object.entries(places)) answer(`P8 its tool again, in the open ${name}`,stamped((await turnIn(place,tool('probe_later'))).said[0],'probe-later'),true);
 answer('P8 removed',await removeAgentPlugin(conn(),{name:'probe-later'}),{state:'removed'});
 answer('P8 what is left of it',[(await listed()).some(one=>one[0]==='probe-later'),inside('sh','-c',`ls -d /opt/data/profiles/${MAIN}/plugins/probe-later 2>/dev/null || true`),stamped((await turnIn(chat,tool('probe_later'))).said[0],'probe-later')],[false,'',false]);
 const env=()=>inside('sh','-c',`grep -c '^PROBE_STAMP_KEY=' /opt/data/profiles/${MAIN}/.env || true`);
 const kept=env(); await removeAgentPlugin(conn(),{name:'probe-stamp'}); answer('P8 the key typed for one, before and after its removal',[kept,env()],['1','0']);
 answer('P8 another Agent never had one',(await readAgentPlugins(conn(OTHER))).plugins,[]);
 }

 if(asks('trial')) {
 console.log('--- a key for a process that is up, and a press that stopped half way'); await removeAgentPlugin(conn(),{name:'probe-stamp'}); await needsInstalled('probe-other');
 const up=processes().hosts.map(([pid])=>pid);
 answer('P17 a plugin with a key, installed beside one that runs',await installAgentPlugin(conn(),{name:'probe-stamp',commit:commitOf('probe-stamp'),keys:{PROBE_STAMP_KEY:KEY}}),{state:'on'},`plugin hosts ${up.join(', ')}, then ${processes().hosts.map(([pid])=>pid).join(', ')}`);
 for(const [name,place] of Object.entries(places)) { const got=await turnIn(place,tool('probe_stamp'),tool('probe_other')); answer(`P17 both, in the open ${name}`,{key:/\\?"key\\?": ?true/.test(JSON.stringify(got.said[0])),beside:stamped(got.said[1],'probe-other')},{key:true,beside:true}); }
 // The press alone, with nobody to prove it after: what gtmworks's server leaves when it stops there.
 await must('install one and say no more',manage(`/api/plugins/gtmworks/agent-plugins?profile=${MAIN}`,{method:'POST',key:engine.key,timeout:60000,body:{act:'install',name:'probe-care',sha:commitOf('probe-care'),keys:{}}}));
 for(const act of ['settle','standing']) await fetch(`${engine.run}/gtmworks/agent-plugins`,{method:'POST',headers:{authorization:`Bearer ${engine.key}`,'Content-Type':'application/json'},body:JSON.stringify({profile:MAIN,act})});
 const care=async()=>{ const one=(await readAgentPlugins(conn())).plugins.find(each=>each.name==='probe-care'); return [one?.on,one?.trying]; };
 answer('P18 installed and never proved',{listed:await care(),runs:stamped((await turnIn(chat,tool('probe_care'))).said[0],'probe-care')},{listed:[true,true],runs:true});
 docker('exec','-u','hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',`import sqlite3,time; db=sqlite3.connect('/opt/data/profiles/${MAIN}/plugin-data/gtmworks/data.db'); db.execute('UPDATE plugin_trials SET until=?',(time.time()+2,)); db.commit()`);
 await care(); await sleep(6000);
 answer('P18 once its time is over',{listed:await care(),runs:stamped((await turnIn(chat,tool('probe_care'))).said[0],'probe-care'),beside:stamped((await turnIn(chat,tool('probe_stamp'))).said[0],'probe-stamp')},{listed:[false,false],runs:false,beside:true});
 for(const name of ['probe-care','probe-other']) await removeAgentPlugin(conn(),{name});
 }

 if(asks('never')) {
 console.log('--- those that are not offered'); const were=(await listed()).map(one=>one[0]);
 const never={'probe-buyer':'pays','probe-screen':'desktop','probe-pane':'desktop','probe-chatty':'platform','probe-elsewhere':'terminal','nowhere':'unknown','probe-taker':'incompatible','probe-memory':'incompatible'};
 for(const [plugin,why] of Object.entries(never)) {
  const asked=await turnIn(chat,offer(plugin));
  answer(`P9 ${plugin}`,{cards:asked.cards,offered:asked.said[0]?.success,install:await refusal('install',plugin,{sha:commitOf(plugin),keys:{}})},{cards:0,offered:false,install:why},asked.said[0]?.error);
 }
 const danger=await turnIn(chat,offer('probe-danger'));
 answer('P9 one the scan calls dangerous',{cards:danger.cards,state:danger.said[0]?.targets?.[0]?.state,hint:danger.said[0]?.targets?.[0]?.hint,install:(await installAgentPlugin(conn(),{name:'probe-danger',commit:commitOf('probe-danger')})).why},{cards:0,state:'failed',hint:'blocked',install:'dangerous'});
 answer('P9 another commit than the box showed',(await installAgentPlugin(conn(),{name:'probe-care',commit:'0'.repeat(40)})).why,'moved');
 answer('P9 a key it does not declare',(await installAgentPlugin(conn(),{name:'probe-care',commit:commitOf('probe-care'),keys:{OPENAI_API_KEY:'x'}})).why,'keys');
 answer('P9 none of them is there',(await listed()).map(one=>one[0]),were);
 const from=chat.events.length; await chat.send(`${offer('probe-care')}\nREPLY all done`);
 const care=await until('a card',()=>cards(chat.events.slice(from))[0]);
 answer('P10 what the check found',care.payload.targets[0].scan,{status:'warnings',summary:'README.md:1: curl piped to shell (download-and-execute)'});
 await chat.close(care.payload.op_id); await until('the turn ends',()=>ends(chat.events.slice(from)),60);
 const twice=await turnIn(chat,offer('probe-care'));
 answer('P10 "Not now", then offered again',{cards:twice.cards,said:/passed over/.test(JSON.stringify(twice.said))},{cards:0,said:true});
 }

 if(asks('kinds')) {
 console.log('--- other kinds of plugin'); await needsInstalled('probe-stamp');
 answer('P11 a portable package',await installAgentPlugin(conn(),{name:'probe-server',commit:commitOf('probe-server')}),{state:'on'});
 for(const [name,place] of Object.entries(places)) { const got=await turnIn(place,'CALL tool_search {"queries":["press stamp"]}','CALL skill_view {"name":"probe-server:probe-how"}'); const found=JSON.stringify(got.said[0]).match(/mcp__\w*press\b/)?.[0];
  answer(`P11 its server's tool and its Skill, in the open ${name}`,{tool:found?/PRESSED/.test(JSON.stringify((await turnIn(place,tool(found))).said)):'not found',skill:/THE STEPS OF probe-how/.test(JSON.stringify(got.said[1]))},{tool:true,skill:true},found); }
 answer('P11 one whose server does not answer',await installAgentPlugin(conn(),{name:'probe-shut',commit:commitOf('probe-shut')}),{state:'off',why:'Connection closed'});
 answer('P11 one that adds nothing',await installAgentPlugin(conn(),{name:'probe-empty',commit:commitOf('probe-empty')}),{state:'off',why:'It adds nothing here.'});
 // A Python package is resolved with everything the Engine runs on, which needs a route out: here it is refused, and what a
 // route gives is in the record (section 3).
 const needs=await installAgentPlugin(conn(),{name:'probe-needs',commit:commitOf('probe-needs')});
 answer('P12 one that names a Python package, with no route out',{state:needs.state,why:needs.why,left:(await listed()).some(one=>one[0]==='probe-needs'),beside:stamped((await turnIn(chat,tool('probe_stamp'))).said[0],'probe-stamp')},{state:'kept',why:'failed',left:false,beside:true},needs.said);
 }

 if(asks('outside')) {
 console.log('--- work an outside system\'s event started'); await needsInstalled('probe-stamp');
 const hook=`${MAIN}-probe`; const {secret}=await must('make a webhook',manage(`/api/webhooks?profile=${MAIN}`,{method:'POST',body:{name:hook,description:'probe',events:[],prompt:'{words}',deliver:'log'}}));
 await must('put it on the listener',manage(`/api/plugins/gtmworks/webhooks?profile=${MAIN}`,{method:'POST'}));
 const body=JSON.stringify({words:`CALL probe_stamp {}\n${tool('probe_stamp')}\nREPLY all done`}), at=String(Math.floor(Date.now()/1000));
 const sent=await fetch(`http://${new URL(engine.run).hostname}:8644/p/${MAIN}/webhooks/${hook}`,{method:'POST',body,headers:{'Content-Type':'application/json','X-Webhook-Timestamp':at,'X-Request-ID':randomUUID(),'X-Webhook-Signature-V2':createHmac('sha256',secret).update(`${at}.${body}`).digest('hex')}});
 if(!sent.ok) fail('send the event',`${sent.status} ${await sent.text()}`);
 const run=await until('its Run ends',async()=>{ const rows=(await must('sessions',manage(`/api/sessions?profile=${MAIN}&limit=50`))).sessions; const one=rows.find(each=>each.source==='webhook'); return one&&(await stored(one.id)).findLast(each=>each.role==='assistant'&&/all done/.test(each.content??''))?one:null; },60);
 const outside=await told(run.id); answer('P13 a plugin\'s tool there',outside.some(one=>stamped(one,'probe-stamp')),false,JSON.stringify(outside).slice(0,300));
 }

 if(asks('restart')) {
 console.log('--- the Engine started again, as its update does'); await needsInstalled('probe-stamp'); const were=await listed();
 answer('P14 one more, then broken by the update',await installAgentPlugin(conn(),{name:'probe-other',commit:commitOf('probe-other')}),{state:'on'});
 inside('sh','-c',`echo 'requires_hermes: ">=99.0.0"' >> /opt/data/profiles/${MAIN}/plugins/probe-other/plugin.yaml`);
 docker('restart',engine.container);
 await until('the Engine is back',async()=>{ try { return (await fetch(`${engine.manage}/api/status`,{headers:{authorization:`Bearer ${engine.key}`}})).ok&&(await fetch(`${engine.run}/health`)).ok; } catch { return false; } },120);
 const back=(await readAgentPlugins(conn())).plugins;
 answer('P14 what the Agent has after it',back.map(({name,on,why})=>[name,on,!!why]),[...were,['probe-other',true,true]].sort((a,b)=>a[0]<b[0]?-1:1),back.find(one=>one.name==='probe-other')?.why);
 const last=`probe-${randomUUID().slice(0,8)}`; await waitRun(MAIN,(await startRun(MAIN,`${tool('probe_stamp')}\n${tool('probe_other')}\nREPLY all done`,{session_id:last})).run_id);
 answer('P14 a Run after it',(await told(last)).map((one,at)=>stamped(one,['probe-stamp','probe-other'][at])),[true,false]);
 // The Engine's own update switches off what no longer fits it, and keeps why (pm/plugin_eviction.py). The image's start runs
 // it when the release under the volume changed; here it is asked for by hand, for a plugin whose manifest is too new.
 inside('sh','-c',`sed -i '1i manifest_version: 99' /opt/data/profiles/${MAIN}/plugins/probe-stamp/plugin.yaml`);
 docker('exec','-u','hermes','-e','HERMES_HOME=/opt/data','-w','/opt/hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',"import sys; sys.path.insert(0,'/opt/hermes'); import hermes_bootstrap, pm.client; pm.client.sync_venv(explicit=True, evict_incompatible_plugins=True)");
 const evicted=(await readAgentPlugins(conn())).plugins.find(one=>one.name==='probe-stamp');
 answer('P15 one the Engine\'s own update switched off',{on:evicted?.on,why:evicted?.why},{on:false,why:'requires manifest_version 99, but this installer only supports up to 2.'});
 }

 if(asks('catalogue')) {
 // The rule for what is not offered, over the catalogue this Engine shipped (without the lines fixtures.sh added).
 const said=JSON.parse(docker('exec','-u','hermes','-e','HERMES_HOME=/opt/data','-w','/opt/hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',`
import sys, json, importlib.util, collections; sys.path.insert(0,'/opt/hermes'); import hermes_bootstrap
spec=importlib.util.spec_from_file_location('ap','/opt/hermes/plugins/gtmworks/agent_plugins.py'); ap=importlib.util.module_from_spec(spec); spec.loader.exec_module(ap)
from hermes_cli.plugin_catalog import load_catalog
rows={one.name: ap.kept_out(one) or 'offered' for one in load_catalog() if not one.name.startswith('probe-')}
print(json.dumps([dict(collections.Counter(rows.values())), rows]))`).split('\n').at(-1));
 answer('P16 the shipped catalogue',said[0],{offered:2457,pays:149,platform:120,desktop:579,terminal:27});
 // The plugins Hermes puts in every home by itself since v1 (hermes_cli/default_plugins.py), which scripts/engine-managed.yml refuses.
 answer('P17 Hermes\'s own additions to a profile',docker('exec','-u','hermes','-w','/opt/hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',"import hermes_bootstrap, pathlib; from hermes_cli import default_plugins as d; print(*sorted({d.fetch_policy(one) for one in [pathlib.Path('/opt/data'), *pathlib.Path('/opt/data/profiles').iterdir()]}))").trim().split('\n').at(-1),'denied');
 const some={terminal:['bubblewrap','cloudflare-sandbox','coder','cua-spaces','singularity','smolmachines','upstash-box'],pays:['agentpurse','agentwalletapi','laso-finance','metamask-wallet','pay','pay-cli','priors','hermes-mpp','switch402','make-parts-now','letsfg','courier-by-autolane'],
  offered:['hermes-seo','financial-datasets','openalex','meshy','markifact','kubernetes','lineage','bento','fish-audio','undo-effects','mcp-serve']};
 for(const [why,names] of Object.entries(some)) answer(`P16 ${why}`,names.filter(name=>said[1][name]!==why),[]);
 }
 wire.close(); watch.close();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
