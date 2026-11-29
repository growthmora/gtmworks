// CI runs this on stdin inside /app in the installed web container (scripts/ci-install-lib.sh engine_node), against the
// first Engine of the install, after an update (#1056, spec #1054). It checks the update's first start, once: no Agent's
// instructions hold the section gtmworks kept, the text a person wrote is unchanged (EXPECTED_SOUL_B64, when the install
// proof staged one), no profile holds its own copy of the plugin or a line enabling it, and the Engine offers this
// release's mounted plugin to the main Agent. Each is waited for, since the worker's first start runs beside these
// checks. It prints names and states only, never a key.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
const {companyProfile,isAgentProfile}=await import(`${process.cwd()}/lib/agent-toolsets.mjs`);
const {engineOf}=await import(`${process.cwd()}/lib/company-engine.mjs`);
const {readProfilePlugin,readOfferedPlugin}=await import(`${process.cwd()}/lib/engine/plugin.mjs`);

const service=createClient('http://gateway:8080',process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const {data:owned,error}=await service.from('members').select('company_id').eq('role','owner').is('removed_at',null);
assert.equal(error,null,JSON.stringify(error));
let company=null, record=null;
for(const one of [...new Set(owned.map(row=>row.company_id))].sort()) {
 const found=await engineOf(one,service);
 if(found?.address===process.env.HERMES_ADDRESS) { company=companyProfile(one); record=found; break; }
}
assert.ok(company&&record,'a Company runs on the first Engine');
const connection={address:record.address,managementAddress:process.env.HERMES_MANAGEMENT_ADDRESS,key:record.key,profile:company};
const headers={Authorization:`Bearer ${record.key}`,'Content-Type':'application/json'};
const manage=path=>fetch(`${connection.managementAddress}${path}`,{headers});
const until=async(what,read)=>{ for(let left=240;left>0;left--){ const found=await read(); if(found) return found; await new Promise(resolve=>setTimeout(resolve,1000)); } assert.fail(`${what} within 240 s`); };
const listed=(await (await manage('/api/profiles')).json()).profiles.map(one=>one.name).filter(name=>name===company||isAgentProfile(name));
assert.ok(listed.includes(company),`${company} is one of the Engine's profiles`);
const cleanOf=async name=>{
 const at={...connection,profile:name};
 const copy=(await readProfilePlugin(at)).state;
 const raw=await (await manage(`/api/config?profile=${encodeURIComponent(name)}&include_defaults=false`)).json();
 const soul=await (await manage(`/api/profiles/${encodeURIComponent(name)}/soul`)).json();
 return {copy,enabled:Array.isArray(raw?.plugins?.enabled)&&raw.plugins.enabled.includes('gtmworks'),
  disabled:Array.isArray(raw?.plugins?.disabled)&&raw.plugins.disabled.includes('gtmworks'),section:String(soul?.content??'').includes('<!-- gtmworks:rules -->'),
  soul:String(soul?.content??'')};
};
for(const name of listed) {
 const clean=await until(`${name} holds nothing of an older plugin`,async()=>{
  const state=await cleanOf(name);
  return state.copy==='absent'&&!state.enabled&&!state.disabled&&!state.section?state:null;
 });
 if(name===company&&process.env.EXPECTED_SOUL_B64) {
  assert.equal(clean.soul,Buffer.from(process.env.EXPECTED_SOUL_B64,'base64').toString('utf8'),'the text a person wrote is unchanged, byte for byte');
 }
}
await until('the Engine offers this release\'s mounted plugin to the main Agent',async()=>(await readOfferedPlugin(connection)).current===true);
console.log(`first start after the update: ${listed.length} profiles with no copy, no line and no section, and this release's plugin loaded`);
