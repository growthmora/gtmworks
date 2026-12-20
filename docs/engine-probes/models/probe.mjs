// The Models probe of #3707 (slice 5), on the pinned Engine: what the routes behind an Agent's "Personality and context",
// Settings › Tools' "Videos are made with", Settings › Models' "Mixture of Agents" and the Providers' limits answer for one
// profile. M1 the Engine's built-in personality names; M2 the personality and context keys, described, read fresh and
// written as gtmworks writes one; M3 the video backend picker (GET /api/tools/toolsets/video_gen/config, PUT .../provider)
// before and after a test key; M4 the Mixture of Agents route (GET/PUT /api/model/moa), an incomplete preset included;
// M5 the model list's limit and usage fields; M6 the sub-agent backends; M7 the local model runtime's status. The test key
// reaches no vendor: the stack has no route out.
import { execFileSync } from 'node:child_process';
import {main,makeProfile,manage,must,engine} from '../engine-stack/engine.mjs';

const profile='ag-0000000000000000000000000037075';
const say=(...parts)=>console.log('models:',...parts);
const q=`?profile=${encodeURIComponent(profile)}`;
const at=(object,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,object);
const bodyOf=(key,value)=>{ const out={}; let into=out; const parts=key.split('.'); parts.forEach((part,index)=>{ if(index===parts.length-1) into[part]=value; else into=into[part]={}; }); return out; };
const short=(text,most=400)=>String(text).replace(/\s+/g,' ').slice(0,most);
const answer=async(label,path,options,most)=>{ const got=await manage(path,options); say(label,got.status,short(got.text,most)); return got; };

await main(async()=>{
 await makeProfile(profile);
 // M1. The names `display.personality` takes, as the image's own module lists them.
 const names=execFileSync('docker',['exec',engine.container,'sh','-c',
  'cd /opt/hermes && python3 -c "from hermes_cli.personality import BUILTIN_PERSONALITIES as B, NEUTRAL_PERSONALITY_NAMES as N; print(list(B)); print(sorted(N))"'],{encoding:'utf8'});
 say('M1 built-in and neutral names',short(names));
 // M2. Each key: what the schema says, what a fresh profile reads, and a write of it read back.
 const {fields}=await must('read the settings description',manage(`/api/config/schema${q}`));
 const writes=[['display.personality','concise'],['timezone','Africa/Cairo'],['compression.enabled',false],['compression.threshold',0.85],
  ['prompt_caching.cache_ttl','1h'],['tool_output.max_bytes',20000],['tool_loop_guardrails.hard_stop_enabled',true]];
 const merged=await must('read the values',manage(`/api/config${q}`));
 for(const [key] of writes) say('M2 described',key,short(JSON.stringify({...(fields[key]??{}),options:fields[key]?.options?`${fields[key].options.length} options`:undefined})),'| a fresh profile reads',JSON.stringify(at(merged,key)));
 for(const [key,value] of writes) {
  const put=await manage(`/api/config${q}`,{method:'PUT',body:{config:bodyOf(key,value)}});
  const kept=await must('read the saved values',manage(`/api/config${q}&include_defaults=false`));
  say('M2 write',key,'<-',JSON.stringify(value),'| answered',put.status,short(put.text,120),'| saved',JSON.stringify(at(kept,key)));
 }
 // M3. The video backend picker: its rows on a fresh profile, a pick before and after a test key, and the read back.
 const rows=async label=>{ const got=await answer(`M3 ${label} GET video_gen/config`,`/api/tools/toolsets/video_gen/config${q}`,undefined,160);
  for(const row of got.json?.providers??[]) say('M3 row',JSON.stringify({name:row.name,status:row.status,env:(row.env_vars??[]).map(each=>`${each.key}:${each.is_set}`),post_setup:row.post_setup,requires_nous_auth:row.requires_nous_auth,managed_nous_feature:row.managed_nous_feature,is_active:row.is_active}));
  say('M3 active_provider',JSON.stringify(got.json?.active_provider)); return got.json??{}; };
 const fresh=await rows('fresh');
 const fal=(fresh.providers??[]).find(row=>(row.env_vars??[]).some(each=>each.key==='FAL_KEY'));
 if(fal) await answer(`M3 PUT provider ${fal.name} with no key`,`/api/tools/toolsets/video_gen/provider${q}`,{method:'PUT',body:{provider:fal.name}});
 await must('give the profile a test FAL key',manage(`/api/env${q}`,{method:'PUT',body:{key:'FAL_KEY',value:'probe-not-a-key'}}));
 const keyed=await rows('with a test FAL_KEY');
 const ready=(keyed.providers??[]).find(row=>row.status==='ready'&&!row.requires_nous_auth&&!row.managed_nous_feature);
 if(ready) await answer(`M3 PUT provider ${ready.name}`,`/api/tools/toolsets/video_gen/provider${q}`,{method:'PUT',body:{provider:ready.name}},300);
 await answer('M3 PUT provider of no row','/api/tools/toolsets/video_gen/provider'+q,{method:'PUT',body:{provider:'No such backend'}});
 await rows('after the pick');
 const keptVideo=await must('read the saved values',manage(`/api/config${q}&include_defaults=false`));
 say('M3 saved video_gen',JSON.stringify(keptVideo.video_gen??null));
 if(ready) await answer(`M3 GET video_gen/models for ${ready.name}`,`/api/tools/toolsets/video_gen/models${q}&provider=${encodeURIComponent(ready.name)}`,undefined,500);
 // M4. Mixture of Agents: the preset a fresh profile reads, a full preset saved and read back, and an incomplete one.
 const moa=await answer('M4 GET /api/model/moa',`/api/model/moa${q}`,undefined,900);
 const preset={reference_models:[{provider:'openrouter',model:'openai/gpt-5.5',enabled:true},{provider:'openrouter',model:'google/gemini-3-pro',enabled:true}],
  aggregator:{provider:'openrouter',model:'anthropic/claude-opus-4.8'},enabled:true};
 await answer('M4 PUT a full preset',`/api/model/moa${q}`,{method:'PUT',body:{default_preset:'default',active_preset:'',presets:{default:preset}}},900);
 await answer('M4 PUT a preset with no aggregator',`/api/model/moa${q}`,{method:'PUT',body:{default_preset:'default',active_preset:'',presets:{default:{reference_models:preset.reference_models,enabled:true}}}},500);
 await answer('M4 PUT a preset with one adviser',`/api/model/moa${q}`,{method:'PUT',body:{default_preset:'default',active_preset:'',presets:{default:{...preset,reference_models:preset.reference_models.slice(0,1)}}}},500);
 await answer('M4 GET /api/model/moa again',`/api/model/moa${q}`,undefined,900);
 const keptMoa=await must('read the saved values',manage(`/api/config${q}&include_defaults=false`));
 say('M4 saved moa',short(JSON.stringify(keptMoa.moa??null),600),'| privacy_filter before',JSON.stringify(moa.json?.privacy_filter));
 // M5. The model list's rows: which carry a limit or usage, and their shape.
 const options=await must('read the model list',manage(`/api/model/options${q}`));
 const listed=Array.isArray(options)?options:options.providers??options.rows??[];
 say('M5 model list keys',JSON.stringify(Object.keys(options)),'| rows',listed.length);
 for(const row of listed.slice(0,40)) say('M5 row',JSON.stringify({slug:row.slug,authenticated:row.authenticated,limit:row.limit??null,usage:row.usage??null}).slice(0,300));
 // M6. The sub-agent backends the image ships.
 await answer('M6 GET /api/delegation/routing',`/api/delegation/routing${q}`,undefined,900);
 // M7. The local model runtime.
 await answer('M7 GET /api/local-models/status',`/api/local-models/status${q}`,undefined,600);
 say('engine',engine.image);
});
