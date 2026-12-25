import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { drainOnClose } from '../lib/graceful-close.mjs';
import { until } from './until.mjs';

// #3651: a web server told to stop finishes the requests it began, takes no new connection, and ends what is left only
// at its bound. Its old stop ended every connection at once: a page a stopping candidate was rendering was cut, and the
// gateway asked A for it again from the start.

/** A server answering `/wait?ms=N` after N ms, with its drain. */
async function serving(bound) {
 const server=createServer((asked,answer)=>{ const ms=Number(new URL(asked.url??'/','http://x').searchParams.get('ms')||0); setTimeout(()=>answer.end(`waited ${ms}`),ms); });
 const stopping=drainOnClose(server,{bound});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(undefined)));
 return {server,stopping,port:/** @type {import('node:net').AddressInfo} */ (server.address()).port};
}
/** One request on a connection of its own: its status and body, or the error that ended it. */
const ask=(/** @type {number} */ port,/** @type {string} */ path)=>new Promise(resolve=>{
 const asked=request({host:'127.0.0.1',port,path,agent:false},answer=>{ let body=''; answer.on('data',chunk=>{ body+=chunk; }); answer.on('end',()=>resolve({status:answer.statusCode,body})); answer.on('error',error=>resolve({error:/** @type {any} */ (error).code??error.message})); });
 asked.on('error',error=>resolve({error:/** @type {any} */ (error).code??error.message}));
 asked.end();
});
const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));

test('told to stop, the server finishes the request it was answering and refuses a new connection', async () => {
 const {stopping,port}=await serving(5000);
 const rendering=ask(port,'/wait?ms=400');
 await until(()=>stopping.inFlight()===1,'the request to be answered');
 const closed=stopping.close();
 await sleep(20);
 assert.deepEqual(await ask(port,'/wait?ms=0'),{error:'ECONNREFUSED'},'no new connection once it stops');
 assert.deepEqual(await rendering,{status:200,body:'waited 400'},'the page it was rendering reaches its visitor whole');
 assert.equal(await closed,0,'nothing was left to end');
});

test('a request still open at the bound is ended then, and a second stop waits for the same drain', async () => {
 const {stopping,port}=await serving(200);
 const stream=ask(port,'/wait?ms=1500');
 await until(()=>stopping.inFlight()===1,'the request to be answered');
 const started=Date.now();
 const first=stopping.close(), second=stopping.close();
 assert.equal(first,second);
 assert.equal(await first,1,'one request was still open at the bound');
 assert.ok(Date.now()-started<1000,'ended at its bound, not when the stream would end');
 assert.ok('error' in /** @type {any} */ (await stream),'the stream open past the bound is ended');
});

test('a server answering nothing stops at once', async () => {
 const {stopping}=await serving(5000);
 const started=Date.now();
 assert.equal(await stopping.close(),0);
 assert.ok(Date.now()-started<200);
});
