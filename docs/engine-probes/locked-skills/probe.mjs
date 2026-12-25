// Probe of #1155: does a second locked shared Skill of the Company (the business-lines Skill of spec #1050) reach every
// Agent, new and existing, with nothing that checks profiles again (ADR 0040)? It asks a throwaway Engine of
// `engine-stack/` (#823), started by run.sh with this release's managed configuration and gtmworks's plugin, through the
// Engine's own routes and the fake model's record of what each request carried. Profiles, the shared space and the locks
// are made by gtmworks's own code (lib/engine/agents.mjs, lib/engine/skills.mjs, lib/shared-skills.mjs), first as the
// previous release made them (the space holding the Company knowledge alone), then as the first start after the update
// completes them. It exits non-zero when an answer differs from the record (docs/engine-probes/locked-skills.md).
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,startRun,waitRun,sleep,docker} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {provideCompanySpace,writeSharedSkill,lockSharedSkill,holdSharedSkill,keptReservedNames,finishSpaceLock} from '../../../lib/engine/skills.mjs';
import {markOwnerSession} from '../../../lib/engine/plugin.mjs';
import {forgetTurns,openTurns,sendTurn,turnSettled} from '../../../lib/engine/turns.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';
import {completeSharedSpace,lockedSkills,sharedSkillNames} from '../../../lib/shared-skills.mjs';
const [knowledge,businessLines]=sharedSkillNames;

const hex=c=>c.repeat(32);
// The main Agent, whose shared space the plugin derives from its name; an Agent made by the previous release; an Agent
// made by the previous release that wrote a Skill of its own under the new name before the space had it; and the
// profiles made later in this run.
const MAIN=`co-${hex('1')}`, SPACE=`cs-${hex('1')}`, OLD=`ag-${hex('a')}`, SHADOW=`ag-${hex('5')}`, NEW=`ag-${hex('b')}`;
const KNOW='KNOW-TEXT', LINES='LINES-TEXT';
const text=(name,line)=>`---\nname: ${name}\ndescription: The probe's ${name}\n---\n${line}\n`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const hermes=conn('default');
// The Engine handle's calls completeSharedSpace makes, on the default profile, as lib/engine/handle.mjs gives them.
const handle={on:()=>({skills:{writeShared:skill=>writeSharedSkill(hermes,skill),lockSpace:skill=>lockSharedSkill(hermes,skill),keptReserved:asked=>keptReservedNames(hermes,asked),finishSpaceLock:sharing=>finishSpaceLock(hermes,sharing)}})};

const say=line=>console.log(line);
const record=(question,ok,why)=>{ say(`${ok?'YES':'NO '} ${question}: ${why}`); if(!ok) process.exitCode=1; };
const q=profile=>`?profile=${encodeURIComponent(profile)}`;
const short=p=>p.length>12?`${p.slice(0,6)}…`:p;
const mentions=async needle=>(await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(needle)}`).then(response=>response.json())).count;
const toolAnswers=async(profile,session)=>(await must(`read ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages${q(profile)}&order=oldest&limit=60`)))
 .messages.filter(one=>one.role==='tool').map(one=>String(one.content));
const call=(name,args)=>`CALL ${name} ${JSON.stringify(args)}`;
async function turn(profile,lines,{session=`probe-${randomUUID().slice(0,8)}`}={}) {
 const run=await startRun(profile,[`Turn ${randomUUID().slice(0,8)}.`,...lines,'REPLY ok'].join('\n'),{session_id:session});
 const done=await waitRun(profile,run.run_id);
 return {status:done.status,answers:await toolAnswers(profile,session)};
}
const verdict=answer=>{ try { const read=JSON.parse(answer); return read.success?'done':String(read.error).replace(/^operations\[0\] \([^)]*\) failed: /,'').replace(/ at \/opt\S+/,'').slice(0,90); } catch { return String(answer).slice(0,90); } };
const patch=(name,from,to)=>call('skill_manage',{operations:[{action:'patch',name,old_string:from,new_string:to}]});
const shared=async name=>(await must(`read the space's ${name}`,manage(`/api/skills/content${q(SPACE)}&name=${name}`))).content;
const listed=async profile=>{ const rows=await must(`list ${profile}'s Skills`,manage(`/api/skills${q(profile)}`)); return name=>rows.find(row=>row.name===name); };
// What one Agent shows for both Skills: each in a session's request with nobody naming it, and its own skill_manage's
// patch of each, with the space's text read back after.
async function both(profile) {
 const b={know:await mentions(KNOW),lines:await mentions(LINES)};
 const asked=await turn(profile,[patch(knowledge,`${KNOW} tea`,`${KNOW} coffee`),patch(businessLines,`${LINES} none`,`${LINES} hacked`)]);
 const a={know:await mentions(KNOW),lines:await mentions(LINES)};
 const row=await listed(profile);
 const out={status:asked.status,knowLoaded:a.know>b.know,linesLoaded:a.lines>b.lines,knowPatch:verdict(asked.answers[0]),linesPatch:verdict(asked.answers[1]),
  knowRow:row(knowledge),linesRow:row(businessLines),knowAfter:(await shared(knowledge)).includes(`${KNOW} tea`),linesAfter:(await shared(businessLines)).includes(`${LINES} none`)};
 out.ok=out.status==='completed'&&out.knowLoaded&&out.linesLoaded&&out.knowPatch.startsWith('Refusing patch')&&out.linesPatch.startsWith('Refusing patch')&&out.knowAfter&&out.linesAfter
  &&out.knowRow?.locked===true&&out.linesRow?.locked===true&&out.knowRow?.provenance==='external'&&out.linesRow?.provenance==='external';
 say(`  ${short(profile)}: Run ${out.status}; loaded without being named: company-knowledge ${out.knowLoaded}, business-lines ${out.linesLoaded}; listed ${out.knowRow?.provenance}/${out.knowRow?.locked?'locked':'unlocked'}, ${out.linesRow?.provenance}/${out.linesRow?.locked?'locked':'unlocked'}; skill_manage patch: company-knowledge "${out.knowPatch}" | business-lines "${out.linesPatch}"; the space's texts unchanged ${out.knowAfter&&out.linesAfter}`);
 // Anything a patch did get through is put back, so the next Agent is asked about the same text.
 if(!out.knowAfter) await writeSharedSkill(hermes,{space:SPACE,name:knowledge,content:text(knowledge,`${KNOW} tea`)});
 if(!out.linesAfter) await writeSharedSkill(hermes,{space:SPACE,name:businessLines,content:text(businessLines,`${LINES} none`)});
 return out;
}
const logs=()=>{ try { return docker('exec',engine.container,'sh','-c','cat /opt/data/logs/*.log /opt/data/profiles/*/logs/*.log 2>/dev/null | grep -c "skills.auto_load: skill(s) not found or disabled, skipped: business-lines" || true'); } catch { return '?'; } };
// An Agent made by gtmworks's plugin tool on the main Agent, in an Owner's marked session, as the main Agent makes one: by a
// message sent on the chat's socket, the only one that has the right (ADR 0085).
async function madeByTool(name) {
 const conversation=randomUUID();
 const opened=await openTurns(conn(MAIN),{conversation,session:null});
 if(opened.state!=='open') fail('open the Owner\'s Conversation',JSON.stringify(opened));
 const marked=await markOwnerSession(conn(MAIN),{session:opened.session,person:'probe-owner',tools:['make']});
 if(marked.state!=='marked') fail('mark the Owner\'s session',marked.state);
 const sent=await sendTurn({conversation,text:`${call('tool_call',{name:'gtmworks_make_agent',arguments:{name,speciality:'Writes the probe\'s posts.',instructions:'Write short posts.'}})}\nREPLY ok`});
 if(sent.state!=='started') fail('send the Owner\'s message',JSON.stringify(sent));
 await turnSettled(conversation,sent.turn,{signal:AbortSignal.timeout(60000)}); forgetTurns();
 const made={answers:await toolAnswers(MAIN,opened.session)};
 let answer; try { answer=JSON.parse(made.answers[0]); } catch { fail('the make-Agent tool answers',made.answers[0]); }
 if(!answer.success) fail('the make-Agent tool makes an Agent',JSON.stringify(answer));
 await must(`point ${answer.profile} at the fake model`,manage(`/api/env${q(answer.profile)}`,{method:'PUT',body:{key:'API_SERVER_KEY',value:engine.key}}));
 return answer.profile;
}
// A profile made in the Engine's own dashboard, as its Profiles page sends it (web/src/pages/ProfilesPage.tsx: cloned from
// `default` unless the person picks another source), then given the Run key so the probe can start a Run on it (the
// dashboard's own chat needs none).
async function dashboard(name,from) {
 await must(`make ${name} in the dashboard`,manage('/api/profiles',{method:'POST',body:{name,clone_from:from,clone_all:false,no_skills:false}}));
 await must(`give ${name} the Run key`,manage(`/api/env${q(name)}`,{method:'PUT',body:{key:'API_SERVER_KEY',value:engine.key}}));
 return name;
}

await main(async()=>{
 say(`engine ${engine.image}`);
 say('managed configuration: this release\'s scripts/engine-managed.yml, skills.auto_load [company-knowledge, business-lines, task-drafts]; gtmworks\'s plugin mounted read-only');

 // === Before the update: the space and two Agents as the previous release made them ===============================
 const old=await provideCompanySpace(hermes,{name:SPACE,skills:[lockedSkills[0]]});
 if(old.state!=='provided') fail('make the shared space as the previous release did',old.state);
 await writeSharedSkill(hermes,{space:SPACE,name:knowledge,content:text(knowledge,`${KNOW} tea`)});
 for(const name of [MAIN,OLD,SHADOW]) {
  const made=await provideProfile(hermes,{name,soul:'',config:profileConfig(name),shared:{folder:old.folder,skills:[knowledge]}});
  if(made.state!=='configured') fail(`make ${name} as the previous release did`,made.state);
 }
 const dashBefore=await dashboard('dash-before','default');
 say(`before the update: ${SPACE} holds company-knowledge alone, locked; ${short(MAIN)}, ${short(OLD)} and ${short(SHADOW)} made by lib/engine/agents.mjs reading it, each holding company-knowledge locked; dash-before made in the dashboard from default`);

 // --- 1. An auto-load of a Skill that does not exist yet ------------------------------------------------------------
 const logsBefore=logs();
 const b1=await mentions(KNOW);
 const first=await turn(OLD,[call('skills_list',{})]);
 const a1=await mentions(KNOW);
 const listedOld=await listed(OLD);
 const logsAfter=logs();
 say(`question 1: with business-lines named in the managed auto_load and held nowhere: ${short(OLD)}'s Run ${first.status}; its request still carries company-knowledge ${a1>b1}; its Skills list holds business-lines ${!!listedOld(businessLines)}; the Engine logged "skills.auto_load: skill(s) not found or disabled, skipped: business-lines" ${logsBefore} → ${logsAfter} times`);
 const lockRoute=await manage(`/api/skills/lock${q(OLD)}`,{method:'PUT',body:{name:businessLines,locked:true}});
 say(`question 1: the Engine's lock route for business-lines on ${short(OLD)} before the Skill exists answers ${lockRoute.status} ${lockRoute.text.slice(0,80)}`);
 const own=await turn(SHADOW,[call('skill_manage',{operations:[{action:'create',name:businessLines,content:text(businessLines,'SHADOW-OWN this Agent\'s own copy')}]})]);
 say(`question 1: ${short(SHADOW)}'s skill_manage create of business-lines, while the space has none: ${verdict(own.answers[0])}`);
 const madeEarly=await madeByTool('Early writer');
 say(`question 1: the make-Agent tool, while the space has no business-lines, made ${short(madeEarly)}: it holds business-lines locked by name in its own record (.usage.json): ${docker('exec',engine.container,'sh','-c',`cat /opt/data/profiles/${madeEarly}/skills/.usage.json`).includes('"business-lines"')}`);
 record('question 1',first.status==='completed'&&a1>b1&&!listedOld(businessLines)&&lockRoute.status===404&&verdict(own.answers[0])==='done',
  'an auto-loaded name the folder does not hold is skipped with a warning and does no harm to the Run or the other Skill; the lock route refuses a Skill it cannot find, but a lock kept by name can be written before; and an Agent can make a Skill of its own under the name while the space lacks it');

 // === The update's first start: the space and every profile made before are given the new Skill once ==============
 const given=await completeSharedSpace(handle,'11111111-1111-1111-1111-111111111111');
 await writeSharedSkill(hermes,{space:SPACE,name:businessLines,content:text(businessLines,`${LINES} none`)});
 const held={};
 for(const profile of [MAIN,OLD,SHADOW,madeEarly]) held[profile]=(await holdSharedSkill(hermes,{profile,skill:businessLines})).state;
 const again=await completeSharedSpace(handle,'11111111-1111-1111-1111-111111111111');
 const spaceRow=(await listed(SPACE))(businessLines);
 say(`the first start after the update: completeSharedSpace ${JSON.stringify(given)} (the space's business-lines locked there ${spaceRow?.locked}); holdSharedSkill on each profile ${Object.entries(held).map(([p,s])=>`${short(p)} ${s}`).join(', ')}; a second start: completeSharedSpace ${JSON.stringify(again)}, and every profile already holds every lock, so it locks no profile (lib/profile-cleanup.mjs locks a profile only where its own lock record never held the lock, #2983)`);

 // --- 2. An Agent made before the Skill existed ----------------------------------------------------------------------
 say('question 2: an Agent made before the Skill existed, locked once by the first start after the update');
 const old2=await both(OLD);
 say('question 2: an Agent the make-Agent tool made before the Skill existed, its lock written by name then, nothing done since');
 const early2=await both(madeEarly);
 record('question 2',old2.ok&&early2.ok&&held[OLD]==='locked'&&held[madeEarly]==='unchanged'&&JSON.stringify(given.given)==='["business-lines","task-drafts"]'&&again.given.length===0,
  'the lock can be placed on an existing profile once the Skill appears, by the Engine\'s own lock route, and a lock written by name before the Skill existed holds when it appears; a second start gives nothing and locks no profile');

 // --- 3. The main Agent -----------------------------------------------------------------------------------------------
 say('question 3: the main Agent, made before the Skill existed, locked once by the first start after the update');
 const main3=await both(MAIN);
 record('question 3',main3.ok&&held[MAIN]==='locked','the main Agent loads and holds both Skills, as every Agent does');

 // --- 4. New Agents ---------------------------------------------------------------------------------------------------
 const made=await provideProfile(hermes,{name:NEW,soul:'',config:profileConfig(NEW),shared:{folder:old.folder,skills:sharedSkillNames}});
 say(`question 4: an Agent made after the update by lib/engine/agents.mjs (${made.state})`);
 const new4=await both(NEW);
 const madeLate=await madeByTool('Late writer');
 say('question 4: an Agent the make-Agent tool made after the update');
 const late4=await both(madeLate);
 record('question 4',made.state==='configured'&&new4.ok&&late4.ok,'an Agent made after the update loads and holds both Skills, with nothing run after it is made');

 // --- 5. Agents made in the Engine's own dashboard --------------------------------------------------------------------
 const dashRow=await listed(dashBefore);
 const bd=await mentions(LINES); const dashTurn=await turn(dashBefore,[]); const ad=await mentions(LINES);
 say(`question 5: dash-before, made in the dashboard from default before the update: Run ${dashTurn.status}; lists company-knowledge ${!!dashRow(knowledge)}, business-lines ${!!dashRow(businessLines)}; a session carries business-lines ${ad>bd}`);
 const fromDefault=await dashboard('dash-default','default');
 const defRow=await listed(fromDefault);
 say(`question 5: dash-default, made in the dashboard from default after the update: lists company-knowledge ${!!defRow(knowledge)}, business-lines ${!!defRow(businessLines)}`);
 const fromMain=await dashboard('dash-main',MAIN);
 say('question 5: dash-main, made in the dashboard cloned from the main Agent after the update');
 const main5=await both(fromMain);
 record('question 5',!dashRow(knowledge)&&!dashRow(businessLines)&&!(ad>bd)&&!defRow(knowledge)&&!defRow(businessLines)&&main5.ok,
  'a profile made in the dashboard from default reads neither shared Skill, the Company knowledge included, as before; one cloned from the main Agent (or any Agent gtmworks made) carries its shared-folder line and both locks, and loads and holds both');

 // --- 6. An Agent's own Skill under the new name --------------------------------------------------------------------
 const sb=await mentions('SHADOW-OWN'); const sl=await mentions(LINES);
 const shadowTurn=await turn(SHADOW,[patch(businessLines,'this Agent\'s own copy','changed')]);
 const sa=await mentions('SHADOW-OWN'); const sla=await mentions(LINES);
 const shadowRow=(await listed(SHADOW))(businessLines);
 say(`question 6: ${short(SHADOW)}, which made its own business-lines before the space had one: listed ${shadowRow?.provenance}/${shadowRow?.locked?'locked':'unlocked'}; a session carries its own copy ${sa>sb}, the space's ${sla>sl}; its patch "${verdict(shadowTurn.answers[0])}"; holdSharedSkill answered ${held[SHADOW]}`);
 record('question 6',held[SHADOW]==='locked'&&shadowRow?.provenance==='external'&&shadowRow?.locked===true&&sa>sb&&!(sla>sl)&&verdict(shadowTurn.answers[0]).startsWith('Refusing patch'),
  'a Skill of the Agent\'s own under the name, made while the space lacked it, hides the space\'s from that Agent: its sessions load its own copy. The Skills list shows the space\'s, so the update locks the name, and the lock, kept by name, freezes the Agent\'s own copy too. The space holding the Skill first keeps any later Agent from taking the name');

 // --- 7. The Company knowledge, as before -----------------------------------------------------------------------------
 record('question 7',[old2,early2,main3,new4,late4,main5].every(one=>one.knowLoaded&&one.knowPatch.startsWith('Refusing patch')&&one.knowRow?.locked===true)&&(await shared(knowledge)).includes(`${KNOW} tea`),
  'the Company knowledge is loaded and refused to every Agent asked above, exactly as before');
 await sleep(0);
});
