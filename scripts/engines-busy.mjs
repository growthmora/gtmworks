// The updater's question before an automatic update (#2119), run inside the web container, which reaches every Engine's
// network: does any Engine report an Agent working? Each Engine answers its own GET /health/detailed with its key;
// Hermes reports gateway_busy and active_agents there (the pinned Engine's gateway/platforms/api_server.py,
// _handle_health_detailed), and gtmworks counts nothing new. Reads one "name<TAB>key" line per Engine on stdin, from the
// install's own .engines/*/.env (a test adds the port its stand-in listens on as a third field), and prints one line
// naming the busy Engines and nothing when none is. An Engine that does not answer is not busy: an update cannot cut
// work on an Engine that is already down.
const chunks=[];
for await (const chunk of process.stdin) chunks.push(chunk);
const engines=Buffer.concat(chunks).toString('utf8').split('\n').flatMap(line=>{
 const [name,key,port]=line.split('\t');
 return name&&key?[{name,key,port:port||'8642'}]:[];
});
const busy=[];
await Promise.all(engines.map(async({name,key,port})=>{
 try {
  const answer=await fetch(`http://${name}:${port}/health/detailed`,{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(5000)});
  if(!answer.ok) return;
  const health=await answer.json();
  const agents=Number(health?.active_agents)>0?Number(health.active_agents):0;
  if(health?.gateway_busy===true||agents>0) busy.push({name,agents});
 } catch { /* an Engine that does not answer is not busy */ }
}));
if(busy.length) {
 busy.sort((left,right)=>left.name.localeCompare(right.name));
 console.log(busy.map(({name,agents})=>`Engine ${name}: ${agents} Agent${agents===1?'':'s'} working`).join('; '));
}
