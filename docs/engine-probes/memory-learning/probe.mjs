// The memory and learning probe of #3707 (slice 2), on the pinned Engine: what the routes behind an Agent's Memory and
// Learning tabs answer for one profile. M1 how its memory works (five memory.* keys, written as gtmworks writes one);
// M2 the memory status and its long-term memory providers (GET /api/memory, PUT /api/memory/provider, a provider's
// fields); M3 the curator (GET /api/curator, PUT /api/curator/paused, POST /api/curator/run); M4 the learning graph's
// times once a Run saved a note; M5 the shared-backend refusal of a run with no profile. Nothing is written but one
// profile's settings, its memory and its curator state.
import {main,makeProfile,manage,must,startRun,waitRun,engine,sleep} from '../engine-stack/engine.mjs';

const profile='ag-0000000000000000000000000037070';
const say=(...parts)=>console.log('memory-learning:',...parts);
const q=`?profile=${encodeURIComponent(profile)}`;
const at=(object,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,object);
const bodyOf=(key,value)=>{ const out={}; let into=out; const parts=key.split('.'); parts.forEach((part,index)=>{ if(index===parts.length-1) into[part]=value; else into=into[part]={}; }); return out; };
const short=(text,most=400)=>String(text).replace(/\s+/g,' ').slice(0,most);
const answer=async(label,path,options,most)=>{ const got=await manage(path,options); say(label,got.status,short(got.text,most)); return got; };

await main(async()=>{
 await makeProfile(profile);
 // M1. The five keys: what the schema says, what a fresh profile reads, and a write of each read back.
 const {fields}=await must('read the settings description',manage(`/api/config/schema${q}`));
 const keys=['memory.memory_enabled','memory.user_profile_enabled','memory.memory_char_limit','memory.user_char_limit','memory.nudge_interval','memory.provider'];
 for(const key of keys) say('M1 described',key,JSON.stringify(fields[key]??null));
 const merged=await must('read the values',manage(`/api/config${q}`));
 for(const key of keys) say('M1 a fresh profile reads',key,JSON.stringify(at(merged,key)));
 for(const [key,value] of [['memory.user_profile_enabled',false],['memory.user_char_limit',2000],['memory.nudge_interval',0]]) {
  const put=await manage(`/api/config${q}`,{method:'PUT',body:{config:bodyOf(key,value)}});
  const kept=await must('read the saved values',manage(`/api/config${q}&include_defaults=false`));
  say('M1 write',key,'<-',JSON.stringify(value),'| answered',put.status,short(put.text),'| saved',JSON.stringify(at(kept,key)));
 }
 // M2. The memory status and the providers it finds, each provider's fields, and a choice of each.
 const status=await answer('M2 GET /api/memory',`/api/memory${q}`,undefined,4000);
 const providers=(()=>{ try { return JSON.parse(status.text).providers??[]; } catch { return []; } })();
 for(const row of providers) {
  await answer(`M2 GET /api/memory/providers/${row.name}/config`,`/api/memory/providers/${encodeURIComponent(row.name)}/config${q}`,undefined,4000);
  await answer(`M2 PUT /api/memory/provider ${row.name} (status ${row.status})`,`/api/memory/provider${q}`,{method:'PUT',body:{provider:row.name}});
 }
 await answer('M2 PUT /api/memory/provider unknown','/api/memory/provider'+q,{method:'PUT',body:{provider:'nosuch'}});
 await answer('M2 PUT /api/memory/provider built-in (empty)','/api/memory/provider'+q,{method:'PUT',body:{provider:''}});
 await answer('M2 GET /api/memory after','/api/memory'+q);
 // M3. The curator: its state, a pause and a resume, a run with the profile and one without.
 await answer('M3 GET /api/curator',`/api/curator${q}`);
 await answer('M3 PUT /api/curator/paused true',`/api/curator/paused${q}`,{method:'PUT',body:{paused:true}});
 await answer('M3 GET /api/curator paused',`/api/curator${q}`);
 await answer('M3 PUT /api/curator/paused false',`/api/curator/paused${q}`,{method:'PUT',body:{paused:false}});
 await answer('M3 PUT /api/curator/paused text',`/api/curator/paused${q}`,{method:'PUT',body:{paused:'yes'}});
 await answer('M3 POST /api/curator/run',`/api/curator/run${q}`,{method:'POST'});
 await answer('M5 POST /api/curator/run with no profile','/api/curator/run',{method:'POST'});
 await sleep(8000);
 await answer('M3 GET /api/curator after a run',`/api/curator${q}`);
 // M4. One Run saves a note; the learning graph's nodes then carry their time.
 const before=Math.floor(Date.now()/1000);
 const run=await startRun(profile,'CALL memory {"action":"add","target":"memory","content":"The brand writes in short sentences."}\nREPLY saved');
 const done=await waitRun(profile,run.run_id);
 say('M4 the Run that saves a note:',done.status);
 const graph=await must('read the learning graph',manage(`/api/learning/graph${q}`));
 for(const node of graph.nodes??[]) say('M4 node',node.kind,node.createdBy,'timestamp',node.timestamp,node.timestamp?`(${node.timestamp-before} s after the Run began)`:'',short(node.id));
 say('M4 stats',JSON.stringify(graph.stats));
 say('engine',engine.image);
});
