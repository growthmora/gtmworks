import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { roleAtLeast } from '../lib/member-roles.mjs';

// #3155: Delete account's last-Administrator refusal names the Company that blocks it, including one that was added
// while the deletion waited. Since #3127 a Company add naming the person takes the person's lock, so a deletion that
// waited on it is refused for it; the route read the person's Companies before that call, so the refusal reads them
// again after the rollback and names the sole-Administrator Companies from that read.
const person='c3155000-0000-4000-8000-000000000001';
const alpha={id:'c3155000-0000-4000-8000-000000000011',slug:'alpha',name:'Alpha'};
const beta={id:'c3155000-0000-4000-8000-000000000012',slug:'beta',name:'Beta'};
const require=createRequire(import.meta.url);
// Execute the real route with only its I/O replaced; no server and no database (as agent-files.test.mjs does).
function load(file,imports) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process});
 return exports;
}

// The person's Companies as their session reads them. `companyAddedWhileWaiting` is the Company add of create_company_with_owner
// committing while delete_my_account waits on the person's lock: it is there after the rollback, not in the earlier read.
function database({companyAddedWhileWaiting=false,deletes=false,photo=null}={}) {
 const rows=[{company_id:alpha.id,role:'owner',companies:{slug:alpha.slug,name:alpha.name}}];
 const reads=[];
 let signOuts=0;
 const calls=[]; const removed=[];
 const chain=()=>{
  const at={head:false,filters:[],
   select:(columns,options={})=>{at.head=Boolean(options.head);return at;},
   eq:(column,value)=>{at.filters.push([column,value]);return at;},
   is:(column,value)=>{at.filters.push([column,value]);return at;},
   then:(done)=>{
    if(at.head) {
     const company=at.filters.find(([column])=>column==='company_id')?.[1];
     return done({count:rows.filter(row=>row.company_id===company&&row.role==='owner').length,error:null});
    }
    reads.push(rows.map(row=>({...row})));
    return done({data:rows.map(row=>({...row})),error:null});
   }};
  return at;
 };
 const db={auth:{getUser:async()=>({data:{user:{id:person,email:'owner@example.test'}}}),signOut:async()=>{signOuts++;return {error:null};}},
  from:()=>chain(),
  storage:{from:bucket=>({remove:async paths=>{removed.push([bucket,...paths]);return {error:null};}})},
  rpc:async(name,args)=>{
   calls.push([name,args]);
   if(name==='set_photo') { const before=photo; photo=args.chosen_photo; return {data:before,error:null}; }
   assert.equal(name,'delete_my_account');
   if(deletes) return {error:null};
   if(companyAddedWhileWaiting) rows.push({company_id:beta.id,role:'owner',companies:{slug:beta.slug,name:beta.name}});
   return {error:{message:'last owner cannot be removed or demoted'}};
  }};
 return {db,reads,calls,removed,signOuts:()=>signOuts};
}

function deleteAccount(options={}) {
 const {NextRequest}=require('next/server');
 const given=database(options);
 const route=load('app/api/account/route.ts',{
  '@/lib/supabase':{supabase:async()=>given.db},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/route-permissions.mjs':{routePermission:async()=>'allowed'},
  '@/lib/owner-marks.mjs':{markProfiles:async()=>null,forgetOwnerMarks:async()=>({state:'forgotten'})},
  '@/lib/diagnostics.mjs':{logActionFailure:()=>{}},
  '@/lib/member-roles.mjs':{roleAtLeast},
 }).DELETE;
 return {given,response:route(new NextRequest('http://app.test/api/account',{method:'DELETE'}))};
}

test('the last-Administrator refusal names a Company added while the deletion waited on the person\'s lock', async () => {
 const {given,response}=deleteAccount({companyAddedWhileWaiting:true});
 const answer=await response;
 assert.equal(answer.status,409);
 assert.deepEqual(await answer.json(),{error:'lastOwner',companies:[alpha.name,beta.name]});
 assert.equal(given.reads.length,2,'the Companies are read again after the refusal');
 assert.deepEqual(given.reads[0].map(row=>row.company_id),[alpha.id],'the Company was not in the read before the call');
 assert.deepEqual(given.reads[1].map(row=>row.company_id).sort(),[alpha.id,beta.id].sort());
 assert.equal(given.signOuts(),0,'a refusal leaves the account open');
});

// #3418: a deleted account lets its photo go, as it does its username and bio: once the account is closed no Company draws
// it, and its file leaves the bucket. A refused deletion keeps it.
test('a deleted account\'s photo is let go and its file removed; a refused one keeps it', async () => {
 const photo=`${person}/${'a'.repeat(32)}.png`;
 const {given,response}=deleteAccount({deletes:true,photo});
 const answer=await response;
 assert.equal(answer.status,200);
 assert.deepEqual(given.calls.map(([name])=>name),['delete_my_account','set_photo'],'the photo goes after the account is closed');
 assert.equal(JSON.stringify(given.calls[1][1]),'{"chosen_photo":null}');
 assert.deepEqual(given.removed,[['profile-photos',photo]]);
 const refused=deleteAccount({photo});
 assert.equal((await refused.response).status,409);
 assert.deepEqual(refused.given.calls.map(([name])=>name),['delete_my_account']);
 assert.deepEqual(refused.given.removed,[]);
});
