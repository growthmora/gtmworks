import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gatewayLogCommand, pairField, parseGatewayLog, readGatewayLog } from '../scripts/pair-routing.mjs';

// #3687: the pair proof read the gateway's whole log, megabytes by then, and parsed it on its own event loop while its
// probes ran: every probe timer due meanwhile fired late, and the proof counted that delay as the install's wait (run 2
// of 3 on 03231c9: two probes "waited" over 1000 ms that reached nginx 520 ms after they were sent). A read made while
// the probes run now names what it looks for, and the gateway's container filters the log first.

const cadence=100;
/** A log line as the gateway writes it (scripts/pair-routing.mjs logFormat), at second `at`. */
const line=(/** @type {number} */ at,/** @type {string} */ pair,from='172.18.0.7')=>[(at/1000).toFixed(3),from,'GET','/c/acme-1/home',pair,'172.18.0.9:3000','200','dpl_a','-','-','-',`req${at}`,'512','0.012','-','0.001','0.010','0.011'].join('|');

/** A command in "the container", here this machine's own shell: its exit code and output, as the proof's `inside` gives. */
const exec=(/** @type {string[]} */ cmd)=>new Promise(resolve=>{
 const child=spawn(cmd[0],cmd.slice(1));
 const chunks=/** @type {Buffer[]} */ ([]);
 child.stdout.on('data',chunk=>chunks.push(chunk)); child.stderr.on('data',chunk=>chunks.push(chunk));
 child.on('close',code=>resolve({code:code??1,out:Buffer.concat(chunks).toString('utf8')}));
});

/** How late each tick of a timer at the probes' cadence fires while `work` runs: the largest lateness, in ms. */
async function latenessDuring(/** @type {() => Promise<unknown>} */ work) {
 let worst=0, due=performance.now()+cadence;
 const timer=setInterval(()=>{ const now=performance.now(); worst=Math.max(worst,now-due); due=now+cadence; },cadence);
 // A tick is due before the read begins, so a read that holds the loop is seen.
 await new Promise(resolve=>setTimeout(resolve,cadence*1.5));
 await work();
 await new Promise(resolve=>setTimeout(resolve,cadence*1.5));
 clearInterval(timer);
 return worst;
}

test('a read for one id while the probes run is filtered in the container: no probe tick is late by the cadence, where the whole log\'s parse held them', async t => {
 const folder=mkdtempSync(join(tmpdir(),'pair-gateway-log-'));
 t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const file=join(folder,'pair-proof.log');
 // 200,000 lines, about the size of a run's log by its end (26.5 MB on 03231c9), three of them the id read for.
 const lines=Array.from({length:200000},(_,at)=>line(186000+at,at%66666===7?'probe-api-1':`other-${at%500}`));
 writeFileSync(file,`${lines.join('\n')}\n`);
 /** @type {any[]} */
 let whole=[], own=[];
 const wholeLate=await latenessDuring(async()=>{ whole=await readGatewayLog(exec,{file}); });
 const ownLate=await latenessDuring(async()=>{ own=await readGatewayLog(exec,{file,match:[pairField('probe-api-1')]}); });
 assert.equal(whole.length,200000);
 assert.deepEqual(own.map(found=>found.request),whole.filter(found=>found.pair==='probe-api-1').map(found=>found.request),'the filtered read finds the same lines');
 assert.equal(own.length,3);
 assert.ok(wholeLate>cadence,`the whole log's parse holds a probe's tick by more than the cadence (${Math.round(wholeLate)} ms)`);
 assert.ok(ownLate<cadence,`the filtered read holds no tick by the cadence (${Math.round(ownLate)} ms)`);
});

test('a filtered read that matches nothing is an empty log; a log that cannot be read throws', async t => {
 const folder=mkdtempSync(join(tmpdir(),'pair-gateway-log-'));
 t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const file=join(folder,'pair-proof.log');
 writeFileSync(file,`${line(1000,'a')}\n`);
 assert.deepEqual(await readGatewayLog(exec,{file,match:[pairField('absent')]}),[]);
 await assert.rejects(readGatewayLog(exec,{file:join(folder,'missing.log')}),/the gateway's log is read/);
 await assert.rejects(readGatewayLog(exec,{file:join(folder,'missing.log'),match:['x']}),/the gateway's log is read/,'grep\'s 2 is not an empty log');
});

test('each read the proof makes while probing names fixed strings of its own lines, and the parse names addresses', () => {
 assert.deepEqual(gatewayLogCommand(),['cat','/var/log/nginx/pair-proof.log']);
 assert.deepEqual(gatewayLogCommand([pairField('p1'),'|10.0.0.2|']),['grep','-F','-e','|p1|','-e','|10.0.0.2|','--','/var/log/nginx/pair-proof.log']);
 const [parsed]=parseGatewayLog(`${line(2500,'p1','10.0.0.2')}\n12|cut`,new Map([['10.0.0.2','candidate'],['172.18.0.9','web']]));
 assert.deepEqual({at:parsed.at,start:parsed.start,from:parsed.from,uri:parsed.uri,to:parsed.to,status:parsed.status,identity:parsed.identity,sent:parsed.sent},
  {at:2500,start:2488,from:'candidate',uri:'/c/<slug>/home',to:['web'],status:200,identity:'dpl_a',sent:[512]});
 assert.deepEqual(parsed.times,{connect:[1],head:[10],answered:[11]},'each destination\'s own times (#3672)');
 const [frozen]=parseGatewayLog(['1.000','172.18.0.7','GET','/c/acme-1/home','p2','10.0.0.2:3000, 172.18.0.9:3000','200','dpl_a','-','-','-','req2','512, 512','1.400','-','0.001, 0.001','-, 0.300','1.000, 0.390'].join('|'),new Map([['10.0.0.2','candidate'],['172.18.0.9','web']]));
 assert.deepEqual([frozen.to,frozen.times],[['candidate','web'],{connect:[1,1],head:[null,300],answered:[1000,390]}],'a candidate that never answered its head, then A');
});
