import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { mostTogether, read, readOf } from '../lib/together.mjs';
import { routeAllowed, routePermissions } from '../lib/route-permissions.mjs';
import { readsTogetherLine } from '../lib/diagnostics.mjs';
import { asOneRequest, oneClient } from '../lib/one-request.mjs';
import * as shared from '../lib/shared-reads.mjs';
import { seenAgents } from '../lib/engine/handle/seen-agents.mjs';

// #4510: the reads a page's parts ask in the same moment are answered in one request (app/api/reads). Each route answers its
// own, with its own checks: here the real client maker, permission table and route run over a database that counts what
// it is asked and says who holds which Role.
const require=createRequire(import.meta.url); const { NextRequest,NextResponse }=require('next/server');
const mine='10000000-0000-0000-0000-000000000001', theirs='20000000-0000-0000-0000-000000000002', person='9a000000-0000-0000-0000-000000000001';
const logged=[];
const load=(file,imports)=>{
 const exports={}; const { outputText }=ts.transpileModule(readFileSync(file,'utf8'),{ compilerOptions:{ module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true } });
 runInNewContext(outputText,{ exports,console:{ log:line=>logged.push(JSON.parse(line)) },performance,require:name=>imports[name]??require(name),URL,URLSearchParams,Error,Response,ReadableStream,TextEncoder,Object,Promise });
 return exports;
};
const paths={ boards:'/api/board/every',projects:'/api/projects',labels:'/api/conversation-labels',alerts:'/api/company-alerts',mentions:'/api/team-chat-mentions',parts:'/api/settings-parts',conversations:'/api/conversations',
 options:'/api/conversation-options',screen:'/api/agent-screen',routines:'/api/agent-routines',permissions:'/api/agent-permissions',apps:'/api/company-apps' };
function server({ roles={ [mine]:'manager' },signedIn=true,answers={} }={}) {
 const asked={ clients:0,person:0,roles:[],agents:0 };
 const role=()=>{ const by={}; const at={ select:()=>at,is:()=>at,eq:(column,value)=>{ by[column]=value; return at; },maybeSingle:async()=>{ asked.roles.push(by.company_id); return { data:roles[by.company_id]?{ role:roles[by.company_id] }:null,error:null }; } }; return at; };
 const createServerClient=()=>{ asked.clients++; return { from:role,rpc:async()=>{ asked.agents++; return { data:[],error:null }; },auth:{ getUser:async()=>{ asked.person++; return { data:{ user:signedIn?{ id:person }:null } }; } } }; };
 const { supabase }=load('lib/supabase.ts',{ react:{ cache:make=>make },'@supabase/ssr':{ createServerClient },'next/headers':{ cookies:async()=>({ getAll:()=>[],set() {} }) },
  './supabase-config':{ supabaseConfig:{} },'./session-token.mjs':{},'./one-request.mjs':{ oneClient },'./shared-reads.mjs':shared,'./read-failed':{} });
 // A route of the app as each is: who is signed in, what their Role in that Company allows, the Agents they see.
 const route=path=>({ GET:async request=>{
  const db=await supabase(); const { data:{ user } }=await db.auth.getUser(); const company=request.nextUrl.searchParams.get('company');
  if(!user||!await routeAllowed(db,`app${path}/route.ts`,'GET',company,user.id)) return Response.json({ error:'notAllowed' },{ status:401 });
  await seenAgents(db,company);
  return answers[path]?answers[path](request):Response.json({ of:request.nextUrl.pathname+request.nextUrl.search });
 } });
 const { GET }=load('app/api/reads/route.ts',{ 'next/server':{ ...require('next/server'),NextRequest,NextResponse,after:work=>{ void work(); } },'@/lib/diagnostics.mjs':{ readsTogetherLine },'@/lib/supabase':{ supabase },'@/lib/route-permissions.mjs':{ routeAllowed },'@/lib/one-request.mjs':{ asOneRequest },'@/lib/together.mjs':{ mostTogether,readOf },
  ...Object.fromEntries(Object.values(paths).map(path=>[`@/app${path}/route`,route(path)])) });
 const ask=reads=>GET(new NextRequest(`http://app.test/api/reads?${new URLSearchParams(reads.map(read=>['read',read]))}`));
 return { asked,ask,route };
}
const lines=async response=>Object.fromEntries((await response.text()).trim().split('\n').map(line=>{ const [,which,status,body]=/^(\d+) (\d+) (.*)$/.exec(line); return [which,[Number(status),JSON.parse(body)]]; }));
const about=(path,company=mine,more='')=>`${path}?company=${company}${more}`;

test('reads of one moment ask who is signed in, their Role and the Agents they see once, and each gets its own answer',async()=>{
 const { asked,ask }=server();
 const reads=[about(paths.boards),about(paths.projects,mine,`&person=${person}`),about(paths.labels),about(paths.parts,mine,'&part=abouts')];
 const response=await ask(reads);
 assert.equal(response.status,200); assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(await lines(response),Object.fromEntries(reads.map((read,at)=>[at,[200,{ of:read }]])));
 assert.deepEqual(asked,{ clients:1,person:1,roles:[mine],agents:1 });
 // The next request asks again: nothing is held between two.
 await lines(await ask(reads));
 assert.deepEqual(asked,{ clients:2,person:2,roles:[mine,mine],agents:2 });
});

test('a read the person may not have is refused alone, and one Company\'s Role is never another\'s',async()=>{
 const { asked,ask }=server();
 const answer=await lines(await ask([about(paths.labels),about(paths.labels,theirs)]));
 assert.equal(answer[0][0],200); assert.deepEqual(answer[1],[401,{ error:'notAllowed' }]);
 assert.deepEqual(asked.roles.sort(),[mine,theirs]);
 // A Viewer reads the boards and not the projects, asked together as asked alone.
 const viewer=await lines(await server({ roles:{ [mine]:'viewer' } }).ask([about(paths.boards),about(paths.projects)]));
 assert.deepEqual([viewer[0][0],viewer[1][0]],[200,401]);
});

test('no one signed in is answered nothing, and no route is asked',async()=>{
 const { ask }=server({ signedIn:false,answers:Object.fromEntries(Object.values(paths).map(path=>[path,()=>assert.fail(path)])) });
 const response=await ask([about(paths.boards),about(paths.labels)]);
 assert.equal(response.status,401); assert.deepEqual(await response.json(),{ error:'readsNotAllowed' });
});

test('only the listed reads, and no more than a request holds, are taken',async()=>{
 const { ask }=server();
 for(const reads of [[],['/api/session'],['/api/reads?read=/api/projects'],['https://elsewhere.test/api/projects'],['//elsewhere.test/api/projects'],[about(paths.apps,mine,'&agent=a&test=canva')],[about(paths.boards),about('/api/agent-memory')],
  Array.from({ length:mostTogether+1 },(_,at)=>about(paths.screen,mine,`&agent=${at}`))]) assert.equal((await ask(reads)).status,400,String(reads[0]));
});

test('its log line names each read by its route and part, its status and its time, and no id',async()=>{
 const { ask }=server(); logged.length=0;
 await lines(await ask([about(paths.parts,mine,'&part=abouts'),about(paths.conversations,mine,'&conversation=c&intent=usage'),about(paths.labels,theirs)]));
 await new Promise(setImmediate); const [{ at,ms,authMs,reads },...more]=logged; assert.deepEqual(more,[]);
 assert.ok(at&&ms>=0&&authMs>=0&&reads.every(read=>read.ms>=0));
 const told=reads.map(({ route,of,status })=>[route,of,status]).sort();
 assert.deepEqual(told,[['conversation-labels',undefined,401],['conversations','usage',200],['settings-parts','abouts',200]]);
 assert.doesNotMatch(JSON.stringify(logged),new RegExp(`${mine}|${theirs}|${person}`));
});

test('a route that throws fails its own read, and an answer lands before a slower one of the same request',async()=>{
 let release=()=>{}; const held=new Promise(done=>{ release=done; });
 const { ask }=server({ answers:{ [paths.boards]:async()=>{ await held; return Response.json({ late:true }); },[paths.labels]:()=>{ throw new Error('broken'); } } });
 const reader=(await ask([about(paths.boards),about(paths.labels),about(paths.projects)])).body.pipeThrough(new TextDecoderStream()).getReader();
 const first=[(await reader.read()).value,(await reader.read()).value].sort();
 assert.equal(first[0],'1 500 {}\n'); assert.match(first[1],/^2 200 /);
 release(); assert.equal((await reader.read()).value,'0 200 {"late":true}\n'); assert.equal((await reader.read()).done,true);
});

test('the chats\' options are answered one after another, as each resumes a session on the Engine',async()=>{
 let open=0,most=0;
 const { ask }=server({ answers:{ [paths.options]:async()=>{ open++; most=Math.max(most,open); await new Promise(done=>setTimeout(done,5)); open--; return Response.json({}); } } });
 await lines(await ask([1,2,3].map(at=>about(paths.options,mine,`&conversation=${at}`)))); assert.equal(most,1);
});

test('a route asked by itself shares nothing, beside a request of several or after it',async()=>{
 const { asked,ask,route }=server();
 const alone=()=>route(paths.labels).GET(new NextRequest(`http://app.test${about(paths.labels)}`));
 await Promise.all([ask([about(paths.labels),about(paths.boards)]).then(lines),alone(),alone()]);
 assert.deepEqual(asked,{ clients:3,person:3,roles:[mine,mine,mine],agents:3 });
});

test('every read that goes together is a GET the permission table names',()=>{
 for(const path of Object.values(paths)) assert.ok(routePermissions[`app${path}/route.ts`]?.GET,path);
});

// #5020: a connection lost in the middle of an answer. The server here sends an answer's first bytes and keeps the rest until
// it is told; `begun` is a task after the page was given the answer's head, so whoever asked has taken it, and `gone` is how the
// request ended on the server.
async function halfAnswered(t) {
 let finish=()=>{},ended=()=>{},head=()=>{}; const gone=new Promise(done=>{ ended=done; }),begun=new Promise(done=>{ head=done; }); let requests=0;
 const web=createServer((_,response)=>{ requests++; response.writeHead(200,{ 'Content-Type':'application/json' }); response.write('{"of":'); finish=()=>response.end('"whole"}'); response.on('close',()=>ended(response.writableFinished?'answered':'let go')); });
 await new Promise(done=>web.listen(0,'127.0.0.1',done));
 const ownFetch=globalThis.fetch,origin=`http://127.0.0.1:${web.address().port}`;
 globalThis.fetch=async(address,options)=>{ const response=await ownFetch(new URL(address,origin),options); setImmediate(head); return response; };
 t.after(()=>{ globalThis.fetch=ownFetch; web.closeAllConnections(); web.close(); });
 return { begun,gone,finish:()=>finish(),requests:()=>requests };
}
const soon=(promise,what)=>{ let timer; return Promise.race([promise,new Promise((_,late)=>{ timer=setTimeout(()=>late(new Error(`${what} is still waited for`)),2000); })]).finally(()=>clearTimeout(timer)); };
const answerOf=signal=>read(about(paths.labels),{ signal }).then(response=>response.json());

test('a read asked alone is let go when its answer stops in the middle, and its request ends',async t=>{
 const web=await halfAnswered(t); const leaves=new AbortController(),reason=new Error('out of time');
 const answer=answerOf(leaves.signal); await web.begun; leaves.abort(reason);
 await assert.rejects(soon(answer,'the answer'),error=>error===reason);
 assert.equal(await soon(web.gone,'the end of the request'),'let go');
});

test('a part that leaves in the middle of an answer two parts asked leaves the other its whole answer',async t=>{
 const web=await halfAnswered(t); const leaves=new AbortController();
 const left=answerOf(leaves.signal),kept=answerOf(new AbortController().signal); await web.begun; leaves.abort();
 await assert.rejects(soon(left,'the answer'),{ name:'AbortError' });
 web.finish(); assert.deepEqual(await soon(kept,'the other answer'),{ of:'whole' });
 assert.equal(await web.gone,'answered'); assert.equal(web.requests(),1);
});

test('an answer two parts asked is let go once both have left in the middle of it',async t=>{
 const web=await halfAnswered(t); const parts=[new AbortController(),new AbortController()];
 const answers=parts.map(({ signal })=>answerOf(signal)); await web.begun; for(const part of parts) part.abort();
 const left=await soon(Promise.allSettled(answers),'an answer'); assert.deepEqual(left.map(one=>one.reason?.name),['AbortError','AbortError']);
 assert.equal(await soon(web.gone,'the end of the request'),'let go');
});
