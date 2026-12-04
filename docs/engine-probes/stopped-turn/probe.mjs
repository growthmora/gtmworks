// Probe of #1330: what a Conversation's session holds for a turn its person stopped, read back as gtmworks reads it.
// Run it through run.sh beside it; it reads the Engine over HTTP only.
import {randomUUID} from 'node:crypto';
import {main,manage,api,runs,makeProfile,startRun,waitRun,sleep,must} from '../engine-stack/engine.mjs';

const say=line=>console.log(line);
const brief=message=>({role:message.role,display_kind:message.display_kind??null,finish_reason:message.finish_reason??null,
 tool_calls:message.tool_calls?(typeof message.tool_calls==='string'?JSON.parse(message.tool_calls):message.tool_calls).map(call=>call.function?.name):null,
 tool_name:message.tool_name??null,content:String(message.content??'').slice(0,90),display_metadata:message.display_metadata??null});
const read=async(profile,session)=>(await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=oldest&limit=50`))).messages;
const stop=(profile,run)=>api(`${runs(profile)}/${encodeURIComponent(run)}/stop`,{method:'POST'});

async function stopped(profile,label,input,after) {
 const session=`probe-${randomUUID()}`;
 const run=await startRun(profile,input,{session_id:session});
 await sleep(after);
 const answer=await stop(profile,run.run_id);
 say(`${label}: stop answered ${answer.status}`);
 const done=await waitRun(profile,run.run_id).catch(error=>({status:String(error)}));
 say(`${label}: the Run ended ${done.status}`);
 await sleep(3000);
 for(const message of await read(profile,session)) say(`${label}: ${JSON.stringify(brief(message))}`);
 return session;
}

await main(async()=>{
 const profile='stopper';
 await makeProfile(profile);
 await stopped(profile,'A before any step','Write me a plan.\nDELAY 20\nREPLY never seen',3000);
 const b=await stopped(profile,'B after a step','Look at the skills.\nCALL skills_list {"category":"none"}\nDELAY 6\nREPLY never seen',9000);
 const next=await startRun(profile,'And now?\nREPLY after the stop',{session_id:b});
 await waitRun(profile,next.run_id);
 for(const message of await read(profile,b)) say(`B then a message: ${JSON.stringify(brief(message))}`);
 await stopped(profile,'C after two steps','Two looks.\nCALL skills_list {"category":"none"}\nCALL skills_list {"category":"none"}\nDELAY 4\nREPLY never seen',10000);
 await stopped(profile,'D during a step','A long command.\nCALL terminal {"command":"sleep 30"}\nREPLY never seen',6000);
 await stopped(profile,'E during a second step','A look, then a long command.\nCALL skills_list {"category":"none"}\nCALL terminal {"command":"sleep 30"}\nREPLY never seen',6000);
});
