// Probe of #1453: what the pinned Engine keeps in a session for a call made through its bridge tool `tool_call`, and the
// steps gtmworks reads back from it (lib/engine/sessions.mjs turnsOf, through the engine contract's `session`). Run it
// through run.sh beside it; it reads the Engine over HTTP only.
import {randomUUID} from 'node:crypto';
import {main,manage,engine,makeProfile,startRun,waitRun,sleep,must} from '../engine-stack/engine.mjs';
import {hermesEngine} from '../../../lib/engine/contract.mjs';

const say=line=>console.log(line);
const toolCall=calls=>`CALL tool_call ${JSON.stringify({calls})}`;
const brief=message=>({role:message.role,tool_calls:message.tool_calls?(typeof message.tool_calls==='string'?JSON.parse(message.tool_calls):message.tool_calls).map(call=>({name:call.function?.name,arguments:call.function?.arguments})):undefined,
 tool_call_id:message.tool_call_id??undefined,tool_name:message.tool_name??undefined,content:message.role==='user'?undefined:String(message.content??'').slice(0,240)});

async function turn(profile,label,lines) {
 const session=`probe-${randomUUID()}`;
 const run=await startRun(profile,[`${label}.`,...lines,'REPLY Done.'].join('\n'),{session_id:session});
 const done=await waitRun(profile,run.run_id).catch(error=>({status:String(error)}));
 say(`${label}: the Run ended ${done.status}`);
 await sleep(1500);
 const {messages}=await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=oldest&limit=50`));
 for(const message of messages) say(`${label}: kept ${JSON.stringify(brief(message))}`);
 const read=await hermesEngine({address:engine.run,managementAddress:engine.manage,profile,key:engine.key}).session(session);
 say(`${label}: gtmworks reads the steps ${JSON.stringify(read.turns?.[0]?.steps??read.state)}`);
}

await main(async()=>{
 const profile='bridger';
 await makeProfile(profile);
 const tools=await must('the tools offered',manage(`/api/tools?profile=${profile}`)).catch(()=>null);
 if(tools) say(`offered: ${JSON.stringify(tools).slice(0,300)}`);
 await turn(profile,'A a Routine made through tool_call',[toolCall([{name:'cronjob_manage',arguments:{action:'create',name:'Excel reminder',schedule:'0 9 * * 3',prompt:'Write the Wednesday reminder.'}}])]);
 await turn(profile,'B a Card made through tool_call',[toolCall([{name:'kanban_create',arguments:{title:'Plan the March ads',assignee:profile}}])]);
 await turn(profile,'C the single shape',[`CALL tool_call ${JSON.stringify({name:'cronjob_manage',arguments:{action:'list'}})}`]);
 await turn(profile,'D two local calls in one',[toolCall([{name:'cronjob_manage',arguments:{action:'list'}},{name:'kanban_list',arguments:{}}])]);
 await turn(profile,'E a tool search and a details read',['CALL tool_search {"queries":["schedule"]}','CALL tool_describe {"names":["cronjob_manage"]}']);
});
