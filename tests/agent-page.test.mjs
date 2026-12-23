import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { secretLike } from '../lib/secret-text.mjs';

// #2019: the Agent page's secret check reads text a signed-in person sends (About and How it works, up to 600,000
// characters). It runs after the Company permission check, so a person with no Role in the Company cannot make the
// server read their text for secrets, and a Manager's secret is still refused before any write. The route runs with its
// database, permission check and writes replaced (as message-length.test.mjs runs a route).
const require=createRequire(import.meta.url);
const server=require('next/server');
const {NextRequest}=server;
const [company,agent,person]=['10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000001'];

// The route with `routeAllowed` answering `permitted`; `read` is every text it asked secretLike about, `written` every
// field it wrote.
function loadRoute(permitted,openKept=false,skillState='changed') {
 // `openKept` is true for every prompt-changing save, or names the ones whose refresh could not be asked.
 const kept=(/** @type {string} */ field)=>openKept===true||(typeof openKept==='object'&&openKept[field]===true)?{openKept:true}:{};
 const read=[]; const written=[];
 const db={auth:{getUser:async()=>({data:{user:{id:person}}})}};
 const set=(/** @type {string} */ field)=>({state:'written',[field]:'saved'});
 const imports={
  'next/server':{...server,after:()=>{}},
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/route-permissions.mjs':{routeAllowed:async()=>permitted},
  '@/lib/secret-text.mjs':{secretLike:(/** @type {string} */ text)=>{ read.push(text); return secretLike(text); }},
  '@/lib/agent-about.mjs':{changeAgentAbout:async()=>{ written.push('about'); return set('description'); }},
  '@/lib/agent-name.mjs':{changeAgentName:async()=>{ written.push('name'); return set('name'); },cleanAgentName:(/** @type {string} */ name)=>({state:'ok',name})},
  '@/lib/agent-instructions.mjs':{changeAgentInstructions:async()=>{ written.push('instructions'); return {...set('instructions'),...kept('instructions')}; }},
  '@/lib/agent-voice.mjs':{changeAgentVoice:async()=>{ written.push('voice'); return set('voice'); }},
  '@/lib/agent-effort.mjs':{changeAgentEffort:async()=>{ written.push('effort'); return set('effort'); }},
  '@/lib/agent-archive.mjs':{changeAgentArchive:async()=>{ written.push('archive'); return set('archive'); },validArchive:()=>true},
  '@/lib/company-skills.mjs':{changeCompanySkillEnabled:async()=>{ written.push('skill'); return {state:skillState,...kept('skill')}; }},
 };
 const {outputText}=ts.transpileModule(readFileSync('app/api/agent-page/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const real=name=>require(name.replace(/^@\//,'../'));
 const exports={};
 runInNewContext(outputText,{exports,require:name=>imports[name]??real(name),URL,URLSearchParams,Error,Response,Request,Headers,process});
 return {route:exports,read,written};
}
const post=(route,body)=>route.POST(new NextRequest('http://app.test/api/agent-page',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));

test('a person with no Role in the Company is refused before their text is read for secrets', async () => {
 const {route,read,written}=loadRoute(false);
 const answer=await post(route,{company,agent,changes:{about:'x pass is '+'a'.repeat(590000)}});
 assert.equal(answer.status,403);
 assert.deepEqual(await answer.json(),{error:'agentPageNotAllowed'});
 assert.deepEqual(read,[],'nothing was read for secrets');
 assert.deepEqual(written,[],'nothing was written');
});

test('a Manager\'s secret is still refused, and their ordinary text saved', async () => {
 const {route,read,written}=loadRoute(true);
 const refused=await post(route,{company,agent,changes:{about:'Use sk-ant-api03-abcdefghijklmnopqrstuvwxyz'}});
 assert.equal(refused.status,400);
 assert.deepEqual(await refused.json(),{error:'agentPageInvalid'});
 assert.equal(read.length,1,'the About was read for secrets');
 assert.deepEqual(written,[],'the refused text wrote nothing');
 const saved=await post(route,{company,agent,changes:{about:'Plans and runs the ads.'}});
 assert.equal(saved.status,200);
 assert.deepEqual(await saved.json(),{saved:{about:'saved'}});
 assert.deepEqual(written,['about']);
});

// #2538: a save of the instructions or a Skill switch whose refresh of the open Conversations could not be asked answers
// `openKept`, so the page says the change reaches new Conversations only; one that could carries nothing of it.
test('a save that changes the stored prompt says when the open Conversations could not be asked to rebuild it', async () => {
 const plain=await post(loadRoute(true).route,{company,agent,changes:{instructions:'Be brief.','skill:recap':'off'}});
 assert.deepEqual(await plain.json(),{saved:{instructions:'saved','skill:recap':'off'}});
 for(const changes of [{instructions:'Be brief.'},{'skill:recap':'on'}]) {
  const kept=await post(loadRoute(true,true).route,{company,agent,changes});
  assert.equal(kept.status,200);
  assert.equal((await kept.json()).openKept,true,JSON.stringify(changes));
 }
 // Each refresh is profile-wide, so the last one asked decides: a later success covers an earlier failure, a later failure is said.
 const covered=await post(loadRoute(true,{instructions:true}).route,{company,agent,changes:{instructions:'Be brief.','skill:recap':'on'}});
 assert.equal((await covered.json()).openKept,undefined,'the Skill\'s refresh covered the instructions');
 const later=await post(loadRoute(true,{skill:true}).route,{company,agent,changes:{instructions:'Be brief.','skill:recap':'on'}});
 assert.equal((await later.json()).openKept,true,'the Skill\'s refresh failed after the instructions\'');
 const aboutOnly=await post(loadRoute(true,true).route,{company,agent,changes:{about:'Runs the ads.'}});
 assert.equal((await aboutOnly.json()).openKept,undefined,'a field that is not in the stored prompt says nothing');
});

// #4220: the fields go to the Engine one after another, so a refusal names the ones it holds already.
test('a save refused part way names every field written before it', async () => {
 const {route,written}=loadRoute(true,false,'unreachable');
 const answer=await post(route,{company,agent,changes:{about:'Runs the ads.',instructions:'Be brief.','skill:recap':'off'}});
 assert.equal(answer.status,502);
 assert.deepEqual(await answer.json(),{error:'agentPageFailed',saved:{about:'saved',instructions:'saved'}});
 assert.deepEqual(written,['about','instructions','skill']);
 const nothing=await post(loadRoute(true,false,'unreachable').route,{company,agent,changes:{'skill:recap':'off'}});
 assert.deepEqual(await nothing.json(),{error:'agentPageFailed'});
});
