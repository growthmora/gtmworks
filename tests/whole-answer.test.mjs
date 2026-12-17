import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { holdWhole } from '../lib/whole-answer.mjs';
import { refuseForeignFrames } from '../lib/frame-ancestors.mjs';

// #3687: a page process sends each answer whole, so a candidate that freezes part-way through a page has sent nothing
// and the gateway can send the read on to A. Next streams a page: its head goes out with the first part.

const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));

/** A server whose handler gets the response held whole (or not), on a free port. */
async function serving(/** @type {(response:import('node:http').ServerResponse) => void} */ answer,hold=true) {
 const server=createServer((_request,response)=>{ if(hold) holdWhole(response); refuseForeignFrames(response,'/sign-in'); answer(response); });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(undefined)));
 return {server,port:/** @type {import('node:net').AddressInfo} */ (server.address()).port};
}
/** The raw bytes a request reads, with when each arrived, until the connection ends. */
function raw(/** @type {number} */ port,/** @type {string} */ method='GET') {
 const at=performance.now();
 /** @type {{text:string,after:number}[]} */
 const parts=[];
 return new Promise(resolve=>{
  const socket=connect(port,'127.0.0.1',()=>socket.write(`${method} /sign-in HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
  socket.on('data',chunk=>parts.push({text:String(chunk),after:performance.now()-at}));
  socket.on('error',()=>null);
  socket.on('close',()=>resolve(parts));
 });
}

/** A page as Next sends one: its head flushed, a first part, and the rest 300 ms later. */
const streamed=(/** @type {import('node:http').ServerResponse} */ response)=>{
 response.setHeader('content-type','text/html');
 response.flushHeaders();
 response.write('<!doctype html><html><body>');
 setTimeout(()=>response.end(Buffer.from('<p>gB</p></body></html>')),300);
};

test('a streamed page is sent in one piece once it has ended, with its length', async () => {
 const {server,port}=await serving(streamed);
 const parts=await raw(port);
 server.close();
 const text=parts.map(part=>part.text).join('');
 assert.ok(parts[0].after>=250,`nothing is sent before the page ends: the first bytes came after ${Math.round(parts[0].after)} ms`);
 assert.match(text,/^HTTP\/1\.1 200 OK\r\n/);
 assert.match(text,/\r\ncontent-length: 50\r\n/i,'the whole body\'s length, not chunks');
 assert.match(text,/\r\nX-Frame-Options: SAMEORIGIN\r\n/,'a wrapper over it still writes its head');
 assert.ok(text.endsWith('\r\n\r\n<!doctype html><html><body><p>gB</p></body></html>'));
});

test('without the hold the head goes out at once, which a frozen candidate cuts', async () => {
 const {server,port}=await serving(streamed,false);
 const parts=await raw(port);
 server.close();
 assert.ok(parts[0].after<250,`the head is sent before the page ends (${Math.round(parts[0].after)} ms)`);
});

test('a process that dies part-way through a held page has sent nothing at all', async () => {
 const {server,port}=await serving(response=>{
  response.writeHead(200,{'content-type':'text/html'});
  response.write('<!doctype html>');
  setTimeout(()=>response.socket?.destroy(),100);
 });
 const parts=await raw(port);
 server.close();
 assert.deepEqual(parts,[],'no byte reached the gateway, so it may send the read to A');
});

test('a head written by hand keeps its status and headers, and every form of write and end is taken', async () => {
 const {server,port}=await serving(response=>{
  response.writeHead(404,'Gone Away',{'content-type':'text/plain','x-made':'by-hand'});
  let called=0;
  response.write('one,',()=>{ called++; });
  response.write(Buffer.from('two,'));
  response.write(new TextEncoder().encode('three,'));
  response.write('666f7572','hex');
  response.end(',five','utf8',()=>{ called++; assert.equal(called,2); });
 });
 const text=(await raw(port)).map(part=>part.text).join('');
 server.close();
 assert.match(text,/^HTTP\/1\.1 404 Gone Away\r\n/);
 assert.match(text,/\r\nx-made: by-hand\r\n/);
 assert.match(text,/\r\ncontent-length: 23\r\n/i);
 assert.ok(text.endsWith('\r\n\r\none,two,three,four,five'));
});

test('a head that brings its own headers, as an object or a list, is sent as it was asked with one length', async () => {
 for(const headers of [{'content-length':'5','x-own':'1'},['Content-Length','5','x-own','1']]) {
  const {server,port}=await serving(response=>{ response.writeHead(200,/** @type {any} */ (headers)); response.write('he'); response.end('llo'); });
  const text=(await raw(port)).map(part=>part.text).join('');
  server.close();
  assert.equal(text.match(/content-length/gi)?.length,1,text);
  assert.match(text,/\r\nx-own: 1\r\n/i);
  assert.ok(text.endsWith('\r\n\r\nhello'));
 }
});

test('an answer with no body carries no length of one', async () => {
 const {server,port}=await serving(response=>{ response.writeHead(304,{etag:'"a"'}); response.end(); });
 const text=(await raw(port)).map(part=>part.text).join('');
 server.close();
 assert.match(text,/^HTTP\/1\.1 304 Not Modified\r\n/);
 assert.doesNotMatch(text,/content-length/i);
 const head=await serving(response=>{ response.writeHead(200,{'content-length':'12'}); response.end(); });
 const answered=(await raw(head.port,'HEAD')).map(part=>part.text).join('');
 head.server.close();
 assert.match(answered,/\r\ncontent-length: 12\r\n/i,'a HEAD answer keeps the length it names');
 await sleep(0);
});
