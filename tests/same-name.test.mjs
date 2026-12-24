import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { agentSeersPage } from '../lib/agent-seers.mjs';
import { byName, membersToldApart, readToldApart, toldApart } from '../lib/same-name.mjs';

// A Company of 60 has two of "Ahmed Hassan" and three of "أحمد حسن". Every list a person is chosen from showed the same
// line for each, Settings › Members, where one is removed, among them.
const ids=['1','2','3','4'].map(n=>`20000000-0000-0000-0000-00000000000${n}`);

test('people who share a name are named with their usernames, and nobody else is',()=>{
 const people=[{name:'Ahmed Hassan',username:'ahmed_h'},{name:'ahmed  hassan ',username:'ahmed_two'},{name:'أحمد حسن',username:'a_hassan'},{name:'أحمد حسن',username:null},{name:'Mona Adel',username:'mona'}];
 assert.deepEqual(toldApart(people).map(one=>one.name),['Ahmed Hassan \u2066@ahmed_h\u2069','ahmed  hassan  \u2066@ahmed_two\u2069','أحمد حسن \u2066@a_hassan\u2069','أحمد حسن','Mona Adel']);
});

test('the Members read with their usernames carry none to the page, and a Member with no person stays',()=>{
 const rows=[{person_id:ids[0],people:{name:'Ahmed Hassan',username:'ahmed_h'}},{person_id:ids[1],people:{name:'Ahmed Hassan',username:null}},{person_id:ids[2],people:null},{person_id:ids[3],people:{name:'Mona Adel',username:'mona'}}];
 assert.deepEqual(membersToldApart(rows),[{person_id:ids[0],people:{name:'Ahmed Hassan \u2066@ahmed_h\u2069'}},{person_id:ids[1],people:{name:'Ahmed Hassan'}},{person_id:ids[2],people:null},{person_id:ids[3],people:{name:'Mona Adel'}}]);
});

test('a list read without usernames asks for those who share a name alone, for nobody when none does, and keeps its names when that fails',async()=>{
 /** @type {string[][]} */ const asked=[]; let error=null;
 const db={from:()=>({select:()=>({in:async(/** @type {string} */ _column,/** @type {string[]} */ some)=>{ asked.push(some); return error?{data:null,error}:{data:some.map(id=>({id,username:`u${id.slice(-1)}`})),error:null}; }})})};
 const people=[{id:ids[0],name:'Ahmed Hassan',photo:null},{id:ids[1],name:'Mona Adel',photo:null},{id:ids[2],name:'Ahmed Hassan',photo:null}];
 assert.deepEqual(byName(await readToldApart(db,people)).map(one=>one.name),['Ahmed Hassan \u2066@u1\u2069','Ahmed Hassan \u2066@u3\u2069','Mona Adel']);
 assert.deepEqual(asked,[[ids[0],ids[2]]]);
 await readToldApart(db,people.slice(0,2)); assert.equal(asked.length,1);
 error=/** @type {any} */({message:'no answer'}); assert.deepEqual(await readToldApart(db,people),people);
});

test('who sees an Agent names two Members of one name apart',async()=>{
 const db={from:(/** @type {string} */ table)=>{
  const data=table==='hermes_agents'?[{id:'a',is_default:true}]:[{person_id:ids[0],role:'member',people:{name:'Ahmed Hassan',username:'ahmed_h'}},{person_id:ids[1],role:'member',people:{name:'Ahmed Hassan',username:'ahmed_two'}}];
  /** @type {any} */ const read={select:()=>read,eq:()=>read,is:()=>read,order:()=>read,range:()=>read,then:(/** @type {any} */ done)=>Promise.resolve({data,error:null}).then(done)}; return read; }};
 const seers=await agentSeersPage(/** @type {any} */(db),{company:'c',agent:'a'});
 assert.deepEqual(seers?.members?.map(one=>one.name),['Ahmed Hassan \u2066@ahmed_h\u2069','Ahmed Hassan \u2066@ahmed_two\u2069']);
});

// The whole kind: a read of the Members' names that a person chooses from is told apart. One that is not such a list says why here.
const notChosenFrom=new Map([
 ['lib/company-owners.mjs','the Administrators\' names in one line of words'],
 ['lib/agent-reports.mjs','the names a report is searched for, so that none leaves the Company'],
 ['lib/company-board.mjs','whom a Task waits on, a name beside the Task'],
 ['lib/agent-seers.mjs','the team read an Agent makes, which may carry a name, a Role and Agents\' names alone'],
]);
test('every read of the Members\' names is told apart, or says why it is no list to choose from',()=>{
 const files=execFileSync('git',['ls-files','app','lib'],{encoding:'utf8'}).split('\n').filter(file=>/\.(ts|tsx|mjs)$/.test(file));
 const bare=files.filter(file=>/people\(name\)/.test(readFileSync(file,'utf8')));
 assert.deepEqual(bare.sort(),[...notChosenFrom.keys()].sort());
 for(const file of files) { const text=readFileSync(file,'utf8'); if(/people\(name,username\)/.test(text)) assert.match(text,/membersToldApart\(/,file); }
});
