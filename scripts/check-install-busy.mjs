// CI holds the first Engine busy for the updater's own check (#2119): inside the installed web container, this starts a
// fake model on http://web:8080/v1, points the Engine's root profile at it, and starts one streamed Run whose answer the
// fake model holds for BUSY_SECONDS. The pinned Engine itself then reports gateway_busy: true on /health/detailed, the
// same report the updater reads. Prints "busy" once the Engine reports the work, then "idle" once it does not.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const address=process.env.HERMES_ADDRESS||'http://gtmworks-engine-first:8642';
const management=process.env.HERMES_MANAGEMENT_ADDRESS||'http://gtmworks-engine-first:9119';
const key=process.env.ENGINE_KEY;
const hold=Number(process.env.BUSY_SECONDS||30)*1000;
assert.ok(key,'the Engine key is given to this check alone');
const reply='Hello and voilà, a reply from the test model.';

const model=createServer((request,response)=>{
 let raw=''; request.on('data',chunk=>{ raw+=chunk; });
 request.on('end',()=>{
  if(request.method!=='POST'||!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
  let body={}; try { body=JSON.parse(raw||'{}'); } catch { /* not JSON */ }
  // The Turn waits on this answer: until it lands, the Engine has an Agent working.
  setTimeout(()=>{
   const usage={prompt_tokens:20,completion_tokens:8,total_tokens:28};
   if(!body.stream) {
    response.writeHead(200,{'Content-Type':'application/json'});
    return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:{role:'assistant',content:reply},finish_reason:'stop'}],usage}));
   }
   response.writeHead(200,{'Content-Type':'text/event-stream'});
   const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
   chunk([{index:0,delta:{role:'assistant',content:reply},finish_reason:null}]);
   chunk([{index:0,delta:{},finish_reason:'stop'}]);
   chunk([],{usage});
   response.end('data: [DONE]\n\n');
  },hold);
 });
});
await new Promise(resolve=>model.listen(8080,'0.0.0.0',resolve));

const headers={Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
// The root profile's config, put back when this check is done, so the install is left as it was found.
const raw=await fetch(`${management}/api/config/raw`,{headers:{Authorization:`Bearer ${key}`}}).then(answer=>answer.ok?answer.json():null).catch(()=>null);
const health=async()=>{
 const answer=await fetch(`${address}/health/detailed`,{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(5000)});
 return answer.ok?answer.json():null;
};
const working=state=>state?.gateway_busy===true||Number(state?.active_agents)>0;
try {
 const pointed=await fetch(`${management}/api/config`,{method:'PUT',headers,body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:'http://web:8080/v1',api_key:'fake-model-key',context_length:128000}}})});
 assert.equal(pointed.status,200,'the Engine root profile points at the fake model');
 const started=await fetch(`${address}/v1/responses`,{method:'POST',headers:{...headers,Accept:'text/event-stream'},
  body:JSON.stringify({input:'Hold this Turn while the updater checks the Engine.',stream:true,store:false})});
 assert.equal(started.status,200,`the Run started (HTTP ${started.status})`);
 // Reading the stream keeps the Run's own connection open while the fake model holds its answer.
 const drained=(async()=>{ try { for await (const chunk of started.body) void chunk; } catch { /* the update may stop it */ } })();
 let busy=false;
 for(let attempt=0;attempt<90;attempt++) {
  if(working(await health().catch(()=>null))) { busy=true; break; }
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 assert.ok(busy,'the Engine reports the Run as an Agent working');
 console.log('busy');
 await drained;
 let idle=false;
 for(let attempt=0;attempt<60;attempt++) {
  const state=await health().catch(()=>null);
  if(state&&!working(state)) { idle=true; break; }
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 assert.ok(idle,'the Engine reports no Agent working again');
 console.log('idle');
} finally {
 model.close(); model.closeAllConnections();
 if(raw?.yaml) await fetch(`${management}/api/config/raw`,{method:'PUT',headers,body:JSON.stringify({yaml_text:raw.yaml})}).catch(()=>null);
}
process.exit(0);
