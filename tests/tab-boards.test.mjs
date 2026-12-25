import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetKanbanNames, tabBoards } from '../lib/tab-boards.mjs';

// #5171: the names of the boards a person has open as tabs, each kind asked of what holds it. The Engine and the Plan board are stood in
// for here by what each answers; both are real in board-tabs.spec.ts.
const id=n=>`b5171000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const person='20000000-0000-0000-0000-000000000001'; let companies=0;
const row={id:'c',slug:'rs',name:'RS'};
const db=(whiteboards=async()=>({data:[],error:null}))=>({rpc:whiteboards,from:()=>{ const one={select:()=>one,eq:()=>one,maybeSingle:async()=>({data:row})}; return one; }});
const kanban=(...boards)=>async()=>({state:'found',boards:boards.map(([slug,name])=>({slug,name}))});
const plan=(answer,calls=[])=>async(_,who,what)=>{ calls.push([who,what]); return answer; };
const target=()=>({company:`10000000-0000-0000-0000-${String(++companies).padStart(12,'0')}`,person,role:'member'});

test('each board says its name, and one closed, archived, deleted or not theirs to see says it is gone and nothing else',async()=>{
 const calls=[]; const asked=[`plan/b/${id(1)}`,`plan/b/${id(2)}`,'work/kanban?board=launch','work/kanban?board=old',`work/whiteboards/${id(3)}`,`work/whiteboards/${id(4)}`,`work/whiteboards/${id(5)}`,`work/whiteboards/${id(6)}`,'chat','work'];
 const boards=[{id:id(3),title:'Map',topic:'Topic',archived:false},{id:id(4),title:null,topic:'Topic',archived:false},{id:id(5),title:'Old',topic:null,archived:true}];
 assert.deepEqual(await tabBoards(db(async()=>({data:boards,error:null})),target(),asked,{kanban:kanban(['default','Default'],['launch','Launch']),plan:plan({state:'answered',status:200,answer:{boards:[{id:id(1),name:'Spring'}]}},calls)}),
  {[`plan/b/${id(1)}`]:'Spring',[`plan/b/${id(2)}`]:null,'work/kanban?board=launch':'Launch','work/kanban?board=old':null,[`work/whiteboards/${id(3)}`]:'Map',[`work/whiteboards/${id(4)}`]:'Topic',[`work/whiteboards/${id(5)}`]:null,[`work/whiteboards/${id(6)}`]:null});
 assert.equal(calls.length,1,'all the Plan boards in one read'); assert.deepEqual([calls[0][0].company,calls[0][0].person,calls[0][0].role],[row,person,'member']);
 // One nobody has named says so with no words, and the page gives it its own.
 assert.deepEqual(await tabBoards(db(async()=>({data:[{id:id(3),title:null,topic:null,archived:false}],error:null})),target(),[`work/whiteboards/${id(3)}`]),{[`work/whiteboards/${id(3)}`]:''});
});

test('a read that fails, is refused or takes too long says nothing of its boards, and the others say theirs',async()=>{
 const asked=[`plan/b/${id(1)}`,'work/kanban?board=launch',`work/whiteboards/${id(3)}`]; const failed=async()=>({data:null,error:{message:'down'}});
 for(const answer of [{state:'off'},{state:'failed'},{state:'answered',status:503,answer:null},{state:'answered',status:200,answer:{}}])
  assert.deepEqual(await tabBoards(db(failed),target(),asked,{kanban:kanban(['launch','Launch']),plan:plan(answer)}),{'work/kanban?board=launch':'Launch'});
 const named=plan({state:'answered',status:200,answer:{boards:[{id:id(1),name:'Spring'}]}});
 for(const read of [async()=>({state:'unreachable',boards:null}),async()=>{ throw new Error('down'); },()=>new Promise(()=>{})])
  assert.deepEqual(await tabBoards(db(failed),target(),asked,{kanban:read,plan:named,patience:20}),{[`plan/b/${id(1)}`]:'Spring'});
 assert.deepEqual(await tabBoards(db(async()=>{ throw new Error('down'); }),target(),asked,{kanban:read=>{ throw read; },plan:async()=>{ throw new Error('down'); }}),{});
});

test('the Engine is asked for its boards once in fifteen seconds however many poll, and at once for a board it had not named or one changed here',async()=>{
 const at=target(); let reads=0, now=1000; let boards=[['launch','Launch']]; const read=()=>{ reads++; return kanban(...boards)(); }; const ask=(...slugs)=>tabBoards(db(),at,slugs.map(slug=>`work/kanban?board=${slug}`),{kanban:read,now:()=>now});
 await Promise.all([ask('launch'),ask('launch'),ask('launch')]); now+=14000; await ask('launch'); assert.equal(reads,1);
 boards=[['launch','Launch week'],['ads','Ads']]; assert.deepEqual(await ask('launch','ads'),{'work/kanban?board=launch':'Launch week','work/kanban?board=ads':'Ads'}); assert.equal(reads,2);
 boards=[['launch','Autumn'],['ads','Ads']]; assert.deepEqual(await ask('launch'),{'work/kanban?board=launch':'Launch week'}); now+=15000; assert.deepEqual(await ask('launch'),{'work/kanban?board=launch':'Autumn'}); assert.equal(reads,3);
 boards=[['launch','Winter']]; forgetKanbanNames(at.company); assert.deepEqual(await ask('launch','ads'),{'work/kanban?board=launch':'Winter','work/kanban?board=ads':null}); assert.equal(reads,4);
});
