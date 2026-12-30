import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { readCompanyBoard, readCompanyCards } from '../lib/company-board.mjs';
import { sameRead } from '../lib/engine/same-read.mjs';

// A change to a Task makes every open page of the Company read its boards again. Sixty people with a page open were sixty
// reads of each board by the Engine, and in a Company of 25 boards the last of them came after 14 seconds or failed.
const company='10000000-0000-0000-0000-000000000001', me='20000000-0000-0000-0000-000000000001';
const seenProfile=`co-${company.replaceAll('-','')}`;
const fake=await engineServing(company);
after(()=>fake.close());
const reader=()=>({rpc:async(/** @type {string} */ name)=>name==='company_engine_target'?{data:[{profile:seenProfile,profiles:[seenProfile]}],error:null}
  :name==='company_app_agents'?{data:[{agent:me,name:'Lead',profile:seenProfile,main:true}],error:null}:{data:null,error:{message:`unexpected ${name}`}},
 from:(/** @type {string} */ table)=>{
  const answer=table==='kanban_cards'?{data:[],error:null}:{data:[{person_id:me,role:'owner',people:{name:'Maya Chen'}}],error:null};
  /** @type {any} */ const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(/** @type {any} */ done)=>Promise.resolve(answer).then(done)};
  return read; }});
const boardReads=()=>fake.settings.managementRequests.filter((/** @type {any} */ one)=>String(one.path).split('?')[0]==='/api/plugins/kanban/board').length;

test('everyone who reads the Company\'s boards at one moment shares the Engine\'s read of each',async()=>{
 fake.settings.kanban.makeBoard({slug:'launch',name:'launch'});
 fake.settings.kanban.task({title:'One',status:'ready',body:'Long words'});
 // Each board's read takes long enough that all twelve have asked for it by then.
 fake.settings.managedDelay=(/** @type {string} */ _method,/** @type {string} */ path)=>path.split('?')[0]==='/api/plugins/kanban/board'?300:null;
 const before=boardReads();
 const reads=await Promise.all(Array.from({length:12},()=>readCompanyCards(reader(),{company,me})));
 fake.settings.managedDelay=null;
 for(const read of reads) assert.deepEqual([read.state,/** @type {any} */(read).cards.map((/** @type {any} */ card)=>card.title)],['found',['One']]);
 // The one under way when the rest asked, and the next, which they share: two of each board, never twelve.
 assert.equal(boardReads()-before,4,'reads of two boards for twelve people');
});

test('what these screens never show is not in the read of every board, and is in a board\'s own',async()=>{
 const every=/** @type {any} */(await readCompanyCards(reader(),{company,me})).cards[0];
 assert.deepEqual(['description','result','summary'].filter(key=>key in every),[]);
 assert.equal(/** @type {any} */(await readCompanyBoard(reader(),{company,me})).cards[0].description,'Long words');
});

test('whoever asks while a read is under way is answered by one that began after they asked, shared by all who waited',async()=>{
 let now='before', began=0; /** @type {(()=>void)[]} */ const ends=[];
 const read=async()=>{ began++; const seen=now; await new Promise(done=>{ ends.push(()=>done(null)); }); return seen; };
 const first=sameRead('a',read);
 now='after';
 const later=[sameRead('a',read),sameRead('a',read),sameRead('a',read)];
 const other=sameRead('b',read);
 assert.equal(began,2,'the first, and the one of another board');
 ends[0]?.(); ends[1]?.();
 assert.deepEqual([await first,await other],['before','after']);
 while(began<3) await new Promise(done=>setImmediate(done));
 ends[2]?.();
 assert.deepEqual(await Promise.all(later),['after','after','after']);
 assert.equal(began,3);
});

test('a read that fails is that read\'s alone: those who waited are read for, and so is the next to ask',async()=>{
 let tries=0;
 const read=async()=>{ if(++tries===1) throw new Error('no answer'); return tries; };
 const [first,second]=await Promise.allSettled([sameRead('c',read),sameRead('c',read)]);
 assert.deepEqual([first.status,second],['rejected',{status:'fulfilled',value:2}]);
 assert.equal(await sameRead('c',read),3);
});
