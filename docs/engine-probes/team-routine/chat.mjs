// The team-routine probe of #1547, run through chat.sh beside it: the main Agent, in an Administrator's marked session,
// calls gtmworks's routine tool with to_team_chat on an Agent that has no team chat yet. Each answer below was measured;
// the probe prints it again and exits non-zero when the Engine answers otherwise (an `ANSWER CHANGED` line names it).
import {engine,main,must,manage,makeProfile,startRun,waitRun,docker,sleep} from '../engine-stack/engine.mjs';

const {readRoutines}=await import('../../../lib/engine/routines.mjs');
const LEAD=`co-${'1'.repeat(32)}`;
const AGENT=`ag-${'7'.repeat(32)}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const RECORDED={
 'T1 the tool\'s answer':'success, delivered_to bot-chat',
 'T2 the job on the Agent\'s profile':'deliver bot-chat',
 'T3 the Agent\'s team chat':'none before, its Bot Chat after',
 'T4 Settings › Recurring tasks reads it':'toTeamChat true',
 'T5 a run of the Routine':'its result is a turn in the team chat',
};
const changed=[];
const answer=(id,got,detail)=>{
 const same=got===RECORDED[id];
 if(!same) changed.push(id);
 console.log(`${same?'':'ANSWER CHANGED '}${id}: ${got}${same?'':` (recorded: ${RECORDED[id]})`} | ${detail}`);
};
// The profile's Bot Chat among its sessions, by the title the Engine gives it (lib/engine/bot-chat.mjs findBotChat).
const botChat=async profile=>{
 const listed=await must('list the Agent\'s sessions',manage(`/api/sessions?profile=${profile}&limit=100`));
 return (listed.sessions??listed).find(one=>one.title==='Bot Chat')?.id??null;
};
const chatMessages=async(profile,session)=>(await must('read the team chat',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=oldest&limit=20`))).messages;

await main(async()=>{
 await makeProfile(LEAD);
 await makeProfile(AGENT);
 // As the make tool names a new Agent (hermes_cli.profiles.set_profile_display_name).
 docker('exec','-u','10000',engine.container,'sh','-c',`cd /opt/hermes && HERMES_HOME=/opt/data .venv/bin/python -c "from hermes_cli import profiles; profiles.set_profile_display_name('${AGENT}', 'Reels Ideas')"`);
 const before=await botChat(AGENT);
 // An Administrator's session, marked as gtmworks marks it (lib/engine/plugin.mjs).
 const session='probe-reels';
 await must('mark the session',manage(`/api/plugins/gtmworks/owner-sessions?profile=${LEAD}`,{method:'POST',body:{session_id:session,person:'11111111-1111-1111-1111-111111111111',seconds:600,tools:['make']}}));
 const args={agent:'Reels Ideas',name:'Reels ideas',prompt:'Write three short reel ideas and leave them as a draft.',schedule:'0 10 * * 2',timezone:'Africa/Cairo',to_team_chat:true};
 const started=await startRun(LEAD,`CALL tool_call ${JSON.stringify({name:'gtmworks_add_routine',arguments:args})}\nREPLY ok`,{session_id:session});
 const record=await waitRun(LEAD,started.run_id,{timeout:120000});
 const page=await must('read the session',manage(`/api/sessions/${session}/messages?profile=${LEAD}&order=oldest&limit=50`));
 const tool=JSON.parse(page.messages.filter(message=>message.role==='tool').at(-1)?.content??'{}');
 answer('T1 the tool\'s answer',`${tool.success?'success':'refused'}, delivered_to ${tool.delivered_to}`,`Run ${record.status}; ${String(tool.note??tool.error).slice(0,120)}`);
 const jobs=await must('list the Agent\'s jobs',manage(`/api/cron/jobs?profile=${AGENT}`));
 answer('T2 the job on the Agent\'s profile',`deliver ${jobs.map(job=>job.deliver).join(',')}`,JSON.stringify(jobs.map(job=>[job.name,job.schedule?.expr,job.timezone])));
 const after=await botChat(AGENT);
 answer('T3 the Agent\'s team chat',`${before?'one':'none'} before, ${after?'its Bot Chat':'none'} after`,String(after));
 const read=await readRoutines(conn(AGENT));
 answer('T4 Settings › Recurring tasks reads it',`toTeamChat ${read.routines?.[0]?.toTeamChat}`,read.state);
 await must('run the Routine now',manage(`/api/cron/jobs/${jobs[0].id}/trigger?profile=${AGENT}`,{method:'POST',body:{}}));
 let turn=null;
 for(let tries=0;tries<36&&!turn&&after;tries++) {
  await sleep(5000);
  turn=(await chatMessages(AGENT,after)).find(message=>message.role==='user'&&String(message.content).startsWith('[Cronjob "Reels ideas" output'));
 }
 answer('T5 a run of the Routine',turn?'its result is a turn in the team chat':'nothing in the team chat',String(turn?.content??'').slice(0,80));
 if(changed.length) throw new Error(`answers changed: ${changed.join(', ')}`);
});
