import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';

// #5084: the two routes of a Team chat's mentions as they are, with the database's answers given: who the box may offer, and the
// reader's own mentions read and marked. Who may ask is lib/route-permissions.mjs and tests/signed-out-answers.test.mjs; whose rows
// the database answers, supabase/tests/team_chat_mentions.sql.
const require=createRequire(import.meta.url); const {NextRequest}=require('next/server');
const company=randomUUID(), agent=randomUUID();
function route(file,answer,more={}) {
 const asked=[];
 const db={auth:{getUser:async()=>({data:{user:{id:randomUUID()}}})},rpc:async(name,values)=>{ asked.push([name,JSON.parse(JSON.stringify(values))]); return answer(name); }};
 const given={'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':{routePermission:async()=>'allowed'},'@/lib/app-origin.mjs':{crossSiteWrite:headers=>headers.get('sec-fetch-site')==='cross-site'},'@/lib/diagnostics.mjs':{logActionFailure:()=>{}},...more};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext}});
 const exports={}; runInNewContext(outputText,{exports,require:name=>given[name]??require(name.replace(/^@\//,'../')),Number,JSON});
 return {exports,asked};
}
const get=query=>new NextRequest(`http://app.test/x?${new URLSearchParams(query)}`);
const post=(body,headers={})=>new NextRequest('http://app.test/x',{method:'POST',headers:{'content-type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)});

test('the box is offered the Members who may read the chat, two of one name told apart, with the name each is written by',async()=>{
 const [one,two,three]=[randomUUID(),randomUUID(),randomUUID()];
 const {exports,asked}=route('app/api/team-chat-readers/route.ts',()=>({data:[{person:one,name:'Mona',username:'mona'},{person:two,name:'Mona',username:'mona_2'},{person:three,name:'Omar\nAdel',username:null}],error:null}));
 const answer=await exports.GET(get({company,agent}));
 assert.equal(answer.status,200);
 const {readers}=await answer.json();
 assert.deepEqual(readers.map(each=>[each.person,each.name]),[[one,'Mona'],[two,'Mona'],[three,'Omar Adel']]);
 assert.equal(new Set(readers.map(each=>each.shown)).size,3); assert.match(readers[1].shown,/mona_2/); assert.equal(readers[2].shown,'Omar Adel');
 assert.deepEqual(asked,[['team_chat_readers',{c:company,agent}]]);
 assert.equal((await route('app/api/team-chat-readers/route.ts',()=>({data:null,error:{}})).exports.GET(get({company,agent}))).status,502);
 assert.equal((await exports.GET(get({company,agent:'x'}))).status,400);
});

test('a person\'s mentions are read, and one or all of them marked, answered with what is left; a request of another shape or site marks nothing',async()=>{
 const held={unread:1,mentions:[]}; const {exports,asked}=route('app/api/team-chat-mentions/route.ts',()=>({data:held,error:null}));
 assert.deepEqual(await (await exports.GET(get({company}))).json(),held);
 assert.deepEqual(await (await exports.POST(post({company,read:false,agent,message:7}))).json(),held);
 assert.equal((await exports.POST(post({company,read:true,message:null}))).status,200);
 assert.deepEqual(asked.filter(([name])=>name==='mark_team_chat_mentions').map(([,values])=>values),[{c:company,is_read:false,agent,message:7},{c:company,is_read:true}]);
 const before=asked.length;
 // One with no message named is never taken for all of them.
 for(const bad of ['{',{company,read:true},{company,read:true,agent,message:'7'},{company,read:true,agent:'x',message:7},{company,read:'yes',message:null},{company:'x',read:true,message:null}]) assert.equal((await exports.POST(post(bad))).status,400,JSON.stringify(bad));
 assert.equal((await exports.POST(post({company,read:true,message:null},{'sec-fetch-site':'cross-site'}))).status,403);
 assert.equal(asked.length,before);
 assert.equal((await route('app/api/team-chat-mentions/route.ts',()=>({data:null,error:{}})).exports.GET(get({company}))).status,502);
});

test('the chat read by a tab nobody looks at is answered and opens nothing, so a mention there is not taken for seen',async()=>{
 const seen=[]; const page={state:'found',agent:{},writer:true,record:{messages:[]},readAt:'2026-01-01T00:00:00Z'};
 const {exports}=route('app/api/team-chat/route.ts',()=>({data:null,error:null}),{'@/lib/team-chat':{teamChatPage:async()=>page,sawTeamChat:async(_,read)=>{ seen.push(read.readAt); }},'@/lib/team-chat-writer-row':{keepWriterAfter:()=>{}}});
 assert.equal((await exports.GET(get({company,agent,hidden:'1'}))).status,200); assert.deepEqual(seen,[]);
 assert.equal((await exports.GET(get({company,agent}))).status,200); assert.deepEqual(seen,[page.readAt]);
});
