// Probe of #1407: what the Engine answers for a Conversation's turn that was running when the Engine restarted, for the
// messages sent after it, and for the turn's acknowledgement (POST /v1/runs/<id>/resolve-unknown), as gtmworks reads
// and sends them. Run it through run.sh beside it; it reads the Engine over HTTP only and restarts its container.
import {randomUUID} from 'node:crypto';
import {main,manage,api,runs,makeProfile,restartEngine,sleep,must} from '../engine-stack/engine.mjs';

const say=line=>console.log(line);
const profile='pauser';
const keyed=(input,session)=>api(runs(profile),{method:'POST',headers:{'Idempotency-Key':randomUUID()},body:{input,session_id:session}});
const read=run=>api(`${runs(profile)}/${encodeURIComponent(run)}`);
const brief=answer=>{ const j=answer.json??{}; return JSON.stringify({http:answer.status,status:j.status??null,code:j.error?.code??null,admission_id:j.admission_id?'<set>':null,execution_generation:j.execution_generation??null,output:typeof j.output==='string'?j.output.slice(0,60):null}); };
const events=async run=>{ const got=await api(`${runs(profile)}/${encodeURIComponent(run)}/events`,{timeout:6000}).catch(error=>({status:'no answer in 6 s',text:String(error.name)})); return `${got.status} ${String(got.text).replace(/\s+/g,' ').slice(0,300)}`; };
const messages=async session=>(await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=oldest&limit=50`))).messages
 .map(m=>JSON.stringify({role:m.role,display_kind:m.display_kind??null,content:String(m.content??'').slice(0,80),display_metadata:m.display_metadata??null}));
const settle=async(run,ms=60000)=>{ const until=Date.now()+ms; for(;;) { const got=await read(run); if(!['queued','running','started'].includes(got.json?.status)||Date.now()>until) return got; await sleep(500); } };

await main(async()=>{
 await makeProfile(profile);
 const session=`probe-${randomUUID()}`;
 const a=await must('start A',keyed('Make me a plan.\nDELAY 90\nREPLY never seen',session));
 await sleep(4000);
 say(`A before the restart: ${brief(await read(a.run_id))}`);
 await restartEngine();
 say(`A after the restart: ${brief(await read(a.run_id))}`);
 say(`A's events after the restart: ${await events(a.run_id)}`);
 const b=await keyed('Are you there?\nREPLY here B',session);
 say(`B started: ${b.status} ${b.text.slice(0,200)}`);
 await sleep(4000);
 say(`B 4 s later: ${brief(await read(b.json.run_id))}`);
 say(`B's events: ${await events(b.json.run_id)}`);
 const c=await keyed('Still there?\nREPLY here C',session);
 await sleep(3000);
 say(`C 3 s later: ${brief(await read(c.json.run_id))}`);
 say(`stop A: ${(await api(`${runs(profile)}/${encodeURIComponent(a.run_id)}/stop`,{method:'POST'})).text.slice(0,200)}`);
 const head=(await read(a.run_id)).json;
 const resolve=body=>api(`${runs(profile)}/${encodeURIComponent(a.run_id)}/resolve-unknown`,{method:'POST',body});
 say(`resolve A, wrong generation: ${(await resolve({admission_id:head.admission_id,execution_generation:head.execution_generation+1})).text.slice(0,200)}`);
 const done=await resolve({admission_id:head.admission_id,execution_generation:head.execution_generation});
 say(`resolve A: ${done.status} ${done.text.slice(0,400)}`);
 const again=await resolve({admission_id:head.admission_id,execution_generation:head.execution_generation});
 say(`resolve A again: ${again.status} ${again.text.slice(0,300)}`);
 say(`A after: ${brief(await read(a.run_id))}`);
 say(`B after: ${brief(await settle(b.json.run_id))}`);
 say(`C after: ${brief(await settle(c.json.run_id))}`);
 const d=await must('start D',keyed('And now?\nREPLY here D',session));
 say(`D: ${brief(await settle(d.run_id))}`);
 for(const line of await messages(session)) say(`session: ${line}`);
});
