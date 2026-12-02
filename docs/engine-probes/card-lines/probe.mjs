// Probe of #1163 (spec #1050): does every Card get its Business line on the pinned Engine? It asks a throwaway Engine of
// `engine-stack/` (#823), started by run.sh with this release's managed configuration and gtmworks's plugin, through the
// Engine's own routes and the fake model's record of what each request carried. The shared space, the business-lines
// Skill with two lines, each line's own Skill, Lead's profile with this release's starting text and an Agent's profile are
// made by gtmworks's own code (lib/engine/skills.mjs, lib/business-lines-skill.mjs, lib/engine/agents.mjs,
// lib/company-profiles.mjs). The fake model stands in for the model: what it calls, a probe's request says
// (engine-stack/fake-model.mjs), so the probe proves what the Engine does with each choice, and that Lead and every
// Agent are shown the picking rule in every session, not how well a real model follows it. It exits non-zero when an
// answer differs from the record (docs/engine-probes/card-lines.md).
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,startRun,waitRun,sleep} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {makeCard} from '../../../lib/engine/board.mjs';
import {provideCompanySpace,writeSharedSkill} from '../../../lib/engine/skills.mjs';
import {changeCardLine} from '../../../lib/engine/plugin.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';
import {lockedSkills,sharedSkillNames} from '../../../lib/shared-skills.mjs';
import {leadSoul,baselineSoul} from '../../../lib/company-profiles.mjs';
import {businessLinesName,businessLinesSkill,lineSkill,lineSkillName} from '../../../lib/business-lines-skill.mjs';
import {countCardLines,shareRight,agentMaker,lineOf} from './count.mjs';

const hex=c=>c.repeat(32);
// Lead, on the Company's own profile, and one Agent of the team, on its own; the Company's shared space.
const LEAD=`co-${hex('1')}`, WRITER=`ag-${hex('a')}`, SPACE=`cs-${hex('1')}`;
const LINES=[{slug:'rs-learning',name:'RS Learning',description:'The online learning platform and its subscriptions.'},
 {slug:'live-courses',name:'Live courses',description:'The offline and live courses and workshops.'}];
const conn=profile=>({address:engine.run,managementAddress:engine.manage,key:engine.key,profile});
const hermes=conn('default');

const say=line=>console.log(line);
const record=(question,ok,why)=>{ say(`${ok?'YES':'NO '} ${question}: ${why}`); if(!ok) process.exitCode=1; };
const short=p=>p&&p.length>12?`${p.slice(0,6)}…`:String(p);
const call=(name,args)=>`CALL ${name} ${JSON.stringify(args)}`;
const mentions=async needle=>(await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(needle)}`).then(response=>response.json())).count;
const toolAnswers=async(profile,session)=>(await must(`read ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${encodeURIComponent(profile)}&order=oldest&limit=60`)))
 .messages.filter(one=>one.role==='tool').map(one=>String(one.content));
const board=async()=>(await must('read the board',manage('/api/plugins/kanban/board?include_archived=true'))).columns.flatMap(column=>column.tasks);
const task=async id=>(await must(`read ${id}`,manage(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`))).task;
const titled=async title=>(await board()).filter(one=>one.title===title);
const show=value=>JSON.stringify(lineOf(value));

// One turn of a person's Conversation with `profile`: the person's words, and what the fake model is told to do with
// them (its CALL and REPLY lines). The session is the Conversation's, so a second turn continues it.
async function turn(profile,words,lines,{session=`probe-${randomUUID().slice(0,8)}`}={}) {
 const run=await startRun(profile,[words,...lines].join('\n'),{session_id:session});
 const done=await waitRun(profile,run.run_id);
 return {status:done.status,output:String(done.output??done.result??''),answers:await toolAnswers(profile,session),session};
}
const made=answer=>{ try { const read=JSON.parse(answer); return read.task_id??read.id??null; } catch { return null; } };

// A Card's worker Runs to the end: the dispatcher is asked for a tick, and the gateway's own dispatcher ticks too.
async function worked(ids,{timeout=180000}={}) {
 const until=Date.now()+timeout;
 for(;;) {
  const states=await Promise.all(ids.map(async id=>(await task(id)).status));
  if(states.every(state=>['done','blocked','archived'].includes(state))) return states;
  if(Date.now()>until) fail(`the workers of ${ids.join(', ')} end`,JSON.stringify(states));
  await manage('/api/plugins/kanban/dispatch?max=8',{method:'POST'}).catch(()=>null);
  await sleep(1500);
 }
}

await main(async()=>{
 say(`engine ${engine.image}`);
 say('managed configuration: this release\'s scripts/engine-managed.yml (skills.auto_load [company-knowledge, business-lines], the kanban toolset on every Agent); gtmworks\'s plugin mounted read-only');

 // === The Company: its shared space with two lines, Lead and one Agent, as gtmworks makes them ======================
 const space=await provideCompanySpace(hermes,{name:SPACE,skills:lockedSkills});
 if(space.state!=='provided') fail('make the shared space',space.state);
 for(const line of LINES) {
  const own=await writeSharedSkill(hermes,{space:SPACE,name:lineSkillName(line.slug),content:lineSkill(line)});
  if(own.state!=='written') fail(`write ${lineSkillName(line.slug)}`,own.state);
 }
 const all=await writeSharedSkill(hermes,{space:SPACE,name:businessLinesName,content:businessLinesSkill(LINES)});
 if(all.state!=='written') fail('write business-lines',all.state);
 for(const [name,soul] of [[LEAD,leadSoul],[WRITER,baselineSoul]]) {
  const one=await provideProfile(hermes,{name,soul,config:profileConfig(name),shared:{folder:space.folder,skills:sharedSkillNames}});
  if(one.state!=='configured') fail(`make ${name}`,one.state);
 }
 say(`the Company: ${SPACE} holds business-lines with ${LINES.map(line=>line.slug).join(' and ')}, and ${LINES.map(line=>lineSkillName(line.slug)).join(', ')}; Lead ${short(LEAD)} with this release's starting text (lib/company-profiles.mjs leadSoul) and ${short(WRITER)}, made by lib/engine/agents.mjs`);

 // --- 1. The business-lines Skill in every session, with nobody naming it --------------------------------------------
 // The rule's own words and a line's slug line are in the Skill only; the Run's words never name the Skill.
 const RULE='name the line\'s slug as the card\'s tenant', LINE='`rs-learning`: RS Learning.', SOUL=leadSoul.slice(0,80), TENANT_PARAM='Optional namespace for multi-project isolation';
 const before={rule:await mentions(RULE),line:await mentions(LINE),soul:await mentions(SOUL),param:await mentions(TENANT_PARAM)};
 const leadHello=await turn(LEAD,'Hello, what can you do for us?',['REPLY I manage the team.']);
 const afterLead={rule:await mentions(RULE),line:await mentions(LINE),soul:await mentions(SOUL),param:await mentions(TENANT_PARAM)};
 const writerHello=await turn(WRITER,'Hello, what do you do?',['REPLY I write.']);
 const afterWriter={rule:await mentions(RULE),line:await mentions(LINE),soul:await mentions(SOUL)};
 say(`question 1: Lead's Run ${leadHello.status}: its request carries the picking rule ${afterLead.rule>before.rule}, the lines ${afterLead.line>before.line}, its starting text ${afterLead.soul>before.soul}, and kanban_create's tenant field ${afterLead.param>before.param}`);
 say(`question 1: ${short(WRITER)}'s Run ${writerHello.status}: its request carries the picking rule ${afterWriter.rule>afterLead.rule}, the lines ${afterWriter.line>afterLead.line}, Lead's starting text ${afterWriter.soul>afterLead.soul}`);
 record('question 1',leadHello.status==='completed'&&writerHello.status==='completed'&&afterLead.rule>before.rule&&afterLead.line>before.line&&afterLead.soul>before.soul
  &&afterLead.param>before.param&&afterWriter.rule>afterLead.rule&&afterWriter.line>afterLead.line&&!(afterWriter.soul>afterLead.soul),
  'the business-lines Skill, with every line and the picking rule, is in the session of Lead and of another Agent without anyone telling them; Lead\'s tools take a tenant');

 // --- 2. Lead makes Cards from a Conversation ------------------------------------------------------------------------
 const stamp=randomUUID().slice(0,6);
 const titles={line:`January email to platform subscribers ${stamp}`,whole:`Fix the Odoo invoice sync ${stamp}`,unclear:`Promo video ${stamp}`,weak:`Lift trial-to-paid ${stamp}`};
 const lineAsk=await turn(LEAD,'Make a card for the writer: the January email to RS Learning\'s platform subscribers.',
  [call('kanban_create',{title:titles.line,body:'Draft the January email to the platform\'s subscribers.',assignee:WRITER,tenant:'rs-learning'}),'REPLY Made it under RS Learning.']);
 const lineCard=await titled(titles.line);
 say(`question 2: a line-specific request: Run ${lineAsk.status}; Cards made ${lineCard.length}, tenant ${show(lineCard[0]?.tenant)}, made by ${short(lineCard[0]?.created_by)}`);
 const wholeAsk=await turn(LEAD,'Make a card for the writer: the Odoo invoice sync stopped this morning, it serves every line.',
  [call('kanban_create',{title:titles.whole,body:'Find why the Odoo invoice sync stopped.',assignee:WRITER}),'REPLY Made it for the whole company.']);
 const wholeCard=await titled(titles.whole);
 say(`question 2: whole-Company work: Run ${wholeAsk.status}; Cards made ${wholeCard.length}, tenant ${show(wholeCard[0]?.tenant)}`);
 const question='Which line is this video for: RS Learning (the platform) or the live courses?';
 const unclearAsk=await turn(LEAD,'Make a card for a promo video.',[`REPLY ${question}`]);
 const unclearBefore=await titled(titles.unclear);
 say(`question 2: an unclear request: Run ${unclearAsk.status}, Lead answers "${unclearAsk.output.slice(0,90)}"; Cards made ${unclearBefore.length}`);
 const unclearAnswer=await turn(LEAD,'The live courses.',[call('kanban_create',{title:titles.unclear,body:'A promo video for the live courses.',assignee:WRITER,tenant:'live-courses'}),'REPLY Made it under Live courses.'],{session:unclearAsk.session});
 const unclearCard=await titled(titles.unclear);
 say(`question 2: the person's answer in the same Conversation: Run ${unclearAnswer.status}; Cards made ${unclearCard.length}, tenant ${show(unclearCard[0]?.tenant)}`);
 const weakAsk=await turn(LEAD,'Turn the Diagnosis\'s weak point into a card: RS Learning (rs-learning): trial-to-paid fell from 9% to 5%.',
  [call('kanban_create',{title:titles.weak,body:'Weak point of the Diagnosis, line rs-learning: trial-to-paid fell from 9% to 5%.',assignee:WRITER,tenant:'rs-learning'}),'REPLY Made it.']);
 const weakCard=await titled(titles.weak);
 say(`question 2: a Diagnosis's weak point of a line: Run ${weakAsk.status}; Cards made ${weakCard.length}, tenant ${show(weakCard[0]?.tenant)}`);
 record('question 2',[lineAsk,wholeAsk,unclearAsk,unclearAnswer,weakAsk].every(one=>one.status==='completed')
  &&lineCard.length===1&&lineCard[0].tenant==='rs-learning'&&lineCard[0].created_by===LEAD
  &&wholeCard.length===1&&lineOf(wholeCard[0].tenant)===null
  &&unclearBefore.length===0&&unclearAsk.output.includes(question)&&unclearCard.length===1&&unclearCard[0].tenant==='live-courses'
  &&weakCard.length===1&&weakCard[0].tenant==='rs-learning',
  'a Card Lead makes from a Conversation carries the slug it names as its tenant, and none when it names none (whole-Company work); a turn that asks the person first makes no Card, and the answer\'s turn makes it under the line; a weak point\'s Card carries the weak point\'s line');

 // --- 3. A worker's Cards take its Card's line ------------------------------------------------------------------------
 // Each parent's worker makes one Card naming no tenant, and the line parent's worker one more naming the other line.
 // The Cards it makes finish at once when a worker takes them (their body tells the fake model to complete).
 const finish=call('kanban_complete',{summary:'Done.'});
 const child=(title,extra={})=>call('kanban_create',{title,body:finish,assignee:WRITER,...extra});
 const parentTitles={line:`Platform launch plan ${stamp}`,other:`Workshop season plan ${stamp}`,whole:`Shared Facebook Page plan ${stamp}`};
 const childTitles={line:`Platform launch post ${stamp}`,named:`Workshop teaser named ${stamp}`,emptied:`Shared page post emptied ${stamp}`,other:`Workshop post ${stamp}`,whole:`Shared page post ${stamp}`};
 const parents={};
 for(const [key,title,line,lines] of [
  ['line',parentTitles.line,'rs-learning',[child(childTitles.line),child(childTitles.named,{tenant:'live-courses'}),child(childTitles.emptied,{tenant:''}),finish]],
  ['other',parentTitles.other,'live-courses',[child(childTitles.other),finish]],
  ['whole',parentTitles.whole,null,[child(childTitles.whole),finish]]]) {
  // Made as gtmworks makes a person's Card (lib/engine/board.mjs makeCard), with the line as its tenant.
  const one=await makeCard(hermes,{title,body:lines.join('\n'),assignee:WRITER,key:`probe-${stamp}-${key}`,project:line});
  if(one.state!=='made') fail(`make ${title}`,one.state);
  parents[key]=one.card;
 }
 const gtmworksMade=await task(parents.line.id);
 say(`question 3: three Cards made by gtmworks's own call, given to ${short(WRITER)}: tenants ${show(parents.line.tenant)}, ${show(parents.other.tenant)}, ${show(parents.whole.tenant)}; made by ${JSON.stringify(gtmworksMade.created_by)}`);
 const linesBefore=await mentions(RULE);
 // The three are dispatched together, so their workers run side by side.
 const ends=await worked(Object.values(parents).map(one=>one.id));
 const linesAfter=await mentions(RULE);
 const children=Object.fromEntries(await Promise.all(Object.entries(childTitles).map(async([key,title])=>[key,await titled(title)])));
 const childLine=key=>children[key].length===1?children[key][0].tenant:'(not one Card)';
 // The two line parents' worker Runs, as the Engine recorded them: whether they were open at the same time.
 const span=async id=>{ const run=(await must(`read ${id}`,manage(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`))).runs.at(-1); return [run?.started_at,run?.ended_at]; };
 const [lineSpan,otherSpan]=[await span(parents.line.id),await span(parents.other.id)];
 const overlapped=lineSpan[0]<=otherSpan[1]&&otherSpan[0]<=lineSpan[1];
 say(`question 3: the parents' workers ended ${JSON.stringify(ends)}; their sessions carried the picking rule ${linesAfter>linesBefore}; the rs-learning and live-courses workers' Runs were open at the same time ${overlapped} (${JSON.stringify(lineSpan)} and ${JSON.stringify(otherSpan)}, in seconds)`);
 for(const [key,what] of [['line','on the rs-learning Card, naming no tenant'],['named','on the rs-learning Card, naming live-courses'],['emptied','on the rs-learning Card, naming an empty tenant'],
  ['other','on the live-courses Card, naming no tenant, beside the first'],['whole','on the whole-Company Card, naming no tenant']])
  say(`  a Card made ${what}: tenant ${show(childLine(key))}, made by ${short(children[key][0]?.created_by)}`);
 await worked(Object.values(children).flat().map(one=>one.id));
 record('question 3',ends.every(state=>state==='done')&&linesAfter>linesBefore&&overlapped
  &&childLine('line')==='rs-learning'&&childLine('named')==='live-courses'&&childLine('emptied')==='rs-learning'&&childLine('other')==='live-courses'&&lineOf(childLine('whole'))===null
  &&children.line[0].created_by===WRITER,
  'the worker is started with its Card\'s tenant, and a Card it makes takes that tenant unless it names another; two workers side by side keep their own; a worker on a whole-Company Card makes whole-Company Cards. An empty tenant is no tenant, so a worker on a line\'s Card cannot put a Card under Whole Company');

 // --- 4. The count of the 90% measure ---------------------------------------------------------------------------------
 // A person corrects one Agent-made Card through the line route (#1156), twice, and another Agent-made Card stays under
 // Whole Company; the count reads the board as the record says (count.mjs).
 for(const [line,person] of [['live-courses','Omar Abdo'],['rs-learning','Mona Said']]) {
  const changed=await changeCardLine(hermes,{card:weakCard[0].id,line,person});
  if(changed.state!=='changed') fail(`correct ${weakCard[0].id}'s line to ${line}`,changed.state);
 }
 const today=new Date().toISOString().slice(0,10), tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const count=await countCardLines({manage:engine.manage,key:engine.key,from:today,to:tomorrow,sample:20,seed:'probe'});
 const again=await countCardLines({manage:engine.manage,key:engine.key,from:today,to:tomorrow,sample:20,seed:'probe'});
 const everything=await board();
 const agentMade=everything.filter(one=>agentMaker.test(String(one.created_by)));
 const wholeAgent=agentMade.filter(one=>lineOf(one.tenant)===null).map(one=>one.id).sort();
 say(`question 4: the board holds ${everything.length} Cards, ${agentMade.length} made by an Agent (Lead's and the worker's), ${everything.length-agentMade.length} made by gtmworks for a person (${JSON.stringify([...new Set(everything.filter(one=>!agentMade.includes(one)).map(one=>one.created_by))])})`);
 say(`question 4: count.mjs from ${today} to ${tomorrow}: made ${count.made}, corrected ${count.corrected} (${count.correctedCards.join(', ')}), whole company ${count.wholeCompany}, sample ${count.sample.length}: ${count.sample.map(one=>one.title).join(' | ')}; the same seed draws the same sample ${JSON.stringify(again.sample)===JSON.stringify(count.sample)}`);
 const right=shareRight(count,0);
 say(`question 4: with none of the sample found wrong, the share right is ${right?.toFixed(3)}`);
 record('question 4',count.made===agentMade.length&&count.corrected===1&&count.correctedCards[0]===weakCard[0].id&&count.wholeCompany===wholeAgent.length
  &&JSON.stringify(count.sample.map(one=>one.id).sort())===JSON.stringify(wholeAgent)&&JSON.stringify(again.sample)===JSON.stringify(count.sample)
  &&Math.abs(right-(count.made-1)/count.made)<1e-9,
  'the Cards an Agent made are told apart from a person\'s by their maker; a Card corrected twice counts once; the Whole Company sample is every Agent-made Card left with no line and not corrected, drawn again the same with the same seed');
});
