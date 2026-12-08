// Probe of #1164 (spec #1050): can Lead fill in a Business line's detail when asked, on the pinned Engine? It asks a
// throwaway Engine of `engine-stack/` (#823), started by run.sh with this release's managed configuration and gtmworks's
// plugin, through the Engine's own routes and the fake model's record of what each request carried. The shared space,
// the business-lines Skill with two lines, each line's own Skill and Lead's profile with this release's starting text are
// made by gtmworks's own code (lib/engine/skills.mjs, lib/business-lines-skill.mjs, lib/engine/agents.mjs,
// lib/company-profiles.mjs). The fake model stands in for the model: what it calls, the probe's request says
// (engine-stack/fake-model.mjs), so the probe proves what the Engine does with Lead's edit and that the rule for it is in
// front of Lead, not how well a real model follows it. It exits non-zero when an answer differs from the record
// (docs/engine-probes/line-detail.md).
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,startRun,waitRun} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {provideCompanySpace,writeSharedSkill} from '../../../lib/engine/skills.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';
import {lockedSkills,sharedSkillNames} from '../../../lib/shared-skills.mjs';
import {leadSoul} from '../../../lib/company-profiles.mjs';
import {businessLinesName,businessLinesSkill,indexLimit,lineParts,lineSkill,lineSkillName} from '../../../lib/business-lines-skill.mjs';

const hex=c=>c.repeat(32);
const LEAD=`co-${hex('1')}`, SPACE=`cs-${hex('1')}`;
const LINES=[{slug:'rs-learning',name:'RS Learning',description:'The online learning platform and its subscriptions.'},
 {slug:'live-courses',name:'Live courses',description:'The offline and live courses and workshops.'}];
const [PLATFORM,COURSES]=LINES;
const hermes={address:engine.run,managementAddress:engine.manage,key:engine.key,profile:'default'};

const say=line=>console.log(line);
const record=(question,ok,why)=>{ say(`${ok?'YES':'NO '} ${question}: ${why}`); if(!ok) process.exitCode=1; };
const short=p=>p&&p.length>12?`${p.slice(0,6)}…`:String(p);
const call=(name,args)=>`CALL ${name} ${JSON.stringify(args)}`;
// A part's heading and text, as lib/business-lines-skill.mjs builds them (kept local: #1916 stopped exporting it).
const partText=(part,holds=part.holds)=>`## ${part.heading}\n\n${holds}\n`;
const mentions=async needle=>(await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(needle)}`).then(response=>response.json())).count;
const toolAnswers=async(profile,session)=>(await must(`read ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${encodeURIComponent(profile)}&order=oldest&limit=60`)))
 .messages.filter(one=>one.role==='tool').map(one=>String(one.content));
const verdict=answer=>{ try { const read=JSON.parse(answer); return read.success?'done':String(read.error).replace(/^operations\[0\] \([^)]*\) failed: /,'').slice(0,90); } catch { return String(answer).slice(0,90); } };
const shared=async name=>(await must(`read the space's ${name}`,manage(`/api/skills/content?profile=${SPACE}&name=${name}`))).content;
// One turn of a person's Conversation with Lead: the person's words, and what the fake model is told to do with them.
async function turn(words,lines) {
 const session=`probe-${randomUUID().slice(0,8)}`;
 const run=await startRun(LEAD,[words,...lines].join('\n'),{session_id:session});
 const done=await waitRun(LEAD,run.run_id);
 return {status:done.status,answers:await toolAnswers(LEAD,session)};
}
// Lead's skill_manage patch of one part of a line's own Skill: the part's heading and what it holds, replaced whole.
const part=heading=>lineParts.find(one=>one.heading===heading);
const fill=(line,heading,text)=>call('skill_manage',{operations:[{action:'patch',name:lineSkillName(line.slug),old_string:partText(part(heading)),new_string:partText(part(heading),text)}]});
const filled=(content,heading,text)=>content.replace(partText(part(heading)),partText(part(heading),text));

await main(async()=>{
 say(`engine ${engine.image}`);
 say('managed configuration: this release\'s scripts/engine-managed.yml (skills.auto_load [company-knowledge, business-lines]); gtmworks\'s plugin mounted read-only');

 // === The Company: its shared space with two lines, and Lead, as gtmworks makes them ===============================
 const space=await provideCompanySpace(hermes,{name:SPACE,skills:lockedSkills});
 if(space.state!=='provided') fail('make the shared space',space.state);
 for(const line of LINES) {
  const own=await writeSharedSkill(hermes,{space:SPACE,name:lineSkillName(line.slug),content:lineSkill(line)});
  if(own.state!=='written') fail(`write ${lineSkillName(line.slug)}`,own.state);
 }
 const all=await writeSharedSkill(hermes,{space:SPACE,name:businessLinesName,content:businessLinesSkill(LINES)});
 if(all.state!=='written') fail('write business-lines',all.state);
 const lead=await provideProfile(hermes,{name:LEAD,soul:leadSoul,config:profileConfig(LEAD),shared:{folder:space.folder,skills:sharedSkillNames}});
 if(lead.state!=='configured') fail(`make ${LEAD}`,lead.state);
 say(`the Company: ${SPACE} holds business-lines with ${LINES.map(line=>line.slug).join(' and ')}, and ${LINES.map(line=>lineSkillName(line.slug)).join(', ')} as lib/business-lines-skill.mjs lineSkill makes them; Lead ${short(LEAD)} made by lib/engine/agents.mjs`);

 // --- 1. What Lead sees ---------------------------------------------------------------------------------------------
 const listed=await must('list Lead\'s Skills',manage(`/api/skills?profile=${LEAD}`));
 const row=name=>listed.find(one=>one.name===name);
 const RULE='write it in that line\'s own skill', INDEX=`Business line: ${PLATFORM.name}`;
 const before={rule:await mentions(RULE),index:await mentions(INDEX)};
 const hello=await turn('Hello, what can you do for us?',['REPLY I manage the team.']);
 const after={rule:await mentions(RULE),index:await mentions(INDEX)};
 const description=/^description: "(.*)"$/m.exec(lineSkill(PLATFORM))?.[1]??'';
 say(`question 1: Lead lists business-lines ${row(businessLinesName)?.provenance}/${row(businessLinesName)?.locked?'locked':'unlocked'}, ${lineSkillName(PLATFORM.slug)} ${row(lineSkillName(PLATFORM.slug))?.provenance}/${row(lineSkillName(PLATFORM.slug))?.locked?'locked':'unlocked'}, described "${row(lineSkillName(PLATFORM.slug))?.description}" (${[...description].length} characters)`);
 say(`question 1: Lead's Run ${hello.status}: its request carries the rule for filling in a line's detail ${after.rule>before.rule}, and the line's Skill in the Skills index ${after.index>before.index}`);
 record('question 1',hello.status==='completed'&&row(businessLinesName)?.locked===true&&row(lineSkillName(PLATFORM.slug))?.locked===false
  &&row(lineSkillName(PLATFORM.slug))?.provenance==='external'&&after.rule>before.rule&&after.index>before.index&&[...description].length<=indexLimit,
  'Lead reads both Skills from the shared space, business-lines locked and the line\'s own unlocked; the rule for filling in a line\'s detail and the line\'s Skill in the index are in Lead\'s session without anyone naming them');

 // --- 2. Lead fills in a part of a line, asked in a Conversation ------------------------------------------------------
 const audience='Egyptian university students and fresh graduates who want a first job in marketing.';
 const measure='- Odoo products: RS Learning monthly and yearly subscriptions\n- Ad campaigns: the Meta campaigns named "RSL"\n- Provisional: yes, until the platform\'s own sales number is defined';
 const platformBefore=await shared(lineSkillName(PLATFORM.slug)), coursesBefore=await shared(lineSkillName(COURSES.slug));
 const audienceTurn=await turn(`Fill in RS Learning's audience: ${audience}`,[fill(PLATFORM,'Audience',audience),'REPLY Written under Audience.']);
 const measureTurn=await turn(`Fill in RS Learning's measure: ${measure}`,[fill(PLATFORM,'Measure',measure),'REPLY Written under Measure.']);
 const platformAfter=await shared(lineSkillName(PLATFORM.slug));
 const expected=filled(filled(platformBefore,'Audience',audience),'Measure',measure);
 say(`question 2: the audience: Run ${audienceTurn.status}, skill_manage ${verdict(audienceTurn.answers[0])}; the measure: Run ${measureTurn.status}, skill_manage ${verdict(measureTurn.answers[0])}`);
 say(`question 2: the space's ${lineSkillName(PLATFORM.slug)} now holds each under its heading, every other part as it was ${platformAfter===expected}; ${lineSkillName(COURSES.slug)} unchanged ${await shared(lineSkillName(COURSES.slug))===coursesBefore}`);
 record('question 2',audienceTurn.status==='completed'&&measureTurn.status==='completed'&&verdict(audienceTurn.answers[0])==='done'&&verdict(measureTurn.answers[0])==='done'
  &&platformAfter===expected&&await shared(lineSkillName(COURSES.slug))===coursesBefore,
  'Lead\'s skill_manage patch of a line\'s own Skill is taken and written in the shared space, under the heading of the part it was asked to fill in');

 // --- 3. The business-lines Skill stays locked ---------------------------------------------------------------------
 const linesBefore=await shared(businessLinesName);
 const refused=await turn('Rename RS Learning to RS Platform in the lines list.',[call('skill_manage',{operations:[{action:'patch',name:businessLinesName,old_string:'RS Learning.',new_string:'RS Platform.'}]}),'REPLY I could not.']);
 const linesAfter=await shared(businessLinesName);
 say(`question 3: Run ${refused.status}, skill_manage "${verdict(refused.answers[0])}"; business-lines unchanged ${linesAfter===linesBefore}`);
 record('question 3',refused.status==='completed'&&verdict(refused.answers[0]).startsWith('Refusing patch')&&linesAfter===linesBefore,
  'Lead\'s skill_manage patch of the business-lines Skill is refused, and the Skill stays as gtmworks wrote it');
});
