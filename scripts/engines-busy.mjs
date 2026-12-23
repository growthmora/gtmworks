// The updater's question before an automatic update (#2119, #3096), run inside the web container, which reaches every
// Engine's network: is any Engine running work an update would cut? Reads one "name<TAB>key<TAB>port<TAB>live" line per
// Engine on stdin, from the install's own .engines/*/.env (the port is empty but in a test, whose stand-in listens on
// its own), and prints at most three lines, each naming Engines in order and joined by "; ": the Engines with work
// running, then "Unverified: " the Engines whose work could not be known, then "Note: " the signals that disagree.
//
// The answer is the Engine's own live one (#3096): the pinned Engine's `active-work` control verb
// (gateway/run_active_work_verb.py), asked by the updater inside each Engine through Hermes's own client of the
// gateway's owner-only control socket, with `identify` before and after it. That verb reads the running loop, its
// delegations included. A private Conversation's Turn runs in the Engine's other process, which that verb does not see
// (docs/engine-probes/agents-update.md, #4492): its management listener's own idle proof (GET /api/health/idle) answers for
// it, asked beside the verb; an answer with no such field is an older updater's. The saved count of GET /health/detailed (gateway_busy and active_agents, which
// gateway/platforms/api_server.py derives from gateway_state.json) can stay at 1 after the last Agent finished, so it
// only speaks when the live check could not: a live answer that is missing, unsupported, malformed or from another
// gateway is no proof of idle, and holds the update. "stopped" is the updater's own sight of an Engine whose container
// does not run: nothing there can be cut. A line with no live field (an updater from before #3096) reads the saved count
// alone, as before. gtmworks counts nothing new, and prints only kinds and counts, never what the work is.
const chunks=[];
for await (const chunk of process.stdin) chunks.push(chunk);
const engines=Buffer.concat(chunks).toString('utf8').split('\n').flatMap(line=>{
 const [name,key,port,live]=line.split('\t');
 return name&&key?[{name,key,port:port||'8642',live}]:[];
});
const agents=count=>`${count} Agent${count===1?'':'s'} working`;
const counted=value=>Number.isInteger(value)&&value>=0;
// The saved count: a number, or null when the Engine's health did not answer.
async function saved({name,key,port}) {
 try {
  const answer=await fetch(`http://${name}:${port}/health/detailed`,{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(5000)});
  if(!answer.ok) return null;
  const health=await answer.json();
  const active=Number(health?.active_agents)>0?Number(health.active_agents):0;
  return health?.gateway_busy===true&&active===0?1:active;
 } catch { return null; }
}
// The live answer: {state:'idle'}, {state:'working',count,kinds}, {state:'stopped'} or {state:'unverified',why}.
function read(live) {
 if(live==='stopped') return {state:'stopped'};
 let reply;
 try { reply=JSON.parse(live); } catch { return {state:'unverified',why:'its live check did not answer'}; }
 const {home,before,work,after,management}=reply||{};
 if(!before||!after||!work) return {state:'unverified',why:'its live check did not answer'};
 // The same gateway, the one that serves this Engine's home, answered identify, then active-work, then identify again.
 // An identity with no pid, start time or home names no gateway at all.
 const same=one=>Number.isInteger(one.pid)&&one.pid>0&&Number.isFinite(one.start_time)&&one.kind==='hermes-gateway'
  &&one.pid===before.pid&&one.start_time===before.start_time&&one.hermes_home===home;
 if(typeof home!=='string'||!same(before)||!same(after)||work.pid!==before.pid) return {state:'unverified',why:'its live check answered from another gateway'};
 const kinds=work.kinds;
 if(!counted(work.active_agents)||!kinds||typeof kinds!=='object'||Array.isArray(kinds)||!Object.values(kinds).every(counted))
  return {state:'unverified',why:'its live check answered in a form it does not know'};
 // Each unit a stop would interrupt, or the gateway's own total when that is larger; a kind gtmworks does not know by
 // name is "other", so no text of the reply reaches the log. The tally inherits no keys (#3116), so a kind named
 // constructor or __proto__ adds to the count like any other.
 const named=Object.create(null);
 for(const [kind,number] of Object.entries(kinds)) {
  const shown=/^[a-z_]{1,32}$/.test(kind)?kind:'other';
  named[shown]=(named[shown]||0)+number;
 }
 // The management listener's own work: a Turn, a side task or a sub-agent of a private Conversation, or a request that waits
 // for its person's answer. It names no count, so it is one.
 if(management!==undefined) {
  if(management?.idle===false) named.conversation=1;
  else if(management?.idle!==true) return {state:'unverified',why:'its private Conversations could not be asked about'};
 }
 const conversing=management?.idle===false;
 const units=Object.values(named).reduce((sum,number)=>sum+number,0);
 const count=Math.max(work.active_agents+(conversing?1:0),units);
 // The saved count is the gateway's own, so it disagrees only with work the gateway runs.
 return count>0?{state:'working',count,kinds:named,counted:count>(conversing?1:0)}:{state:'idle'};
}
const working=[], unverified=[], notes=[];
await Promise.all(engines.map(async engine=>{
 const {name,live}=engine;
 if(live===undefined) {
  const count=await saved(engine);
  if(count) working.push({name,line:`Engine ${name}: ${agents(count)}`});
  return;
 }
 const now=read(live);
 if(now.state==='stopped') return;
 const count=await saved(engine);
 if(now.state==='working') {
  const kinds=Object.entries(now.kinds).sort(([left],[right])=>left.localeCompare(right)).map(([kind,number])=>`${number} ${kind}`);
  working.push({name,line:`Engine ${name}: ${agents(now.count)} (${[...kinds,'on its live check'].join(', ')})`});
  if(count===0&&now.counted) notes.push({name,line:`Engine ${name}'s saved count says none, though its live check finds work`});
 } else if(now.state==='idle') {
  if(count) notes.push({name,line:`Engine ${name} is idle on its live check, though its saved count says ${agents(count)}`});
 } else if(count===null) {
  unverified.push({name,line:`Engine ${name}: neither its live check nor its health answered`});
 } else {
  unverified.push({name,line:`Engine ${name}: ${now.why}, and ${count?`its saved count says ${agents(count)}`:'its saved count alone is no proof it is idle'}`});
 }
}));
for(const [prefix,lines] of [['',working],['Unverified: ',unverified],['Note: ',notes]]) {
 if(lines.length) console.log(prefix+lines.sort((left,right)=>left.name.localeCompare(right.name)).map(({line})=>line).join('; '));
}
