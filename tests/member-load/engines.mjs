// The Engine the member-load workload runs against (#3080), one of two kept apart:
//   fake    the lane's fake Hermes (tests/fake-hermes.mjs), deterministic, at the address the lane's app is given. Its
//           chat socket holds a Turn's first model call on a `DELAY` line until the workload lets it go, so the "model"
//           takes the time the workload chooses and the Turns overlap. Its numbers are a simulation: never capacity.
//   pinned  the pinned Hermes image, unmodified (docs/engine-probes/engine-stack, started by scripts/member-load.mjs with
//           this release's managed configuration and gtmworks's plugin), answering from the stack's local fake model
//           provider, which holds each answer the `DELAY` seconds the message asks and reports when it was asked and
//           when it answered. scripts/member-load.mjs forwards the lane's usual Engine address to it, and a loopback port
//           to its model, so the stack keeps its network with no route out and the suite's offline guard holds.
// Both give the session's stored rows by the Engine's own management route, read with the key the lane's app uses.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fakeHermes } from '../fake-hermes.mjs';
import { hermesHostOf } from '../lane.mjs';
import { encryptSecret } from '../../lib/agent-crypto.mjs';

// The encryption key scripts/web.sh gives a lane's app when none is set.
const laneEncryptionKey='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
/** The Engine profile of an Agent of the Company: the main Agent's is the Company's own. */
export const profileOf=(company,agent,main)=>main?`co-${company.replaceAll('-','')}`:`ag-${agent.replaceAll('-','')}`;

/** A message of the workload: its marker, the model's hold, and the reply it asks for, read by both fake models alike. */
export const loadMessage=(marker,engine,modelMs)=>`Load check ${marker}\nDELAY ${engine==='pinned'?Math.max(0.001,modelMs/1000):1}\nREPLY done ${marker}`;

/** The rows of one stored session, oldest first, as {role, text}: the Engine's own record of what it was sent. */
async function sessionRows(manage,key,session,profile) {
 const answer=await fetch(`${manage}/api/sessions/${encodeURIComponent(session)}/messages?profile=${encodeURIComponent(profile)}&limit=500&offset=0`,{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(15000)});
 if(!answer.ok) throw new Error(`the Engine's session ${session} answered ${answer.status}`);
 const body=await answer.json();
 const rows=Array.isArray(body)?body:body.messages??[];
 return rows.filter(row=>row.role==='user'||row.role==='assistant').filter(row=>typeof row.content==='string'&&row.content)
  .map(row=>({role:row.role==='user'?'person':'agent',text:row.content}));
}

/**
 * The Engine of a run: its profiles made for the Company's Agents, the busy Team chat, the model's hold of each Turn, and
 * the stored rows read back.
 * @param {'fake'|'pinned'} kind
 */
export async function loadEngine(kind,{company}) {
 if(kind==='fake') {
  const fake=await fakeHermes({host:hermesHostOf(),port:8642,managementPort:9119});
  const live=()=>[...fake.settings.chat.live.values()];
  return {
   kind,describe:'the lane\'s fake Hermes (tests/fake-hermes.mjs): a deterministic simulation, never capacity',
   model:'the fake Engine holds each Turn\'s model call for the chosen time, and until the page has seen the Turn begin, then lets it go',
   async profiles(agents) { for(const agent of agents) fake.settings.profiles.set(profileOf(company,agent.id,agent.main),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}}); },
   // Team chat Runs held until let go: the shared Conversation stays busy with a Turn running.
   holdTeamRuns(on) { fake.settings.liveHold=on; },
   /**
    * The model's time of the Turn whose message carries the marker: held until `ms` passed and `begun` answered, then let
    * go. The caller's `begun` waits for the page to see the Turn begin (#4572): on a loaded lane the page's live read can
    * open later than `ms`, and a Turn already over by then has only its end to tell.
    * @param {string} marker @param {number} ms @param {number} until @param {()=>Promise<unknown>} [begun]
    */
   async drive(marker,ms,until,begun=async()=>{}) {
    let held;
    while(!(held=live().find(chat=>chat.running&&String(chat.prompt??'').includes(marker)))) { if(Date.now()>until) return null; await sleep(20); }
    const from=Date.now(); await Promise.all([sleep(ms),begun()]);
    fake.settings.chat.release(held.live);
    return Date.now()-from;
   },
   modelTime:async()=>undefined,
   record:()=>null,
   rows:(session,profile)=>sessionRows(`http://${hermesHostOf()}:9119`,fake.settings.key,session,profile),
   resources:async()=>({}),
   async close() { fake.settings.liveHold=false; for(const run of fake.settings.runs) if(!run.released) fake.settings.release(run.id); for(const chat of live()) fake.settings.chat.release(chat.live); await fake.close(); },
  };
 }
 const manage=`http://${hermesHostOf()}:9119`;
 const model=process.env.MEMBER_LOAD_ENGINE_MODEL; const key=process.env.HERMES_API_KEY; const container=process.env.MEMBER_LOAD_ENGINE_CONTAINER;
 if(!model||!key) throw new Error('the pinned Engine run is started by scripts/member-load.mjs --engine pinned, which forwards its addresses and gives its key');
 const call=async(path,init={})=>{
  const answer=await fetch(`${manage}${path}`,{...init,headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json',...init.headers},signal:AbortSignal.timeout(30000)});
  if(!answer.ok) throw new Error(`the Engine answered ${answer.status} to ${path}: ${(await answer.text()).slice(0,200)}`);
  return answer.json().catch(()=>null);
 };
 return {
  kind,describe:`the pinned Engine ${process.env.MEMBER_LOAD_ENGINE_IMAGE??''}, unmodified, with this release's managed configuration and gtmworks's plugin`,
  model:'the stack\'s local fake model provider (docs/engine-probes/engine-stack/fake-model.mjs) holds each answer the DELAY the message asks',
  async profiles(agents) {
   const listed=await call('/api/profiles'); const have=new Set((Array.isArray(listed)?listed:listed?.profiles??[]).map(row=>row.name));
   for(const agent of agents) {
    const name=profileOf(company,agent.id,agent.main);
    if(have.has(name)) continue;
    await call('/api/profiles',{method:'POST',body:JSON.stringify({name})});
    await call(`/api/env?profile=${encodeURIComponent(name)}`,{method:'PUT',body:JSON.stringify({key:'API_SERVER_KEY',value:key})});
   }
  },
  // The Company's Engine record given this Engine's key, as scripts/local-db.sh gives the fake's: the record is the only
  // place the app reads the key from (#380), and the lane's holds the fake's.
  record:()=>`update public.company_engines set key_encrypted=$engine$${encryptSecret(key,process.env.WEBHOOK_ENCRYPTION_KEY??laneEncryptionKey)}$engine$ where id=(select engine_id from public.companies where id='${company}');`,
  holdTeamRuns() {},
  async drive() { return undefined; },
  /** The fake provider's own time on the Turn's model calls (those offering tools; the title's side call is not the Turn's). */
  async modelTime(marker) {
   const answer=await fetch(`${model}/timings?contains=${encodeURIComponent(marker)}`,{signal:AbortSignal.timeout(10000)}).then(got=>got.json()).catch(()=>null);
   const calls=(answer?.timings??[]).filter(each=>each.tools>0&&each.done);
   return calls.length?calls.reduce((sum,each)=>sum+(each.done-each.at),0):null;
  },
  rows:(session,profile)=>sessionRows(manage,key,session,profile),
  // Read without blocking: the workload's timing runs on the same event loop. Asked and not read, both are null.
  async resources() {
   if(!container) return {engineCpu:null,engineMemory:null};
   try {
    const {stdout}=await promisify(execFile)('docker',['stats','--no-stream','--format','{{.CPUPerc}}\t{{.MemUsage}}',container],{encoding:'utf8',timeout:10000});
    const [cpu,memory]=stdout.trim().split('\t');
    return {engineCpu:Number.parseFloat(cpu),engineMemory:memory.split('/')[0].trim()};
   } catch { return {engineCpu:null,engineMemory:null}; }
  },
  async close() {},
 };
}
