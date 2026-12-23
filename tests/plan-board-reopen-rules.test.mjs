import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { boardMenuStore } from '../addons/plan-board/store/board-menu.mjs';

// #4195: a board's calendar rules wait while it is closed. Reopened, each runs at its next time from then on: a time that
// went by meanwhile is not run late. The store is asked through a scripted connection, the test's own clock.
const company='00000000-0000-4000-8000-000000000001', person='00000000-0000-4000-8000-000000000002', board='00000000-0000-4000-8000-00000000000a';
const daily={kind:'schedule',every:'day',time:'09:00',zone:'Africa/Cairo',list:null}, once={kind:'schedule',every:'once',date:'2027-03-08',time:'09:00',zone:'Africa/Cairo',list:null};

/** The board closed, or open, with a daily rule and one for a day gone by; any statement not expected fails the test. @param {boolean} closed */
function connection(closed) {
 /** @type {unknown[][]} */
 const set=[];
 const db={changes:[],turns:new Map(),mirrors:new Set(),notes:[],mailing:false,took:()=>{},gaveBack:()=>{},
  query:async(/** @type {string} */ text,/** @type {unknown[]} */ values=[])=>{
   if(text.includes('from plan_board.boards b where b.id=$1 and b.company_id=$2')) return [{id:board}];
   if(text.includes('b.template_category as "templateCategory"')) return [{id:board,name:'Plan',visibility:'company',description:'',template:false,closedAt:closed?new Date(0):null,madeAt:new Date(0),madeBy:person,commenting:'members'}];
   if(text.startsWith('select role from plan_board.members')) return [{role:'admin'}];
   if(text.startsWith('update plan_board.boards set closed_at')) return [];
   if(text.startsWith('select id,trigger from plan_board.rules')) { assert.deepEqual(values,[board]); return [{id:'daily',trigger:daily},{id:'once',trigger:once}]; }
   if(text.startsWith('update plan_board.rules set next_at')) { set.push(values); return []; }
   if(text.startsWith('with a as (insert into plan_board.activity')) return [{id:1,kind:values[5],at:new Date(),list:null,card:null,before:values[6],after:values[7],board}];
   if(text.startsWith('select person_id from plan_board.members')) return [];
   throw new Error(`a statement the test does not expect: ${text}`);
  }};
 return {set,store:boardMenuStore(/** @type {any} */({inCompany:(/** @type {unknown} */ _,/** @type {(one:unknown)=>unknown} */ work)=>work(db)}))};
}
const by=/** @type {any} */({company,person,role:'contributor'});

test('a board reopened runs its calendar rules at their next time from now, never late for one gone by (#4195)',async()=>{
 // Wednesday 10 March 2027, three in the afternoon in Cairo.
 mock.timers.enable({apis:['Date'],now:new Date('2027-03-10T13:00:00Z')});
 try {
  const reopened=connection(true);
  await reopened.store.changeBoard(by,board,{closed:false});
  assert.deepEqual(reopened.set,[['daily',new Date('2027-03-11T07:00:00Z')],['once',null]]);
  const shut=connection(false);
  await shut.store.changeBoard(by,board,{closed:true});
  assert.deepEqual(shut.set,[],'closed, its rules wait as they are');
 } finally { mock.timers.reset(); }
});
