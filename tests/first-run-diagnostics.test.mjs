import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { firstRunInput } from '../lib/first-run-input.mjs';
import { logActionFailure } from '../lib/diagnostics.mjs';
import { appUrl } from '../lib/app-origin.mjs';
import { holdFirstZone } from '../lib/first-zone.mjs';
import { generateSetupCode, setupCodeMatches } from '../lib/setup-code.mjs';
import * as i18n from '../lib/i18n.mjs';
import { authTrouble, typedFragment } from '../lib/first-run-answer.mjs';

const require=createRequire(import.meta.url);
// Execute the real route and hook with only their I/O replaced; no server or database.
function load(file,imports,globals={}) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext}});
 runInNewContext(outputText,{exports,require:name=>imports[name] ?? require(name),URL,Error,process,...globals});
 return exports;
}

test('first-run refusals log distinct causes and retain their responses and account cleanup',async t=>{
 const code=generateSetupCode();
 process.env.SETUP_CODE=code;
 const marker='marker-password-41';
 const input={name:'Owner',email:'owner@example.test',company:'Company',code,password:marker,confirm:marker};
 const authError={name:'AuthApiError',code:'email_exists',status:422,message:'User owner@example.test already exists',email:input.email};
 const sqlError={code:'23503',message:'Foreign key violation',details:input.email};
 for(const scenario of [
  {name:'closed at start',open:[false],actions:['first_run_setup_closed'],status:404},
  {name:'invalid input',input:{...input,name:''},actions:['first_run_invalid_input'],status:303},
  // Only the link the installer printed opens setup (issue #50): nothing is created without its code.
  {name:'no setup code',input:{...input,code:undefined},actions:['first_run_wrong_code'],status:403},
  {name:'wrong setup code',input:{...input,code:generateSetupCode()},actions:['first_run_wrong_code'],status:403},
  {name:'closed before the code is checked',input:{...input,code:'guess'},open:[false],actions:['first_run_setup_closed'],status:404},
  {name:'Auth refuses what was typed',authError:{...authError,code:'validation_failed'},actions:['first_run_createUser'],status:303,location:'/first-run?invalid=1'},
  // The auth service's own trouble never asks a person to check their name and email.
  {name:'Auth does not answer',authError:{...authError,code:'unexpected_failure',status:502},actions:['first_run_createUser'],status:303,location:'/first-run?invalid=failed'},
  // An account left by a press the server stopped in the middle of is carried on with, on the password typed now.
  {name:'an account an earlier press left',authError,leftOver:'Owner@example.test',actions:['first_run_createUser'],status:303,location:'/c/company-slug/chats',taken:1},
  // Another press that finished setup with it meanwhile keeps its account and its password.
  {name:'a left account whose setup closed meanwhile',authError,leftOver:'owner@example.test',sqlError,open:[true,true,false],actions:['first_run_createUser','complete_setup'],status:404},
  {name:'Auth returned no user',noUser:true,actions:['first_run_createUser'],status:303},
  {name:'setup closed after Auth error',authError,open:[true,false],actions:['first_run_createUser','first_run_setup_closed_after_createUser'],status:404},
  {name:'setup closed by another press',sqlError,open:[true,false],actions:['complete_setup'],status:404,cleanup:1},
  {name:'RPC error',sqlError,actions:['complete_setup'],status:303,location:'/first-run?invalid=failed',cleanup:1},
  {name:'empty slug',slug:'',actions:['first_run_empty_slug'],status:303,location:'/first-run?invalid=failed',cleanup:1},
  {name:'cleanup error',sqlError,cleanupError:true,actions:['complete_setup','first_run_cleanup'],status:303,location:'/first-run?invalid=failed',cleanup:1},
  {name:'short password',input:{...input,password:'short',confirm:'short'},actions:['first_run_invalid_input'],status:303,location:'/first-run?invalid=passwordTooShort'},
  {name:'mismatched password',input:{...input,confirm:'something-else'},actions:['first_run_invalid_input'],status:303,location:'/first-run?invalid=passwordsDoNotMatch'},
  {name:'sign-in after setup fails',signInError:{name:'AuthApiError',code:'unexpected_failure',status:500,message:'Database error'},actions:['first_run_signIn'],status:303,location:'/sign-in?next=%2Fc%2Fcompany-slug%2Fchats'},
  {name:'successful setup',actions:[],status:303,location:'/c/company-slug/chats'},
 ]) await t.test(scenario.name,async()=>{
  const lines=[],open=[...(scenario.open ?? [true])];
  let deleted=0,created=0,completed=0,taken=0;
  const admin={auth:{admin:{
   createUser:async params=>{created++; assert.equal(params.password,marker); return {data:{user:scenario.authError || scenario.noUser?null:{id:'person-id'}},error:scenario.authError};},
   deleteUser:async id=>{assert.equal(id,'person-id'); deleted++; return {error:scenario.cleanupError};},
   listUsers:async()=>({data:{users:[{id:'someone-else',email:'other@example.test'},...(scenario.leftOver?[{id:'person-id',email:scenario.leftOver}]:[])]},error:null}),
   updateUserById:async(id,params)=>{taken++; assert.equal(id,'person-id'); assert.equal(params.password,marker); return {error:null};},
  }},rpc:async()=>(completed++,{data:scenario.slug ?? 'company-slug',error:scenario.sqlError})};
  const {POST}=load('app/first-run/submit/route.ts',{
   '@/lib/first-run':{setupIsOpen:async()=>open.length>1?open.shift():open[0],setupAdmin:()=>admin},
   '@/lib/first-run-input.mjs':{firstRunInput},
   '@/lib/password.mjs':await import('../lib/password.mjs'),
   // The Owner is signed in with the password just chosen: no email is sent.
   '@/lib/supabase':{supabase:async()=>({auth:{signInWithPassword:async credentials=>{assert.deepEqual({...credentials},{email:input.email,password:marker}); return {error:scenario.signInError ?? null};},signInWithOtp:()=>assert.fail('no email step')}})},
   '@/lib/diagnostics.mjs':{logActionFailure:(action,error)=>logActionFailure(action,error,{write:line=>lines.push(line)})},
   '@/lib/app-origin.mjs':{appUrl},
   '@/lib/first-zone.mjs':{holdFirstZone},
   '@/lib/setup-code.mjs':{setupCodeMatches},
   '@/lib/i18n.mjs':i18n,
   '@/lib/first-run-answer.mjs':{authTrouble,typedFragment},
   '@/app/join/link-refusal':load('app/join/link-refusal.ts',{}),
   '@/lib/request-body.mjs':await import('../lib/request-body.mjs'),
  });
  const {NextRequest}=require('next/server');
  const body=Object.fromEntries(Object.entries(scenario.input ?? input).filter(([,value])=>value!==undefined));
  const request=new NextRequest('http://127.0.0.1:3000/first-run/submit',{method:'POST',body:new URLSearchParams(body)});
  if(scenario.status===404) {
   // Never a blank page: the browser goes on to first run's own page, which says that setup is done.
   const response=await POST(request);
   assert.equal(response.status,404);
   const page=await response.text();
   assert.ok(page.includes('content="0;url=/first-run"')&&page.includes(i18n.i18n().t('setupDone')));
  }
  else if(scenario.status===403) {
   const response=await POST(request);
   assert.equal(response.status,403);
   assert.equal(await response.text(),i18n.i18n().t('setupNeedsLink'));
   assert.equal(created+completed,0,'nothing is created without the right code');
  }
  else {
   const response=await POST(request);
   assert.equal(response.status,scenario.status);
   const to=new URL(response.headers.get('location'));
   if(scenario.location) assert.equal(to.pathname+to.search,scenario.location);
   // A refusal keeps the names and email that were typed, and never the password.
   if(to.searchParams.has('invalid')) assert.deepEqual(Object.fromEntries(new URLSearchParams(to.hash.slice(1))),Object.fromEntries(['code','name','email','company'].filter(field=>body[field]).map(field=>[field,body[field]])));
  }
  const entries=lines.map(line=>JSON.parse(line));
  assert.deepEqual(entries.map(entry=>entry.action),scenario.actions);
  assert.equal(deleted,scenario.cleanup ?? 0);
  assert.equal(taken,scenario.taken ?? 0);
  assert.doesNotMatch(lines.join('\n'),/owner@example\.test/);
  assert.ok(!lines.join('\n').includes(code),'the setup code is never logged');
  assert.doesNotMatch(lines.join('\n'),new RegExp(marker));
  if(scenario.authError) {
   assert.equal(entries[0].code,scenario.authError.code);
   assert.equal(entries[0].status,scenario.authError.status);
   assert.equal(entries[0].message,'User [redacted] already exists');
  }
  if(scenario.sqlError) assert.equal(entries.find(entry=>entry.action==='complete_setup').code,sqlError.code);
 });
});

test('failed first-run tests print only the last 40 matching server lines; passing tests and missing logs stay quiet',async()=>{
 let afterEach,reads=0,missing=false;
 const output=[];
 const playwright=Object.assign(()=>{},{beforeEach:()=>{},afterAll:()=>{},afterEach:hook=>{afterEach=hook;}});
 const log=Array.from({length:45},(_,i)=>`complete_setup failure ${i}\r\nunrelated line`).join('\r\n');
 load('tests/first-run.spec.ts',{
  './offline-browser':{test:playwright},
  'node:fs/promises':{readFile:async path=>{
   reads++;
   assert.equal(path,`${process.cwd()}/playwright-report/server.log`);
   if(missing) throw Object.assign(new Error('Missing'),{code:'ENOENT'});
   return log;
  }},
  'node:path':require('node:path'),
  '../scripts/first-run-db.mjs':{},
  './sign-in':{},
  './dialog-exit':{},
  './contrast':{},
  './page-quiet':{},
  './lose-answer':{},
 },{console:{log:line=>output.push(line)}});
 await afterEach({},{status:'passed',expectedStatus:'passed'});
 assert.equal(reads,0);
 await afterEach({},{status:'failed',expectedStatus:'passed'});
 assert.equal(output.length,1);
 assert.deepEqual(output[0].split('\n').slice(1),Array.from({length:40},(_,i)=>`complete_setup failure ${i+5}`));
 missing=true;
 await afterEach({},{status:'timedOut',expectedStatus:'passed'});
 assert.equal(output.length,1);
});
