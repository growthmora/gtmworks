// Probe of #5424: a Routine that starts when other Agents' Routines finish, on the pinned Engine with gtmworks's own plugin and the
// Engine's own scheduler. The probes' fake model keeps each request, which says which Runs called a model and what they were told.
// Run it through run.sh.
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {forgetTurns,openTurns,sendTurn,turnEvents} from '../../../lib/engine/turns.mjs';
import {markOwnerSession} from '../../../lib/engine/plugin.mjs';
import {api,engine,fail,main,makeProfile,manage,must,sleep,startRun,waitRun} from '../engine-stack/engine.mjs';

const LEAD=`co-${'5'.repeat(32)}`, NORA=`ag-${'6'.repeat(32)}`, OMAR=`ag-${'7'.repeat(32)}`;
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const until=async(what,seconds,test)=>{ for(const by=Date.now()+seconds*1000;;) { const got=await test(); if(got) return got; if(Date.now()>by) fail(what,`not within ${seconds} s`); await sleep(1000); } };
const asked=async mark=>(await (await fetch(`${process.env.MODEL_ADDRESS}/requests`)).json()).filter(one=>one.tools?.length&&one.users.at(-1)?.includes(mark)).map(one=>one.users.at(-1));
const inEngine=script=>execFileSync('docker',['exec','-i','-u','10000','-w','/opt/hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',script],{encoding:'utf8'}).trim();
// Its Routines run by a zone where it is about noon now, so the probe's day never ends under it.
const ahead=12-new Date().getUTCHours(), ZONE=ahead?`Etc/GMT${ahead>0?'-':'+'}${Math.abs(ahead)}`:'UTC';
const daily=minutes=>{ const at=new Date(Date.now()+ahead*3600000+minutes*60000); return `${at.getUTCMinutes()} ${at.getUTCHours()} * * *`; };
const make=async(profile,name,schedule,prompt='',more={})=>(await must(`make ${name}`,manage(`/api/cron/jobs?profile=${profile}`,{method:'POST',body:{name,prompt:`MARK-${name.replaceAll(' ','-')}.\n${prompt}`,schedule,timezone:ZONE,deliver:'local',...more}}))).id;
const job=(profile,id)=>must('read a Routine',manage(`/api/cron/jobs/${id}?profile=${profile}`));
const change=(profile,id,updates)=>must('change a Routine',manage(`/api/cron/jobs/${id}?profile=${profile}`,{method:'PUT',body:{updates}}));
const rows=async()=>Object.fromEntries((await must('what they start after',manage(`/api/plugins/gtmworks/routine-after?profile=${LEAD}`))).after.map(one=>[one.job,one]));
const runs=async id=>(await must('its runs',manage(`/api/plugins/gtmworks/routine-runs/${id}?profile=${LEAD}&limit=20&looks=true`))).runs;
// The Engine's own ledger, read from outside the profile it is of, as the plugin's watch reads it.
const ledger=(profile,id)=>JSON.parse(inEngine(`import json
from pathlib import Path
from hermes_cli.web_server_cron import _cron_store_scope
from cron.executions import list_executions
with _cron_store_scope(Path("/opt/data/profiles/${profile}")):
    print(json.dumps([[row["status"], row.get("scheduled_instant") is not None, row["started_at"], row["finished_at"]] for row in reversed(list_executions(job_id="${id}", limit=50))]))`).split('\n').at(-1));
// The main Agent's tool, asked for in one private Conversation on the Engine's own chat socket as gtmworks sends a person's message
// (lib/engine/turns.mjs), marked for an Administrator before each message; or in a Run nobody wrote, which no mark gives a right.
const at={address:engine.run,managementAddress:engine.manage,profile:LEAD,key:engine.key}, conversation=randomUUID();
const words=(name,args)=>`CALL tool_call ${JSON.stringify({name,arguments:args})}\nREPLY done`;
const last=async session=>{
 const read=await must('the Conversation',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${LEAD}&order=latest&limit=50`));
 const said=(read.messages??read).filter(one=>one.role==='tool').toSorted((a,b)=>(a.id??0)-(b.id??0)).at(-1)?.content;
 const text=typeof said==='string'?said:JSON.stringify(said??''); return JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
};
let opened=null;
const tool=async args=>{
 opened??=await openTurns(at,{conversation,session:null}); if(opened.state!=='open') fail('open the Conversation',JSON.stringify(opened));
 const {session}=opened;
 const marked=await markOwnerSession(at,{session,person:'20000000-0000-4000-8000-000000000001',seconds:600,tools:['make'],members:[{name:'Mona',role:'Administrator',agents:['Lead','Nora','Omar']}]});
 if(marked.state!=='marked') fail('mark the Conversation',marked.state);
 const sent=await sendTurn({conversation,text:words('gtmworks_start_after',args)}); if(sent.state!=='started') fail('send',JSON.stringify(sent));
 await until('the Turn\'s end',60,()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn));
 return last(session);
};
const link=(routine,after)=>tool({action:'set',agent:'Lead',routine,after:after.map(([agent,name])=>({agent,routine:name}))});

await main(async()=>{
 console.log(`Engine ${engine.image}`);
 for(const [profile,name] of [[LEAD,'Lead'],[NORA,'Nora'],[OMAR,'Omar']]) {
  await makeProfile(profile);
  inEngine(`from pathlib import Path
from hermes_cli.profiles import write_profile_meta
write_profile_meta(Path("/opt/data/profiles/${profile}"), display_name="${name}")`);
 }
 await until('the three are served',120,async()=>(await Promise.all([LEAD,NORA,OMAR].map(one=>api(`/p/${one}/v1/toolsets`)))).every(one=>one.status===200));

 await make(NORA,'Ad spend',daily(3),'REPLY Spend was 120.'); const sales=await make(OMAR,'Sales',daily(3),'DELAY 45\nREPLY Sold 9.');
 const slow=await make(OMAR,'Stock',daily(300),'REPLY 3 left.');
 const plan=await make(LEAD,'Daily plan',daily(200),'REPLY planned'); await make(LEAD,'Early plan',daily(6),'REPLY planned early');
 const broken=await make(LEAD,'Broken plan',daily(210)), off=await make(LEAD,'Paused plan',daily(220),'REPLY never');
 await must('pause it',manage(`/api/cron/jobs/${off}/pause?profile=${LEAD}`,{method:'POST'}));
 await change(LEAD,broken,{provider:'custom',model:'x',base_url:`${engine.run}/nothing-here`});
 const both=[['Nora','Ad spend'],['Omar','Sales']];
 const nobody=`probe-${randomUUID()}`; await waitRun(LEAD,(await startRun(LEAD,words('gtmworks_start_after',{action:'remove',agent:'Lead',routine:'Daily plan'}),{session_id:nobody})).run_id);
 answer('A1 a Run no Administrator wrote',/Only an Administrator/.test((await last(nobody)).error),true);
 answer('A2 set by an Administrator, by the names people use',[(await link('Daily plan',both)).set,(await link('Broken plan',both)).set,(await link('Paused plan',both)).set,(await link('Early plan',[['Nora','Ad spend'],['Omar','Stock']])).set],[true,true,true,true]);
 answer('A3 a loop',(await tool({action:'set',agent:'Nora',routine:'Ad spend',after:[{agent:'Lead',routine:'Daily plan'}]})).success,false);
 answer('A4 what the job holds',(await job(LEAD,plan)).script,`gtmworks-after-${plan}.py`);

 const [told]=await until('the last source\'s end starts it',420,async()=>{ const all=await asked('MARK-Daily-plan'); return all.length?all:null; });
 answer('B1 it is told both replies, in the source\'s words',['> Spend was 120.','> Sold 9.','Every result this Routine starts after is here.'].map(text=>told.includes(text)),[true,true,true]);
 answer('B2 and nothing of what the sources were asked',told.includes('MARK-Sales'),false);
 const end=Date.parse(ledger(OMAR,sales).at(-1)[3]), start=Date.parse(ledger(LEAD,plan)[0][2]);
 console.log(`   started ${Math.round((start-end)/1000)} s after the last source finished`);
 answer('B3 within two minutes of the last source\'s end, and not before',start>=end&&start-end<=120000,true);
 answer('B4 a run that was asked for, by the Engine\'s ledger read from outside the profile',ledger(LEAD,plan).map(one=>one[1]),[false]);

 // Its own time, after the day's run was made.
 await until('that run\'s end',60,async()=>ledger(LEAD,plan)[0][0]==='completed');
 await change(LEAD,plan,{schedule:daily(2)});
 await until('its own time',200,async()=>(await rows())[plan].slept);
 const row=(await rows())[plan];
 answer('C1 at its own time it stays asleep: Runs that called the model, runs its row shows',[(await asked('MARK-Daily-plan')).length,(await runs(plan)).length],[1,1]);
 answer('C2 the row: each source\'s state, its own last run',[row.sources.map(one=>[one.agent,one.name,one.state]),row.ran_as],[[['Nora','Ad spend','done'],['Omar','Sales','done']],'completed']);
 await must('Run now',manage(`/api/cron/jobs/${plan}/trigger?profile=${LEAD}`,{method:'POST',timeout:60000}));
 const hand=await until('Run now',150,async()=>(await asked('MARK-Daily-plan'))[1]);
 answer('C3 Run now runs, and is told how things stand',hand.includes('This run was asked for outside the Routine\'s schedule'),true);

 // The latest time with a source missing, then that source.
 const [late]=await until('the latest time of the early one',420,async()=>{ const all=await asked('MARK-Early-plan'); return all.length?all:null; });
 answer('D1 at the latest time it runs with what is there, and says what is missing',['> Spend was 120.','Omar\'s Routine "Stock": has not run','No good run of it is known'].map(text=>late.includes(text)),[true,true,true]);
 await must('the missing source',manage(`/api/cron/jobs/${slow}/trigger?profile=${OMAR}`,{method:'POST',timeout:60000}));
 const whole=await until('it runs once more',260,async()=>(await asked('MARK-Early-plan'))[1]);
 answer('D2 the source finished later, so it runs once more, with everything',['> Spend was 120.','> 3 left.','went without: Omar\'s Routine "Stock" (has not run)'].map(text=>whole.includes(text)),[true,true,true]);

 // A run whose model never answers, and a paused Routine.
 const tries=await until('the failed run is started once more',600,async()=>{ const all=ledger(LEAD,broken).filter(one=>one[0]==='failed'); return all.length>=2?all:null; });
 console.log(`   started once more ${Math.round((Date.parse(tries[1][2])-Date.parse(tries[0][3]))/1000)} s after the failed run`);
 answer('E1 a paused Routine: its state, its runs',[(await job(LEAD,off)).state,ledger(LEAD,off).length],['paused',0]);
 const resumed=await make(NORA,'Scratch',daily(230)); await must('pause it',manage(`/api/cron/jobs/${resumed}/pause?profile=${NORA}`,{method:'POST'}));
 inEngine(`from pathlib import Path
from hermes_cli.web_server_cron import _cron_store_scope
with _cron_store_scope(Path("/opt/data/profiles/${NORA}")) as jobs: jobs.trigger_job("${resumed}")`);
 answer('E2 the Engine\'s own run-now switches a paused Routine on, which is why the plugin looks first',(await job(NORA,resumed)).enabled,true);
 await sleep(330000);
 // The wait proves something only when the watch and the scheduler went on: a Routine linked now is started by both.
 const after=await make(LEAD,'Later plan',daily(240),'REPLY planned later'); answer('E3 the watch and the scheduler still start one linked now',(await link('Later plan',[['Nora','Ad spend']])).set,true);
 await until('the Routine linked last is started',240,async()=>ledger(LEAD,after).length>0);
 answer('E4 and the failed run is never started a third time',ledger(LEAD,broken).length,2);
 answer('E5 the day still has its one full run of each',[(await asked('MARK-Daily-plan')).length,(await asked('MARK-Early-plan')).length,ledger(LEAD,off).length],[2,2,0]);

 // The Agent's own scheduling tool, and taking it off.
 for(const args of [{action:'update',job_id:plan,script:''},{action:'update',job_id:plan,monitor:'https://example.com'}]) { const run=await startRun(LEAD,words('cronjob_manage',args)); await waitRun(LEAD,run.run_id); }
 const kept=await job(LEAD,plan);
 answer('F1 an Agent cannot take the gate off, nor put a page in its place',[kept.script,kept.monitor_url??null],[`gtmworks-after-${plan}.py`,null]);
 answer('F2 the gate\'s route with a wrong key',(await api('/gtmworks/routine-after',{method:'POST',key:'',body:{profile:LEAD,job:plan,key:'x'}})).status,401);
 const removed=await tool({action:'remove',agent:'Lead',routine:'Daily plan'}); const free=await job(LEAD,plan);
 answer('F3 taken off: no gate, and its schedule as it was',[removed.success,free.script??null,free.schedule.expr===kept.schedule.expr,plan in await rows()],[true,null,true,false]);
 if(bad) fail('the recorded answers',`${bad} changed`);
 forgetTurns(conversation);
 console.log('PROBE PASSED');
 process.exit(0);
});
