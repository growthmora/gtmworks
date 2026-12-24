import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { exportedActivityOf } from '../addons/plan-board/routes/board-export.mjs';
import { boardsAtOnce, eachBoard } from '../addons/plan-board/routes/workspace.mjs';
import { Refused } from '../addons/plan-board/refused.mjs';

// #2861: the workspace's export reads its boards a few at a time, not one after another, keeping the order the store lists
// them in and leaving out a board closed to the Administrator between the list and its read; and the Plan board's stores
// share one test of whether the asking person reads a board (store/access.mjs, askerReads) instead of a copy each.

test('the workspace export reads a few boards at once, in the store\'s order, leaving out one refused (#2861)',async()=>{
 const boards=Array.from({length:10},(_,at)=>({id:`board-${at}`}));
 let open=0, most=0;
 const waiting=[];
 const read=async id=>{
  open++; most=Math.max(most,open);
  // Each read waits for the test to let it go, in the reverse order: the answer keeps the store's order all the same.
  await new Promise(resolve=>waiting.push(resolve));
  open--;
  if(id==='board-4') throw new Refused(404,'notFound');
  return id;
 };
 const store={workspaceBoards:async()=>boards};
 const done=eachBoard(store,{},read);
 for(let let_go=0;let_go<boards.length;let_go++) {
  await new Promise(resolve=>setImmediate(resolve));
  waiting.splice(0).reverse().forEach(go=>go());
 }
 assert.deepEqual(await done,boards.map(board=>board.id).filter(id=>id!=='board-4'));
 assert.equal(most,boardsAtOnce);
 assert.ok(boardsAtOnce>1);
});

test('a failure that is no refusal fails the export (#2861)',async()=>{
 const store={workspaceBoards:async()=>[{id:'one'},{id:'two'}]};
 await assert.rejects(eachBoard(store,{},async id=>{ if(id==='two') throw new Error('database gone'); return id; }),/database gone/);
 assert.deepEqual(await eachBoard({workspaceBoards:async()=>[]},{},async id=>id),[]);
});

test('a board\'s export holds all of its activity, not its newest thousand entries',async()=>{
 const kept=Array.from({length:1401},(_,at)=>({id:1401-at}));
 const store={activity:async(_by,_board,{before=Infinity,limit})=>kept.filter(entry=>entry.id<before).slice(0,limit)};
 assert.deepEqual(await exportedActivityOf(store,{},'board'),kept);
 assert.deepEqual(await exportedActivityOf({activity:async()=>[]},{},'board'),[]);
});

test('no Plan board store keeps its own copy of whether the asking person reads a board (#2861)',()=>{
 const folder='addons/plan-board/store';
 for(const name of readdirSync(folder).filter(file=>file.endsWith('.mjs')&&file!=='access.mjs')) {
  assert.doesNotMatch(readFileSync(`${folder}/${name}`,'utf8'),/p\.company_id=\$1 and p\.person_id=\$2 and \$\{readsBoardOf\(/,`${name} uses askerReads`);
 }
});
