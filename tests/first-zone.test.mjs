import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServing } from './engine-records.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { appUrl } from '../lib/app-origin.mjs';
import { keepCompanyProfiles } from '../lib/company-profiles.mjs';
import * as input from '../lib/first-run-input.mjs';
import * as answer from '../lib/first-run-answer.mjs';
import { giveFirstZones, holdFirstZone } from '../lib/first-zone.mjs';
import * as i18n from '../lib/i18n.mjs';
import * as ownerLink from '../lib/owner-link.mjs';
import * as password from '../lib/password.mjs';
import * as requestBody from '../lib/request-body.mjs';
import { browserZone, knownZone } from '../lib/time-zone.mjs';

// #4341: a Company made in a browser has that browser's time zone on its main Agent's profile from the start. The real
// making routes and the worker's own passes over the Hermes wire fake; the database is one Company's row.
const require=createRequire(import.meta.url);
const { NextRequest }=require('next/server');
const company='10000000-0000-4000-8000-000000004341', profile=companyProfile(company);
const fake=await engineServing(company);
after(()=>fake.close());
fake.settings.configSchema={fields:{timezone:{type:'select',options:['Africa/Cairo','America/New_York']}},category_order:[]};

function database() {
 const row={id:company,slug:'made',first_zone:null}, made={company_id:company,profile,made:false,space_made:false,attach:false};
 const db={row,
  auth:{admin:{createUser:async()=>({data:{user:{id:'person'}},error:null})}},
  rpc:async name=>{
   if(name==='complete_setup'||name==='claim_company_owner_link') return {data:'made',error:null};
   if(name==='company_profile_make_work') return {data:made.made?[]:[{...made}],error:null};
   if(name==='record_shared_space') made.space_made=true;
   if(name==='record_company_profile_made') made.made=true;
   return {data:null,error:null};
  },
  from:table=>table==='company_owner_links'?{select:()=>({eq:()=>({maybeSingle:async()=>({data:{company_name:'Made',claimed_at:null},error:null})})})}:{
   update:change=>({eq:async(column,value)=>{ assert.equal(row[column],value); Object.assign(row,change); return {error:null}; }}),
   select:()=>({not:async()=>({data:row.first_zone===null?[]:[structuredClone(row)],error:null})}),
  }};
 return db;
}
async function make(kind,db,timezone) {
 const {outputText}=ts.transpileModule(readFileSync(`app/${kind}/submit/route.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext}});
 const imports={'@/lib/first-run':{setupIsOpen:async()=>true,setupAdmin:()=>db},'@/lib/first-run-input.mjs':input,'@/lib/password.mjs':password,'@/lib/i18n.mjs':i18n,'@/lib/first-zone.mjs':{holdFirstZone},
  '@/lib/supabase':{supabase:async()=>({auth:{signInWithPassword:async()=>({error:null})}})},'@/lib/diagnostics.mjs':{logActionFailure:(action,error)=>assert.fail(`${action}: ${error.message}`)},
  '@/lib/app-origin.mjs':{appUrl},'@/lib/setup-code.mjs':{setupCodeMatches:()=>true},'@/lib/owner-link.mjs':ownerLink,'@/lib/request-body.mjs':requestBody,'@/app/join/link-refusal':{},'@/lib/first-run-answer.mjs':answer};
 const exports={}; runInNewContext(outputText,{exports,require:name=>imports[name]??require(name),URL,Error,process});
 const body=new URLSearchParams({name:'Owner',email:'owner@example.test',company:'Made',code:'a'.repeat(64),password:'long-enough-1',confirm:'long-enough-1',...(timezone===undefined?{}:{timezone})});
 assert.equal((await exports.POST(new NextRequest(`http://app.test/${kind}/submit`,{method:'POST',body}))).status,303);
}
/** What the main profile's own config names, after the worker's passes. */
async function given(db) {
 fake.settings.profiles.delete(profile);
 await giveFirstZones(db); assert.equal(fake.settings.profiles.has(profile),false,'nothing is given before the profile is made');
 await keepCompanyProfiles(db); await giveFirstZones(db); await giveFirstZones(db);
 return fake.settings.profiles.get(profile).config.timezone;
}

for(const kind of ['first-run','first-owner']) test(`${kind}: a Company made from a browser in Africa/Cairo has that zone in its main profile, and gtmworks keeps none`,async()=>{
 const db=database();
 await make(kind,db,'Africa/Cairo');
 assert.equal(db.row.first_zone,'Africa/Cairo','held until the worker has made the profile');
 assert.equal(await given(db),'Africa/Cairo');
 assert.equal(db.row.first_zone,null);
});

test('a browser that names no zone, or one nobody knows, makes the Company all the same',async()=>{
 for(const zone of [undefined,'','Mars/Olympus_Mons','x'.repeat(300)]) {
  const db=database(); await make('first-run',db,zone);
  assert.equal(db.row.first_zone,null); assert.equal(await given(db),undefined,String(zone));
 }
});

test('a zone the Engine does not list is left out, and one set meanwhile stays',async()=>{
 const unlisted=database(); await make('first-run',unlisted,'Europe/London');
 assert.equal(await given(unlisted),undefined); assert.equal(unlisted.row.first_zone,null);
 const db=database(); await make('first-run',db,'Africa/Cairo');
 fake.settings.profiles.delete(profile); await keepCompanyProfiles(db);
 fake.settings.profiles.get(profile).config.timezone='America/New_York';
 await giveFirstZones(db);
 assert.deepEqual([fake.settings.profiles.get(profile).config.timezone,db.row.first_zone],['America/New_York',null]);
});

test('a zone the Engine did not keep is given again on the next pass',async()=>{
 const db=database(); await make('first-run',db,'Africa/Cairo');
 fake.settings.profiles.delete(profile); await keepCompanyProfiles(db);
 fake.settings.staleConfig=true;
 try { await giveFirstZones(db); await giveFirstZones(db); assert.equal(db.row.first_zone,'Africa/Cairo'); } finally { fake.settings.staleConfig=false; }
 await giveFirstZones(db); await giveFirstZones(db);
 assert.deepEqual([fake.settings.profiles.get(profile).config.timezone,db.row.first_zone],['Africa/Cairo',null]);
});

test('a zone a browser still calls by its old name is said by the one the Engine knows',t=>{
 const said=zone=>{ t.mock.method(Intl,'DateTimeFormat',()=>({resolvedOptions:()=>({timeZone:zone})})); try { return browserZone(); } finally { t.mock.restoreAll(); } };
 assert.deepEqual(['Asia/Calcutta','Europe/Kiev','Africa/Cairo',undefined].map(said),['Asia/Kolkata','Europe/Kyiv','Africa/Cairo',null]);
 assert.deepEqual(['Asia/Kolkata','Europe/Kyiv','Africa/Cairo','UTC','../x',7,null].map(knownZone),['Asia/Kolkata','Europe/Kyiv','Africa/Cairo','UTC',undefined,undefined,undefined]);
});
