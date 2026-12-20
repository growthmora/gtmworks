// The tools and safety probe of #3707 (slice 4), on the pinned Engine: what the routes behind an Agent's "When it asks
// first" and "Safety and network" and Settings › Tools' "Web search uses" answer for one profile. T1 the approval policy
// keys (approvals.mode, deny, cron_mode, denial_breaker_threshold), described, read fresh and written as gtmworks writes
// one, lists included; T2 the safety keys (security.redact_secrets, security.website_blocklist.*); T3 the web backend
// picker (GET /api/tools/toolsets/web/config, PUT .../provider with capability search) and what a search then resolves
// to; T4 the egress status read. Nothing is written but one profile's settings.
import {main,makeProfile,manage,must,engine} from '../engine-stack/engine.mjs';

const profile='ag-0000000000000000000000000037074';
const say=(...parts)=>console.log('tools-safety:',...parts);
const q=`?profile=${encodeURIComponent(profile)}`;
const at=(object,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,object);
const bodyOf=(key,value)=>{ const out={}; let into=out; const parts=key.split('.'); parts.forEach((part,index)=>{ if(index===parts.length-1) into[part]=value; else into=into[part]={}; }); return out; };
const short=(text,most=400)=>String(text).replace(/\s+/g,' ').slice(0,most);
const answer=async(label,path,options,most)=>{ const got=await manage(path,options); say(label,got.status,short(got.text,most)); return got; };

await main(async()=>{
 await makeProfile(profile);
 // T1 and T2. Each key: what the schema says, what a fresh profile reads, and a write of it read back.
 const {fields}=await must('read the settings description',manage(`/api/config/schema${q}`));
 const writes=[['T1','approvals.mode','manual'],['T1','approvals.deny',['rm -rf *','git push --force*']],['T1','approvals.cron_mode','approve'],
  ['T1','approvals.denial_breaker_threshold',0],['T2','security.redact_secrets',false],['T2','security.website_blocklist.domains',['example.com','*.onion']],
  ['T2','security.website_blocklist.enabled',true]];
 const merged=await must('read the values',manage(`/api/config${q}`));
 for(const [part,key] of writes) say(part,'described',key,JSON.stringify(fields[key]??null),'| a fresh profile reads',JSON.stringify(at(merged,key)));
 for(const [part,key] of [['T1','approvals.unattended_mode'],['T1','approvals.single_query_mode']]) say(part,'the managed configuration holds',key,JSON.stringify(at(merged,key)));
 for(const [part,key,value] of writes) {
  const put=await manage(`/api/config${q}`,{method:'PUT',body:{config:bodyOf(key,value)}});
  const kept=await must('read the saved values',manage(`/api/config${q}&include_defaults=false`));
  say(part,'write',key,'<-',JSON.stringify(value),'| answered',put.status,short(put.text),'| saved',JSON.stringify(at(kept,key)));
 }
 // T3. The web backend picker: its rows, a pick of a ready search row, a pick of a row that cannot search, and the read back.
 const config=await answer('T3 GET /api/tools/toolsets/web/config',`/api/tools/toolsets/web/config${q}`,undefined,600);
 const read=config.json??{};
 for(const row of read.providers??[]) say('T3 row',JSON.stringify({name:row.name,web_backend:row.web_backend,capabilities:row.capabilities,status:row.status,requires_nous_auth:row.requires_nous_auth}));
 say('T3 resolves to',JSON.stringify({active_search_backend:read.active_search_backend,search_via_nous:read.search_via_nous}));
 const ready=(read.providers??[]).filter(row=>row.status==='ready'&&row.capabilities?.includes('search')&&row.web_backend!==read.active_search_backend&&!row.requires_nous_auth);
 if(ready[0]) await answer(`T3 PUT provider ${ready[0].name} capability search`,`/api/tools/toolsets/web/provider${q}`,{method:'PUT',body:{provider:ready[0].name,capability:'search'}});
 const cannot=(read.providers??[]).find(row=>!row.capabilities?.includes('search'));
 if(cannot) await answer(`T3 PUT provider ${cannot.name} capability search (it cannot search)`,`/api/tools/toolsets/web/provider${q}`,{method:'PUT',body:{provider:cannot.name,capability:'search'}});
 const back=await must('read the picker again',manage(`/api/tools/toolsets/web/config${q}`));
 const kept=await must('read the saved values',manage(`/api/config${q}&include_defaults=false`));
 say('T3 after the pick',JSON.stringify({active_search_backend:back.active_search_backend,saved:at(kept,'web')}));
 // T4. The egress status, the only egress route.
 await answer('T4 GET /api/egress/status',`/api/egress/status${q}`,undefined,800);
 say('engine',engine.image);
});
