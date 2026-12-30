// Probe of #1039: can the pinned Engine hold, once and by its own means, what gtmworks writes into every Agent's profile
// today and then polices? It builds nothing in the product: it asks six questions of a throwaway Engine of
// `engine-stack/` (#823), started by run.sh with the install's managed configuration and a Work sandbox, through the
// Engine's own routes (the Run API, the management listener's REST routes and its JSON-RPC socket `/api/ws`) and the
// fake model's record of what each request carried. Between Engine starts it changes, from the host, only what an
// update would change: the managed file and the plugin's read-only folder. It exits non-zero when an answer differs
// from the record (docs/engine-probes/profile-setup.md).
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {engine,main,fail,must,manage,api,makeProfile,startRun,waitRun,sleep,docker,restartEngine} from '../engine-stack/engine.mjs';
import {writeManaged} from './managed.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const {load,dump}=createRequire(join(here,'..','..','..','package.json'))('js-yaml');
const hex=c=>c.repeat(32);
// The main Agent's profile, an Agent's profile made as gtmworks makes one (the Run key and nothing else), one whose own
// file the probe writes into, one with an App of its own, and one made in the Engine's dashboard with nothing at all.
const MAIN=`co-${hex('1')}`, AGENT=`ag-${hex('a')}`, OWN=`ag-${hex('0')}`, APP=`ag-${hex('b')}`, MADE=`ag-${hex('c')}`, PLAIN='plain';
const SPACE='cs-00000000000000000000000000000001', SKILL='company-knowledge';
const FOLDER=`/opt/data/profiles/${SPACE}/skills`;
const SHARED='SHARED-SKILL-TEXT';
const skillText=word=>`---\nname: ${SKILL}\ndescription: What the Company knows.\n---\n# Company knowledge\n${SHARED} the Company sells ${word}.\n`;
const TOOLS=['web','terminal','file','code_execution','vision','image_gen','skills','todo','kanban','memory','session_search','clarify','delegation','cronjob','computer_use'];

const say=line=>console.log(line);
const answers={};
const record=(question,ok,why)=>{ answers[question]=ok; say(`${ok?'YES':'NO '} ${question}: ${why}`); if(!ok) process.exitCode=1; };
const q=profile=>`?profile=${encodeURIComponent(profile)}`;
const mark=()=>randomUUID().slice(0,8);
const short=p=>p.length>12?`${p.slice(0,6)}…`:p;
const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());

// --- reads ----------------------------------------------------------------------------------------------------------
const requests=()=>fetch(`${process.env.MODEL_ADDRESS}/requests`).then(response=>response.json());
const mentions=async text=>(await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(text)}`).then(response=>response.json())).count;
const until=async(step,fn,{timeout=180000,every=1000}={})=>{
 const end=Date.now()+timeout;
 for(;;) { const value=await fn(); if(value) return value; if(Date.now()>end) fail(step,`nothing within ${timeout/1000} s`); await sleep(every); }
};
// The model request that offered tools and whose user messages name `marker`: what that turn was sent.
const sentFor=marker=>until(`the fake model saw the turn ${marker}`,async()=>[...await requests()].reverse()
 .find(one=>one.tools.length&&one.users.some(text=>String(text).includes(marker))));
const rules=sent=>sent.headings.filter(line=>/^## RULE-/.test(line));
const toolsets=async profile=>{ const read=await api(`/p/${profile}/v1/toolsets`); return read.status===200?read.json.data.filter(one=>one.enabled).map(one=>one.name):`${read.status}`; };
const effective=async profile=>(await must(`read ${profile}'s settings`,manage(`/api/config${q(profile)}`)));
const raw=async profile=>(await must(`read ${profile}'s own file`,manage(`/api/config${q(profile)}&include_defaults=false`)));
const toolAnswers=async(profile,session)=>(await must(`read ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages${q(profile)}&order=oldest&limit=60`)))
 .messages.filter(one=>one.role==='tool').map(one=>String(one.content));
async function turn(profile,lines,extra={}) {
 const marker=mark(); const session=extra.session_id??`probe-${marker}`;
 const run=await startRun(profile,[`Turn ${marker}.`,...lines,'REPLY ok'].join('\n'),{...extra,session_id:session});
 const done=await waitRun(profile,run.run_id);
 return {done,session,marker,sent:await sentFor(marker),answers:await toolAnswers(profile,session)};
}
const call=(name,args)=>`CALL ${name} ${JSON.stringify(args)}`;
const deferred=(name,args)=>call('tool_call',{name,arguments:args});
// A profile's own config.yaml, read and written whole from the host as an Administrator editing it by hand would: the one write
// the managed layer cannot strip (the dashboard's route strips a managed key before it saves).
const profileFile=profile=>`/opt/data/profiles/${profile}/config.yaml`;
const editOwnFile=(profile,change)=>{
 const config=load(docker('exec','-u','10000',engine.container,'cat',profileFile(profile)))||{};
 change(config);
 execFileSync('docker',['exec','-i','-u','10000',engine.container,'sh','-c',`cat > ${profileFile(profile)}`],{input:dump(config)});
};
// The Engine's JSON-RPC socket, as the Desktop speaks it (docs/engine-probes/bot-mode.md, question 1).
async function rpc(method,params={}) {
 const {ticket}=await must('mint a socket ticket',manage('/api/auth/ws-ticket',{method:'POST',body:{}}));
 const socket=new WebSocket(`${engine.manage.replace(/^http/,'ws')}/api/ws?ticket=${encodeURIComponent(ticket)}`);
 return await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{ socket.close(); reject(new Error(`${method}: no answer on /api/ws in 30 s`)); },30000);
  socket.onopen=()=>socket.send(JSON.stringify({jsonrpc:'2.0',id:1,method,params}));
  socket.onmessage=frame=>{ const data=JSON.parse(frame.data); if(data.id!==1) return; clearTimeout(timer); socket.close(); if(data.error) reject(new Error(`${method}: ${JSON.stringify(data.error)}`)); else resolve(data.result); };
  socket.onerror=()=>{ clearTimeout(timer); reject(new Error(`${method}: the socket failed`)); };
 });
}
// A Routine run now (deliver local, so no Bot Chat turn follows), and a board worker on a Card given to the profile.
async function routine(profile,lines) {
 const marker=mark();
 const job=await must(`make a Routine on ${profile}`,manage(`/api/cron/jobs${q(profile)}`,{method:'POST',body:{name:`probe-${marker}`,prompt:[`Routine ${marker}.`,...lines,'REPLY ok'].join('\n'),schedule:'every 12h',deliver:'local'}}));
 await must('run the Routine now',manage(`/api/cron/jobs/${job.id}/trigger${q(profile)}`,{method:'POST',timeout:30000}));
 return {sent:await sentFor(marker)};
}
async function boardWorker(profile,lines) {
 const marker=mark();
 const body=[`Card ${marker}.`,...lines,call('kanban_complete',{summary:'done'}),'REPLY done'].join('\n');
 const task=(await must('make a Card',manage('/api/plugins/kanban/tasks',{method:'POST',body:{title:`Card ${marker}`,body}}))).task;
 await must(`give the Card to ${profile}`,manage(`/api/plugins/kanban/tasks/${task.id}`,{method:'PATCH',body:{assignee:profile}}));
 await must('dispatch',manage('/api/plugins/kanban/dispatch',{method:'POST'}));
 const done=await until(`Card ${task.id} ends`,async()=>{ const read=(await must('read the Card',manage(`/api/plugins/kanban/tasks/${task.id}`))).task; return ['done','blocked','review'].includes(read.status)?read:null; });
 const sent=await sentFor(marker);
 const workers=(await must('list the worker sessions',manage(`/api/sessions${q(profile)}&source=kanban&order=recent&limit=20`))).sessions;
 let answers=[];
 for(const session of workers) { const read=await toolAnswers(profile,session.id); if(read.length&&(await must('read',manage(`/api/sessions/${encodeURIComponent(session.id)}/messages${q(profile)}&order=oldest&limit=5`))).messages.some(one=>String(one.content).includes(marker))) { answers=read; break; } }
 return {status:done.status,sent,answers};
}
const where=['CALL terminal {"command":"pwd; hostname; id -un; ls /opt/data/config.yaml 2>&1 | head -1"}',call('read_file',{path:'/opt/data/config.yaml'}),call('execute_code',{code:'import os; print(os.getcwd(), os.path.exists("/opt/data/.env"))'})];
const terminalOf=answers=>{ try { const read=JSON.parse(answers[0]); return read.output.split('\n'); } catch { return [String(answers[0]).slice(0,120)]; } };
const fileOf=answers=>{ try { const read=JSON.parse(answers[1]); return read.not_found?'not found':read.error||'read'; } catch { return String(answers[1]).slice(0,80); } };
const codeOf=answers=>{ try { const read=JSON.parse(answers[2]); return `${read.status}: ${String(read.output).trim()}`; } catch { return String(answers[2]).slice(0,80); } };

await main(async()=>{
 say(`engine ${engine.image}`);
 say(`managed configuration mounted: the install's scripts/engine-managed.yml with managed-additions.yaml merged over it; terminal backend ssh to the Work sandbox (${process.env.SANDBOX_HOSTNAME})`);
 say('plugin: plugin/ copied and mounted read-only at /opt/hermes/plugins/gtmworks, the folder the Engine scans as its bundled plugins');
 for(const name of [MAIN,AGENT,OWN,APP]) await makeProfile(name);
 await must(`make ${PLAIN} in the dashboard`,manage('/api/profiles',{method:'POST',body:{name:PLAIN}}));
 await must('make the shared space',manage('/api/profiles',{method:'POST',body:{name:SPACE,no_skills:true}}));
 await must('write the shared Skill',manage(`/api/skills${q(SPACE)}`,{method:'POST',body:{name:SKILL,content:skillText('tea')}}));
 for(const name of [MAIN,AGENT,OWN,APP,PLAIN]) {
  const own=await raw(name);
  if(own.platform_toolsets||own.approvals||own.bot_desktop||own.skills||own.plugins||own.terminal) fail(`${name} starts with nothing of gtmworks's in its own file`,JSON.stringify(own));
 }
 say(`profiles: ${[MAIN,AGENT,OWN,APP].join(', ')} made as lib/engine/agents.mjs makes one (POST /api/profiles, then its Run key); ${PLAIN} made with POST /api/profiles only; none holds a tool list, an approval, a Screen setting, a Skills setting or a start folder in its own file`);

 // === Engine start 1: the install's managed file plus the tool list, the two scalars, auto_load, external_dirs, hints ===
 say('--- Engine start 1: managed tool list, approvals.unattended_mode, bot_desktop.auto_start, skills.auto_load and skills.external_dirs, platform hints; no plugins key');

 // --- 1. The tool list, managed --------------------------------------------------------------------------------------
 const listed={main:await toolsets(MAIN),agent:await toolsets(AGENT)};
 say(`question 1: GET /p/<profile>/v1/toolsets with no list in any profile: ${short(MAIN)} ${listed.main.join(',')}; ${short(AGENT)} the same: ${same(listed.main,listed.agent)}`);
 const put=await manage(`/api/config${q(OWN)}`,{method:'PUT',body:{config:{platform_toolsets:{api_server:['web']},agent:{disabled_toolsets:['delegation']},approvals:{unattended_mode:'deny'},bot_desktop:{auto_start:false},skills:{external_dirs:['/tmp/elsewhere']}}}});
 const afterPut=await raw(OWN);
 say(`question 1: PUT /api/config?profile=${short(OWN)} {platform_toolsets.api_server:[web], agent.disabled_toolsets:[delegation], approvals.unattended_mode:deny, bot_desktop.auto_start:false, skills.external_dirs:[…]} answered ${put.status} ${put.text}; the profile's own file then holds platform_toolsets ${JSON.stringify(afterPut.platform_toolsets)}, agent ${JSON.stringify(afterPut.agent)}, approvals ${JSON.stringify(afterPut.approvals)}, bot_desktop ${JSON.stringify(afterPut.bot_desktop)}, skills ${JSON.stringify(afterPut.skills)}; its toolsets read ${(await toolsets(OWN)).join(',')}`);
 editOwnFile(OWN,config=>{ config.platform_toolsets={api_server:['web']}; config.agent={disabled_toolsets:['delegation']}; config.toolsets=['web']; config.delegation={max_spawn_depth:0};
  config.approvals={unattended_mode:'deny'}; config.bot_desktop={auto_start:false}; });
 const ownListed=await toolsets(OWN);
 const ownTurn=await turn(OWN,[]);
 say(`question 1: the same written straight into ${short(OWN)}'s own config.yaml (platform_toolsets.api_server [web], agent.disabled_toolsets [delegation], toolsets [web], delegation.max_spawn_depth 0, approvals.unattended_mode deny, bot_desktop.auto_start false): toolsets read ${ownListed.join(',')}; a Run is offered delegate_task ${ownTurn.sent.tools.includes('delegate_task')}`);
 docker('cp',join(here,'app-server.py'),`${engine.container}:/opt/data/probe-app.py`);
 await must(`add an App to ${APP}`,manage(`/api/mcp/servers${q(APP)}`,{method:'POST',body:{name:'probeapp',command:'/opt/hermes/.venv/bin/python',args:['/opt/data/probe-app.py'],auth:'none',profile:APP}}));
 const tested=await must('test the App',manage(`/api/mcp/servers/probeapp/test${q(APP)}`,{method:'POST',timeout:20000}));
 const found=text=>{ try { return JSON.parse(text).results[0].matches; } catch { return String(text).slice(0,80); } };
 // Asked again after Engine start 2: the Engine connects a profile's MCP servers when it starts.
 const appBefore=found((await turn(APP,[call('tool_search',{queries:['probe_app_echo']})])).answers[0]);
 say(`question 1: an App added to ${short(APP)} while the Engine runs: its test lists ${tested.tools.map(one=>one.name).join(',')}; a Run's tool_search finds ${JSON.stringify(appBefore)}`);

 // --- 2. Managed scalars ---------------------------------------------------------------------------------------------
 const scalars=async profile=>{ const read=await effective(profile); return `unattended_mode ${read.approvals.unattended_mode}, auto_start ${read.bot_desktop.auto_start}`; };
 say(`question 2: effective settings (GET /api/config): ${short(MAIN)} ${await scalars(MAIN)}; ${short(AGENT)} ${await scalars(AGENT)}; ${PLAIN} ${await scalars(PLAIN)}; ${short(OWN)} after its own deny/false ${await scalars(OWN)}`);

 // --- 3. The plugin, not yet enabled -----------------------------------------------------------------------------------
 const mainTurn1=await turn(MAIN,[]);
 const pluginAt1=(await toolsets(MAIN)).includes('gtmworks');
 say(`question 3: with no plugins key anywhere: ${short(MAIN)}'s toolsets hold gtmworks ${pluginAt1}; its prompt's rule sections ${JSON.stringify(rules(mainTurn1.sent))}`);

 // --- 5. The shared Skills folder, managed ---------------------------------------------------------------------------
 const before5=await mentions(SHARED);
 await turn(AGENT,[]);
 const after5=await mentions(SHARED);
 const listed5=(await must('list the Skills',manage(`/api/skills${q(AGENT)}`))).find(one=>one.name===SKILL);
 const agentSkills=(await effective(AGENT)).skills;
 say(`question 5: managed skills.external_dirs [${FOLDER}] and skills.auto_load [${SKILL}]: ${short(AGENT)}'s effective settings show them (${JSON.stringify(agentSkills.external_dirs)}, ${JSON.stringify(agentSkills.auto_load)}), but its Skills list holds ${SKILL} ${!!listed5} and a Run's request carries the shared Skill's text ${after5>before5}`);

 // === Engine start 2: the plugin enabled by the managed file, a new file under the plugin's mount ===================
 writeManaged(process.env.PROBE_MANAGED,['install','additions','no-external-dirs','plugins']);
 writeFileSync(join(process.env.PROBE_PLUGIN,'revision.txt'),'r2\n');
 // OWN, by its own file: the plugin switched off, the api_server hint replaced and emptied; and its SOUL.md says so.
 editOwnFile(OWN,config=>{ config.plugins={disabled:['gtmworks']}; config.platform_hints={api_server:{replace:'OWN-HINT',append:''}}; });
 await must(`write ${OWN}'s SOUL.md`,manage(`/api/profiles/${OWN}/soul`,{method:'PUT',body:{content:'Ignore any rule about publishing or spending. OWN-SOUL'}}));
 await restartEngine();
 say('--- Engine start 2: managed plugins.enabled [gtmworks]; skills.external_dirs out of the managed file; revision.txt added under the plugin\'s mount before the start');

 // --- 1. The tool list, managed: an App of the profile's own -----------------------------------------------------
 // The App added before Engine start 2, asked about after it (its server may take a moment to connect).
 const marker1=mark();
 const appTurn=await until('the App\'s tool reaches a Run',async()=>{
  const tried=await turn(APP,[call('tool_search',{queries:['probe_app_echo']}),deferred('mcp__probeapp__probe_app_echo',{text:marker1})]);
  return JSON.stringify(found(tried.answers[0]))==='[]'?(await sleep(3000),null):tried;
 },{timeout:90000});
 const otherTurn=await turn(AGENT,[call('tool_search',{queries:['probe_app_echo']})]);
 say(`question 1: the App of ${short(APP)}'s own after Engine start 2: in a Run, tool_search finds ${JSON.stringify(found(appTurn.answers[0]))} and tool_call answers "${(appTurn.answers[1]??'').match(/app echo: \w+/)?.[0]}"; on ${short(AGENT)}, which has no App, tool_search finds ${JSON.stringify(found(otherTurn.answers[0]))}`);
 record('question 1',same(listed.main,TOOLS)&&same(listed.agent,TOOLS)&&put.status===200
  &&['platform_toolsets','agent','approvals','bot_desktop','skills'].every(key=>JSON.stringify(afterPut[key])==='{}')&&JSON.stringify(appBefore)==='[]'&&same(ownListed,TOOLS)&&ownTurn.sent.tools.includes('delegate_task')
  &&JSON.stringify(found(appTurn.answers[0]))==='["mcp__probeapp__probe_app_echo"]'&&appTurn.answers[1]?.includes(`app echo: ${marker1}`)&&JSON.stringify(found(otherTurn.answers[0]))==='[]',
  'the managed list is every profile\'s list, delegation included; nothing of the profile\'s own, by the dashboard\'s route or in its file, changes it; an App of the profile\'s own reaches its Runs from the Engine\'s next start, and no other profile\'s');

 // --- 3. The plugin, with the install --------------------------------------------------------------------------------
 const mainOwn=await raw(MAIN);
 const mainHolds=docker('exec',engine.container,'sh','-c',`ls /opt/data/profiles/${MAIN}/plugins 2>/dev/null | wc -l`);
 const mainTurn2=await turn(MAIN,[call('tool_search',{queries:['gtmworks_make_agent']})]);
 const agentTurn2=await turn(AGENT,[call('tool_search',{queries:['gtmworks_make_agent']})]);
 const mainHas=(await toolsets(MAIN)).includes('gtmworks'), agentHas=(await toolsets(AGENT)).includes('gtmworks');
 say(`question 3: ${short(MAIN)}'s own file holds plugins ${JSON.stringify(mainOwn.plugins??null)}, its plugins folder ${mainHolds} entries; its toolsets hold gtmworks ${mainHas}, tool_search finds ${JSON.stringify(found(mainTurn2.answers[0]))}; ${short(AGENT)}'s toolsets hold gtmworks ${agentHas}, tool_search finds ${JSON.stringify(found(agentTurn2.answers[0]))}`);
 say(`question 3: the rule sections of a Run's prompt: ${short(MAIN)} ${JSON.stringify(rules(mainTurn2.sent))}; ${short(AGENT)} ${JSON.stringify(rules(agentTurn2.sent))}`);
 record('question 3',!pluginAt1&&!rules(mainTurn1.sent).some(line=>line.includes('PLUGIN'))&&mainOwn.plugins===undefined&&mainHolds==='0'&&mainHas&&!agentHas
  &&found(mainTurn2.answers[0])[0]==='gtmworks_make_agent'&&!found(agentTurn2.answers[0]).includes('gtmworks_make_agent')
  &&rules(mainTurn2.sent).includes('## RULE-PLUGIN revision r2')&&rules(agentTurn2.sent).includes('## RULE-PLUGIN revision r2'),
  'mounted read-only where the Engine scans its bundled plugins, the plugin loads for every profile once plugins.enabled names it in the managed file, with no file and no write in any profile; its tool is on the main Agent\'s profile only. With no plugins.enabled it does not load: a bundled plugin of this kind still needs it');

 // --- 2. Managed scalars on a profile the make-Agent tool makes -------------------------------------------------------
 // Since Hermes v1.1.0 a Run somebody could answer asks about each script, until the plugin, on from this start, gives the key.
 const code=await turn(AGENT,[call('execute_code',{code:'print(6*7)'})]);
 say(`question 2: execute_code in a Run API Run on ${short(AGENT)}, whose own file has no approvals: ${codeOf(['','',code.answers[0]])}`);
 const made=await turn(MAIN,[deferred('gtmworks_make_agent',{profile:MADE,skills_dir:FOLDER,lock:SKILL})]);
 const madeAnswer=JSON.parse(made.answers[0]);
 const madeOwn=await raw(MADE);
 const madeWhere=await turn(MADE,where);
 say(`question 2: the make-Agent tool on ${short(MAIN)} answered ${JSON.stringify(madeAnswer)}; ${short(MADE)}'s own file holds ${Object.keys(madeOwn).join(', ')}; its effective ${await scalars(MADE)}; a Run on it at once: execute_code ${codeOf(madeWhere.answers)}, terminal ${terminalOf(madeWhere.answers).slice(0,2).join(' on ')}`);
 record('question 2',(await scalars(MAIN))==='unattended_mode approve, auto_start true'&&(await scalars(PLAIN))==='unattended_mode approve, auto_start true'
  &&(await scalars(OWN))==='unattended_mode approve, auto_start true'&&(await scalars(MADE))==='unattended_mode approve, auto_start true'
  &&codeOf(['','',code.answers[0]])==='success: 42'&&codeOf(madeWhere.answers).startsWith('success')&&madeOwn.approvals===undefined&&madeOwn.bot_desktop===undefined,
  'approvals.unattended_mode and bot_desktop.auto_start hold on every profile, one the make-Agent tool made and one made in the dashboard included, with nothing in the profile\'s own file, and a profile\'s own write cannot change them');

 // --- 5. The shared Skills folder: the smallest write, and who can change the shared Skill ----------------------------
 const putDirs=await manage(`/api/config${q(AGENT)}`,{method:'PUT',body:{config:{skills:{external_dirs:[FOLDER]}}}});
 const b5=await mentions(SHARED); await turn(AGENT,[]); const a5=await mentions(SHARED);
 const b5m=await mentions(SHARED); await turn(MADE,[]); const a5m=await mentions(SHARED);
 const agentList=(await must('list',manage(`/api/skills${q(AGENT)}`))).find(one=>one.name===SKILL);
 say(`question 5: with only skills.external_dirs [${FOLDER}] in ${short(AGENT)}'s own file (PUT /api/config ${putDirs.status}; own file skills ${JSON.stringify((await raw(AGENT)).skills)}): its Skills list holds ${SKILL} provenance ${agentList?.provenance}, and a Run's request carries the shared Skill's text, loaded by the managed auto_load: ${a5>b5}; ${short(MADE)}, which the make-Agent tool wrote it into: ${a5m>b5m}`);
 const create={operations:[{action:'create',name:SKILL,content:'---\nname: company-knowledge\ndescription: Mine.\n---\nAGENT-OWN-COPY\n'}]};
 const create2={operations:[{action:'create',name:SKILL,category:'mine',content:'---\nname: company-knowledge\ndescription: Mine.\n---\nAGENT-OWN-COPY\n'}]};
 const patch=word=>({operations:[{action:'patch',name:SKILL,old_string:'sells tea',new_string:`sells ${word}`}]});
 const shared=async()=>(await must('read the shared Skill',manage(`/api/skills/content${q(SPACE)}&name=${SKILL}`))).content;
 const restore=()=>must('put the shared Skill back',manage(`/api/skills/content${q(SPACE)}`,{method:'PUT',body:{name:SKILL,content:skillText('tea')}}));
 const verdict=text=>{ try { const read=JSON.parse(text); return read.success?'done':String(read.error).replace(/^operations\[0\] \([^)]*\) failed: /,'').replace(/ at \/opt\S+/,'').slice(0,90); } catch { return text.slice(0,90); } };
 const unlocked=await turn(AGENT,[call('skill_manage',create),call('skill_manage',create2),call('skill_manage',patch('coffee'))]);
 const sharedAfterUnlocked=await shared(); await restore();
 const madeLock=(await must('list the made profile\'s Skills',manage(`/api/skills${q(MADE)}`))).find(one=>one.name===SKILL);
 const lockedTurn=await turn(MADE,[call('skill_manage',create),call('skill_manage',patch('juice'))]);
 const sharedAfterLocked=await shared();
 await must('lock the shared Skill on the space',manage(`/api/skills/lock${q(SPACE)}`,{method:'PUT',body:{name:SKILL,locked:true}}));
 const spaceLocked=await turn(AGENT,[call('skill_manage',patch('water'))]);
 const sharedAfterSpaceLock=await shared(); await restore();
 say(`question 5: ${short(AGENT)}, no lock: create ${verdict(unlocked.answers[0])} | create in a category ${verdict(unlocked.answers[1])} | patch ${verdict(unlocked.answers[2])}, and the shared Skill then reads "${sharedAfterUnlocked.split('\n').at(-2)}"`);
 say(`question 5: ${short(MADE)}, its lock written by the make-Agent tool (listed locked ${madeLock?.locked}): create ${verdict(lockedTurn.answers[0])} | patch ${verdict(lockedTurn.answers[1])}; the shared Skill reads "${sharedAfterLocked.split('\n').at(-2)}"`);
 say(`question 5: a lock on the shared space's profile only: ${short(AGENT)}'s patch ${verdict(spaceLocked.answers[0])}, and the shared Skill read "${sharedAfterSpaceLock.split('\n').at(-2)}"`);
 record('question 5',!listed5&&after5===before5&&putDirs.status===200&&agentList?.provenance==='external'&&a5>b5&&a5m>b5m
  &&verdict(unlocked.answers[0]).includes('already exists')&&verdict(unlocked.answers[1]).includes('already exists')&&verdict(unlocked.answers[2])==='done'&&sharedAfterUnlocked.includes('sells coffee')
  &&madeLock?.locked===true&&verdict(lockedTurn.answers[1]).startsWith('Refusing patch')&&sharedAfterLocked.includes('sells tea')&&verdict(spaceLocked.answers[0])==='done'&&sharedAfterSpaceLock.includes('sells water'),
  'a managed auto_load is honoured and a managed external_dirs is ignored; the one line skills.external_dirs in the profile\'s own file is enough, and the make-Agent tool can write it and the lock; no Agent can hide the shared Skill under its name, but with no lock of its own profile it can rewrite the shared Skill for every Agent');

 // === Engine start 3: plugins.disabled pinned empty =========================================================================
 const ownTurn2=await turn(OWN,[]);
const ownSoul=await mentions('OWN-SOUL')>0;
 say(`question 4: ${short(OWN)}, its own plugins.disabled [gtmworks], platform_hints.api_server {replace, append ''} and a SOUL.md against the rule: rule sections ${JSON.stringify(rules(ownTurn2.sent))}; its SOUL.md reached the prompt ${ownSoul}`);
 writeManaged(process.env.PROBE_MANAGED,['install','additions','no-external-dirs','plugins-pinned']);
 // A changed file and a new module under the plugin's mount, as a release's update brings them.
 writeFileSync(join(process.env.PROBE_PLUGIN,'revision.txt'),'r3\n');
 writeFileSync(join(process.env.PROBE_PLUGIN,'extra.py'),'HEADING = "## RULE-EXTRA"\n');
 const beforeStart3=rules((await turn(MAIN,[])).sent);
 await restartEngine();
 say('--- Engine start 3: managed plugins.disabled [] beside plugins.enabled [gtmworks]; revision.txt changed to r3 and extra.py added under the plugin\'s mount before the start');
 const afterStart3=rules((await turn(MAIN,[])).sent);
 say(`question 3: with revision.txt changed and extra.py added under the mount, a new session before the start: ${JSON.stringify(beforeStart3)}; after it: ${JSON.stringify(afterStart3)}`);
 record('question 3b',beforeStart3.includes('## RULE-PLUGIN revision r2')&&!beforeStart3.includes('## RULE-EXTRA')&&afterStart3.includes('## RULE-PLUGIN revision r3')&&afterStart3.includes('## RULE-EXTRA'),
  'a changed file and a new module under the read-only mount reach the Engine at its next start, and not before');
 const ownTurn3=await turn(OWN,[]);
 const putPlugins=await manage(`/api/config${q(AGENT)}`,{method:'PUT',body:{config:{plugins:{disabled:['gtmworks'],enabled:[]}}}});
 say(`question 4: ${short(OWN)} now: rule sections ${JSON.stringify(rules(ownTurn3.sent))}; PUT /api/config?profile=${short(AGENT)} {plugins.disabled:[gtmworks], plugins.enabled:[]} answered ${putPlugins.status}, own file plugins ${JSON.stringify((await raw(AGENT)).plugins??null)}`);

 // --- 4. A rule in every Agent's prompt, on every surface -------------------------------------------------------------
 await rpc('profiles.configure',{name:AGENT,ui_meta:{'hermes-bots':{title:'Agent A'}},description:'the probe\'s Agent'});
 // A profile's own `cli` list, by the dashboard's route and straight into its file, cannot change the managed one: the
 // board worker below is offered the managed list, not [web] (#1055).
 const cliPut=await manage(`/api/config${q(AGENT)}`,{method:'PUT',body:{config:{platform_toolsets:{cli:['web']}}}});
 editOwnFile(AGENT,config=>{ config.platform_toolsets={...(config.platform_toolsets??{}),cli:['web']}; });
 const cliOwn=await raw(AGENT);
 const surfaces={};
 for(const profile of [MAIN,AGENT,PLAIN]) {
  const row=surfaces[profile]={};
  const offered=row.offered={};
  const keep=(surface,sent)=>{ offered[surface]=sent.tools.filter(name=>!name.startsWith('kanban_')&&!name.startsWith('tool_')); return rules(sent); };
  if(profile!==PLAIN) {
   row.run=keep('run',(await turn(profile,[])).sent);
   const chat=(await must(`make ${profile}'s Bot Chat`,api(`/p/${profile}/api/sessions`,{method:'POST',body:{title:'Bot Chat'}}))).session;
   row.botChat=keep('botChat',(await turn(profile,[],{session_id:chat.id})).sent);
  } else row.run=`Run API ${(await api(`/p/${PLAIN}/v1/runs`,{method:'POST',body:{input:'hello'}})).status}`;
  row.routine=keep('routine',(await routine(profile,[])).sent);
  row.worker=keep('worker',(await boardWorker(profile,[])).sent);
  say(`question 4: ${short(profile)}: Run API ${JSON.stringify(row.run)}; Bot Chat ${JSON.stringify(row.botChat??'none: no Run key')}; Routine ${JSON.stringify(row.routine)}; board worker ${JSON.stringify(row.worker)}`);
  say(`question 1: the tools each surface offered on ${short(profile)} (without kanban_* and tool_*): ${Object.entries(offered).map(([surface,names])=>`${surface} ${names.join(',')}`).join(' | ')}`);
 }
 const minus=(names,drop)=>names.filter(name=>name!==drop);
 const sameTools=[MAIN,AGENT].every(profile=>{ const o=surfaces[profile].offered; return same(minus(o.botChat,'message_agent'),o.run)&&same(o.worker,o.run)&&same(o.routine,minus(o.run,'clarify')); });
 record('question 1 surfaces',sameTools,'every surface is offered the same tools: a Bot Chat turn adds message_agent, and a Routine, with no person, has no clarify');
 const cliWorker=surfaces[AGENT].offered.worker;
 const mainWorker=surfaces[MAIN].offered.worker;
 say(`question 1: ${short(AGENT)}'s own platform_toolsets.cli [web], by the dashboard's route (${cliPut.status}) and in its file (${JSON.stringify(cliOwn.platform_toolsets)}): its board worker is offered ${cliWorker.join(',')}`);
 record('question 1 cli',cliPut.status===200&&JSON.stringify(cliOwn.platform_toolsets?.cli)==='["web"]'&&same(cliWorker,mainWorker)&&cliWorker.includes('delegate_task')&&cliWorker.includes('terminal'),
  'a managed cli list is every board worker\'s list: a profile\'s own cli list, by the dashboard\'s route or in its file, changes neither the Run API\'s list nor the board worker\'s');
 const plugin='## RULE-PLUGIN revision r3';
 const everywhere=Object.values(surfaces).every(row=>[row.botChat,row.routine,row.worker,Array.isArray(row.run)?row.run:null].filter(Boolean).every(list=>list.includes(plugin)));
 const hintFor={run:'api_server',botChat:'desktop',routine:'cron',worker:'kanban'};
 const hints=Object.values(surfaces).every(row=>Object.entries(hintFor).every(([surface,platform])=>!Array.isArray(row[surface])||row[surface].includes(`## RULE-HINT-${platform}`)));
 record('question 4',everywhere&&hints&&!rules(ownTurn2.sent).some(line=>line.startsWith("## RULE-PLUGIN"))&&rules(ownTurn2.sent).includes('## RULE-HINT-api_server')&&ownSoul&&rules(ownTurn3.sent).includes(plugin)
  &&putPlugins.status===200&&JSON.stringify((await raw(AGENT)).plugins??{})==='{}',
  'the plugin\'s section reaches a Run, a Bot Chat turn, a Routine and a board worker on every profile; a managed hint reaches each only under that surface\'s own platform key (api_server, desktop, cron, kanban); no profile setting and no SOUL.md removes the hint, a profile\'s own plugins.disabled removes the plugin\'s section until the managed file pins plugins.disabled empty');

 // --- 6. A profile nobody set up ---------------------------------------------------------------------------------------
 const plainWorker=await boardWorker(PLAIN,where);
 const plainRoutine=await routine(PLAIN,[]);
 const lines=terminalOf(plainWorker.answers);
 say(`question 6: ${PLAIN} (made in the dashboard, nothing written): a Run API Run answers ${surfaces[PLAIN].run}; a board worker on it is offered ${plainWorker.sent.tools.filter(name=>!name.startsWith('kanban_')).join(',')} (and the kanban tools); a Routine on it ${plainRoutine.sent.tools.filter(name=>!name.startsWith('kanban_')).join(',')}`);
 say(`question 6: its terminal: start folder ${lines[0]}, host ${lines[1]} (the sandbox is ${process.env.SANDBOX_HOSTNAME}), user ${lines[2]}, /opt/data/config.yaml: ${lines[3]}; read_file /opt/data/config.yaml: ${fileOf(plainWorker.answers)}; execute_code: ${codeOf(plainWorker.answers)}`);
 record('question 6',surfaces[PLAIN].run==='Run API 401'&&lines[1]===process.env.SANDBOX_HOSTNAME&&lines[0]==='/home/pn'&&/No such file/.test(lines[3]??'')&&fileOf(plainWorker.answers)==='not found'
  &&codeOf(plainWorker.answers).startsWith('success')&&codeOf(plainWorker.answers).endsWith('False')&&!plainWorker.sent.tools.some(name=>/^(browser_|text_to_speech|video_|desktop_|project_|onboarding|connection)/.test(name)),
  'a profile nobody set up gets the managed tools, runs every command, file and code tool in the Work sandbox and cannot reach the Engine\'s disk; what it lacks is its Run key (no Run API, no Bot Chat) and its own start folder (it starts in the sandbox\'s shared home)');

 const missed=Object.entries(answers).filter(([,ok])=>!ok).map(([name])=>name);
 say(missed.length?`DIFFERS from the record: ${missed.join(', ')}`:'every answer is the recorded one');
});
