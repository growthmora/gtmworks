// The settings description probe of #1211 (spec #1126, vault decision 0099), on the pinned Engine: the fields the
// Engine's description of a profile's settings gives (type, choices, category, description, the category order), whether
// it differs from one profile to another, and how long it takes to arrive. Nothing is written but two profiles and one
// setting of one of them; no Run is started.
import {main,makeProfile,manage,must,fail,percentile,timed,ms} from '../engine-stack/engine.mjs';

const first='ag-0000000000000000000000000012110';
const second='ag-0000000000000000000000000012111';
const say=(...parts)=>console.log('settings-schema:',...parts);
const q=profile=>`?profile=${encodeURIComponent(profile)}`;
const schemaOf=profile=>must(`read the settings description of ${profile}`,manage(`/api/config/schema${q(profile)}`));
const count=(list,of)=>{ const out={}; for(const each of list) { const key=of(each); out[key]=(out[key]||0)+1; } return out; };
const same=(one,other)=>JSON.stringify(one)===JSON.stringify(other);

await main(async()=>{
 await makeProfile(first);
 await makeProfile(second);

 // S1. The fields the description gives.
 const read=await schemaOf(first);
 say('the description\'s top-level keys:',Object.keys(read).join(' '));
 const fields=read.fields;
 if(!fields||typeof fields!=='object'||Array.isArray(fields)) fail('the description has fields','none');
 const entries=Object.entries(fields);
 say('it describes',entries.length,'settings');
 say('their types:',JSON.stringify(count(entries,([,field])=>String(field.type))));
 say('the keys a field carries:',JSON.stringify(count(entries.flatMap(([,field])=>Object.keys(field)),key=>key)));
 const missing=['type','description','category'].filter(name=>entries.some(([,field])=>!(name in field)));
 if(missing.length) say('fields some settings lack:',missing.join(' '));
 const selects=entries.filter(([,field])=>field.type==='select');
 const withOptions=selects.filter(([,field])=>Array.isArray(field.options));
 say(`${withOptions.length} of ${selects.length} select settings carry options`);
 if(entries.some(([,field])=>field.type!=='select'&&'options' in field)) say('some non-select settings carry options too');
 for(const type of Object.keys(count(entries,([,field])=>String(field.type)))) {
  const [key,field]=entries.find(([,each])=>String(each.type)===type);
  say(' e.g.',type,key,JSON.stringify({...field,options:Array.isArray(field.options)?`${field.options.length} options`:undefined}));
 }

 // S2. The category order.
 const categories=[...new Set(entries.map(([,field])=>field.category))];
 const order=read.category_order;
 say('category_order:',Array.isArray(order)?order.join(' '):JSON.stringify(order));
 say('categories in field order:',categories.join(' '));
 if(Array.isArray(order)) {
  const unordered=categories.filter(name=>!order.includes(name));
  say('categories the order does not name:',unordered.join(' ')||'none');
  say('names in the order no field has:',order.filter(name=>!categories.includes(name)).join(' ')||'none');
  // The Engine's own rule (config_env.py _CATEGORY_ORDER; web/src/pages/ConfigPage.tsx): the named ones in that order,
  // then the rest alphabetically.
  say('the tabs, as the Engine\'s dashboard orders them:',[...order.filter(name=>categories.includes(name)),...unordered.sort()].join(' '));
 }

 // S3. Whether it differs from one profile to another: two fresh profiles, then one with a setting of its own.
 const other=await schemaOf(second);
 say('two fresh profiles get the same description:',same(read,other));
 await must('write one setting',manage(`/api/config${q(first)}`,{method:'PUT',body:{config:{display:{personality:'probe'}}}}));
 const after=await schemaOf(first);
 say('after one profile saved a setting, the two still match:',same(after,other));
 const root=await must('read the root profile\'s description',manage('/api/config/schema'));
 say('the root profile\'s (no profile named) matches too:',same(root,other));
 const values=await must('read the values',manage(`/api/config${q(first)}`));
 const valueAt=key=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,values);
 const valueTypes=count(entries,([key])=>{ const value=valueAt(key); return Array.isArray(value)?'list':value===null?'null':typeof value; });
 say('the values the read gives for the described keys:',JSON.stringify(valueTypes));
 say('the profile\'s own value reads back:',valueAt('display.personality'));
 const lists=entries.filter(([key])=>Array.isArray(valueAt(key))).map(([key,field])=>`${key}:${field.type}`);
 const groups=entries.filter(([key])=>{ const value=valueAt(key); return value&&typeof value==='object'&&!Array.isArray(value); }).map(([key,field])=>`${key}:${field.type}`);
 say('settings whose value is a list:',lists.length,lists.slice(0,12).join(' '));
 say('settings whose value is a group:',groups.length,groups.slice(0,12).join(' '));
 const unset=entries.filter(([key])=>valueAt(key)===undefined).map(([key])=>key);
 say('described settings the read has no value for:',unset.join(' ')||'none');
 // The settings gtmworks already draws on its own screens (lib/engine-settings.mjs), and the keys the managed
 // configuration holds for every Agent (scripts/engine-managed.yml): whether the description names each.
 const drawn=['model','agent.reasoning_effort','memory.write_approval','skills.write_approval','tts.speed','tts.provider','display.personality','timezone','memory.memory_enabled','memory.memory_char_limit'];
 say('of the settings gtmworks draws, the description names:',drawn.filter(key=>key in fields).join(' '),'; and not:',drawn.filter(key=>!(key in fields)).join(' ')||'none');
 const managed=['terminal.backend','terminal.ssh_host','platform_toolsets','approvals.unattended_mode','approvals.single_query_mode','bot_desktop.auto_start','skills.auto_load','agent.disabled_toolsets','plugins.enabled','plugins.disabled'];
 say('of the managed keys, the description names:',managed.map(key=>key in fields?`${key}:${fields[key].type}=${JSON.stringify(valueAt(key))}`:null).filter(Boolean).join(' '),'; and not:',managed.filter(key=>!(key in fields)).join(' ')||'none');

 // S4. How long it takes to arrive.
 const times=[];
 for(let each=0;each<20;each++) times.push((await timed(()=>schemaOf(second))).seconds);
 const both=[];
 for(let each=0;each<10;each++) both.push((await timed(()=>Promise.all([schemaOf(second),manage(`/api/config${q(second)}`)]))).seconds);
 say('the description arrives in',`median ${ms(percentile(times,50))}, p95 ${ms(percentile(times,95))}, max ${ms(Math.max(...times))}`,
  '; with the values beside it',`median ${ms(percentile(both,50))}, max ${ms(Math.max(...both))}`);
});
