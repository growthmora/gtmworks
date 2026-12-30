import assert from 'node:assert/strict';
import test from 'node:test';
import { agentRole } from '../addons/plan-board/contract.mjs';
import { contentStore } from '../addons/plan-board/store/content.mjs';

// #5555: the store refuses an answer that a rule, a button or an Agent gives in the reviewer's name, whatever its route
// lets through: the check is inside the write. The store is asked through a scripted connection on which the person is the
// board's reviewer and the piece waits; plan-board-content.spec.ts proves the rest against the real database.
const company='00000000-0000-4000-8000-000000000001', person='00000000-0000-4000-8000-000000000002', board='00000000-0000-4000-8000-00000000000a', piece='00000000-0000-4000-8000-0000000000cd';

/** The writes made on a connection whose board's reviewer is `person`. */
function scripted() {
 /** @type {string[]} */
 const writes=[];
 const db={writes,changes:[],turns:new Map(),mirrors:new Set(),notes:[],mailing:false,took:()=>{},gaveBack:()=>{},
  query:async(/** @type {string} */ text)=>{
   if(/^\s*(insert|update|delete)/.test(text)) { writes.push(text.trim().split(/\s+/).slice(0,2).join(' ')); return [{id:'1',at:new Date(0)}]; }
   if(text.startsWith('select s.id,s.version,s.answer')) return [{id:piece,version:1,answer:null,reasons:[],note:null,answered_by:null,board,list:board,name:'Post',card:board,waiting:true}];
   if(text.includes('from plan_board.content_reviewers r')&&text.startsWith('select p.person_id as id')) return [{id:person,name:'Reviewer'}];
   if(text.includes('from plan_board.boards b where b.id=$1 and b.company_id=$2')) return [{id:board}];
   if(text.includes('b.template_category as "templateCategory"')) return [{id:board,name:'Board',visibility:'private',closedAt:null,madeAt:new Date(0),madeBy:person}];
   if(text.startsWith('select role')&&text.includes('from plan_board.members')) return [{role:'admin'}];
   return [{ok:true}];
  }};
 return db;
}
/** @param {Record<string,unknown>} by */
const answered=async by=>{ const db=scripted(); const store=contentStore(/** @type {any} */({inCompany:(/** @type {any} */ _by,/** @type {any} */ run)=>run(db)}));
 const answer=await store.answerContent(/** @type {any} */({person,company,role:'contributor',...by}),piece,{answer:'accepted'}).then(()=>null,(/** @type {any} */ error)=>[error.status,error.reason??error.message]);
 return {answer,writes:db.writes}; };

test('an answer given by a rule or an Agent in the reviewer\'s name is refused inside the write, and nothing is written (#5555)',async()=>{
 for(const by of [{rule:'00000000-0000-4000-8000-0000000000f1'},{agent:'00000000-0000-4000-8000-0000000000f2'},{role:agentRole}]) {
  assert.deepEqual(await answered(by),{answer:[403,'contentReviewerOnly'],writes:[]},JSON.stringify(by));
 }
 // Control: the same person's own session writes it.
 assert.ok((await answered({})).writes.includes('update plan_board.content_submissions'));
});
