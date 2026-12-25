import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { timersOwner } from '../addons/plan-board/timers.mjs';

// #4495: while two versions of the Plan board run beside each other, one of them owns its timers. The database's advisory
// lock is played here by one variable, as Postgres keeps it: the connection's for as long as it is open. The real one is
// asked by the isolated proof (./ci.sh install pages-switch).
const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(/** @type {()=>unknown} */ check,/** @type {string} */ what) { for(const ends=Date.now()+5000;!check();) { if(Date.now()>ends) assert.fail(`waited for ${what}`); await sleep(2); } }
function database() {
 const lock={/** @type {unknown} */ held:null,down:false};
 const client=()=>{
  const one=Object.assign(new EventEmitter(),{
   connect:async()=>{ if(lock.down) throw new Error('the database is starting up'); },
   query:async()=>{ const own=lock.held===null||lock.held===one; if(own) lock.held=one; return {rows:[{own}]}; },
   end:async()=>{ if(lock.held===one) lock.held=null; one.emit('end'); },
  });
  return /** @type {any} */(one);
 };
 return {lock,client,/** The owner's connection breaks. */ cut:()=>{ const held=/** @type {EventEmitter} */(lock.held); lock.held=null; held.emit('error',new Error('terminated')); held.emit('end'); }};
}
/** @param {import('node:test').TestContext} t */
function boards(t) {
 const folder=mkdtempSync(join(tmpdir(),'plan-board-place-')); const db=database();
 /** @type {string[]} */
 const did=[]; let running=0, most=0, slow=0;
 const open=/** @type {ReturnType<typeof timersOwner>[]} */([]);
 t.after(()=>{ for(const one of open) one.stop(); rmSync(folder,{recursive:true,force:true}); });
 return {db,did,most:()=>most,slowPass:(/** @type {number} */ ms)=>{ slow=ms; },
  place:(/** @type {string} */ name,/** @type {string} */ word)=>writeFileSync(join(folder,name),`timers=${word}\n`),
  now:(/** @type {string} */ name)=>readFileSync(join(folder,`${name}.now`),'utf8').trim(),
  /** The same, of one that may not have said it yet. */
  says:(/** @type {string} */ name)=>{ try { return readFileSync(join(folder,`${name}.now`),'utf8').trim(); } catch { return null; } },
  start:(/** @type {string} */ name,{client=db.client}={})=>{ const one=timersOwner({url:'',client,place:join(folder,name),askEvery:5,timers:[{every:3,failed:'A pass failed',run:async()=>{
   running++; most=Math.max(most,running); await sleep(slow); did.push(name); running--; }}]}); open.push(one); return one; }};
}

test('one container alone owns its timers; a second that stands by does nothing, whatever the first does',async t=>{
 const {did,place,now,says,start}=boards(t);
 const first=start('old');
 await until(()=>did.length>2,'the first passes');
 place('new','standby');
 const second=start('new');
 await until(()=>says('new')==='standby','the second to stand by');
 await sleep(60);
 assert.deepEqual([now('old'),now('new'),first.holds(),second.holds()],['held','standby',true,false]);
 assert.deepEqual(new Set(did),new Set(['old']));
});

test('the timers pass to the new version once the pass under way has ended, and back, with never two passes at once',async t=>{
 const {did,place,now,start,most,slowPass}=boards(t);
 const old=start('old'); place('new','standby'); const next=start('new');
 slowPass(30);
 await until(()=>did.length>1,'a pass');
 // The Updater's order: the owner lets go, and only then the other asks.
 place('old','standby'); await old.read();
 const letGo=did.length;
 assert.equal(now('old'),'standby');
 await sleep(50);
 assert.equal(did.length,letGo,'no pass begins or ends after it let go');
 place('new','owner'); await next.read();
 await until(()=>did.at(-1)==='new','a pass of the new version');
 assert.equal(now('new'),'held');
 place('new','standby'); await next.read(); place('old','owner'); await old.read();
 const back=did.length;
 await until(()=>did.length>back+1,'the old version again');
 assert.deepEqual(new Set(did.slice(back)),new Set(['old']));
 assert.equal(most(),1);
});

test('two that both ask have one owner; the other takes over by itself when it is gone, or when its connection breaks',async t=>{
 const {db,did,now,says,start,most,slowPass}=boards(t);
 slowPass(1);
 const old=start('old'); await until(()=>old.holds(),'the owner');
 const next=start('new'); await until(()=>says('new')==='waiting','the other to wait');
 assert.deepEqual([now('old'),now('new')],['held','waiting']);
 old.stop();
 await until(()=>next.holds(),'the other after a stop');
 db.lock.down=true; db.cut();
 assert.equal(next.holds(),false,'it stops as its connection breaks');
 const cut=did.length; await sleep(40); assert.ok(did.length<=cut+1,'at most the pass that was under way');
 db.lock.down=false;
 await until(()=>next.holds()&&did.length>cut+1,'the database back, and its passes with it');
 assert.equal(most(),1);
 // What the check is worth: two that each believe they own the timers are seen.
 const other=database(); start('beside',{client:other.client});
 slowPass(20);
 await until(()=>most()>1,'two passes at once');
});
