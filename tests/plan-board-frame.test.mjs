import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// The store's frame (#1771): a watcher told its board may have missed a change (`lost`, a commit whose answer was lost)
// that throws must not take the transaction's turn out of the board's line. Its turn is marked done all the same, the
// database's error is the one thrown, and a change committed on the board afterwards reaches its other watchers.
const require=createRequire(import.meta.url);

/**
 * The frame with its database replaced: `new pg.Pool(...)` hands out one client whose commit fails `failures` times.
 * @param {number} failures
 */
function frameWith(failures) {
 const logs=[];
 const client={
  query:async (/** @type {string} */ text)=>{
   if(text==='commit'&&failures>0) { failures--; throw new Error('the database went away'); }
   if(/plan_board_on/.test(text)) return {rows:[{on:true}]};
   return {rows:[]};
  },
  release:()=>{},
 };
 const pool={on:()=>{},connect:async()=>client,end:async()=>{}};
 const pg={Pool:function() { return pool; },types:{getTypeParser:()=>{}}};
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync('addons/plan-board/store/frame.mjs','utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,
  require:name=>name==='pg'?pg:name==='./access.mjs'?{notFound:()=>Object.assign(new Error('not found'),{status:404})}:require(name),
  console:{error:(/** @type {string} */ line)=>logs.push(line)}});
 return {store:exports.storeFrame('postgres://unused'),logs};
}

test('a watcher\'s lost() that throws after a lost commit marks the turn done all the same, leaves the database\'s error as the one thrown, and the board\'s next change reaches its other watchers (#1771)',async()=>{
 const board='70000000-0000-4000-8000-000000000001',company='10000000-0000-0000-0000-000000000001';
 const {store,logs}=frameWith(1);
 const got=[[],[]];
 let lost=0;
 store.watchers.set(board,new Set([
  {change:change=>got[0].push(change),lost:()=>{ lost++; throw new Error('the watcher broke'); }},
  {change:change=>got[1].push(change),lost:()=>{ lost++; }},
  // A thrown null is not read as an Error: it is logged as itself and the watchers after it are still told.
  {change:()=>{},lost:()=>{ lost++; throw null; }},
 ]));
 const change=id=>({entry:{id,kind:'card.created',at:'2026-12-09T00:00:00.000Z',list:null,card:null,before:null,after:{},
  person:{id:'20000000-0000-0000-0000-000000000004',name:'Member'},board},page:null});
 const write=(db,id)=>{ db.took(board); db.changes.push(change(id)); };
 await assert.rejects(store.inCompany({company},async db=>write(db,1)),/the database went away/);
 assert.equal(lost,3,'each watcher was told, after the one before it threw');
 assert.deepEqual(logs,['A watcher of a board failed: the watcher broke','A watcher of a board failed: null']);
 await store.inCompany({company},async db=>write(db,2));
 assert.deepEqual(got[1].map(sent=>sent.entry.id),[2],'the change committed afterwards reaches the board\'s other watchers');
});
