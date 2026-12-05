import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { planBoardTokens, tokensFile } from '../scripts/plan-board-tokens.mjs';
import { frameReader } from '../addons/plan-board/frames.mjs';
import { connectionPool, openConnection } from '../addons/plan-board/postgres.mjs';
import { createServer as listen } from 'node:net';

// The Plan board Add-on (#1366, ADR 0045) as a running program: it answers only what came through gtmworks's gate, which
// carries the install's gate key and who the person is, and gives the missing page to anything else, on a page, an API
// route and a socket. Its database (#1368) is one nothing answers here: what does not need it answers, and what does is
// 503 until it is reached (tests/plan-board-board.spec.ts runs it on the local database, through gtmworks's gate).
const key=randomBytes(32).toString('hex');
const port=18000+Math.floor(Math.random()*1000);
const nowhere='postgres://plan_board:never@127.0.0.1:9/postgres';
let addon;
before(async()=>{
 addon=spawn(process.execPath,['addons/plan-board/server.mjs'],{env:{...process.env,PLAN_BOARD_KEY:key,PLAN_BOARD_DATABASE_URL:nowhere,PORT:String(port),HOST:'127.0.0.1'},stdio:['ignore','pipe','ignore']});
 await new Promise((resolve,reject)=>{ addon.stdout.on('data',data=>{ if(String(data).includes('listening')) resolve(); }); addon.once('exit',code=>reject(new Error(`the Add-on exited with ${code}`))); });
});
after(()=>{ addon?.kill(); });

const person='20000000-0000-0000-0000-000000000004', company='10000000-0000-0000-0000-000000000001';
const gate=(over={})=>({'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,'x-gtmworks-role':'viewer',
 'x-gtmworks-language':'en','x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs-learning/plan/addon',...over});
const ask=(path,headers={},init={})=>fetch(`http://127.0.0.1:${port}${path}`,{headers,...init});
const board='0b0a0000-0000-4000-8000-000000000001';
/** The status an upgrade to the Add-on's socket is answered with, and its first frame's text when it opened. */
function upgrade(headers) {
 return new Promise((resolve,reject)=>{
  const offered=randomBytes(16).toString('base64');
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':offered,...headers}});
  asked.on('upgrade',(answer,socket,early)=>{
   // RFC 6455's accept for the key offered, as a browser checks it before it opens the socket.
   assert.equal(answer.headers['sec-websocket-accept'],createHash('sha1').update(`${offered}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64'));
   // The first frame (an unmasked text frame under 126 bytes) may come with the upgrade answer itself, in `early`, or
   // after it, whole or in parts.
   let got=early;
   const whole=()=>{
    if(got.length<2||got.length<2+(got[1]&0x7f)) return;
    socket.destroy();
    resolve({status:101,said:got.subarray(2,2+(got[1]&0x7f)).toString('utf8')});
   };
   socket.on('data',data=>{ got=Buffer.concat([got,data]); whole(); });
   whole();
  });
  asked.on('response',answer=>{ answer.resume(); resolve({status:answer.statusCode}); });
  asked.on('error',reject);
  asked.end();
 });
}

test('through the gate the Add-on serves its page in the person\'s language, its API answers who the gate said they are, and its socket opens',async()=>{
 const home=await ask('/',gate());
 assert.equal(home.status,200);
 const html=await home.text();
 assert.match(html,/<html lang="en" dir="ltr"/);
 assert.match(html,/<base href="\/c\/rs-learning\/plan\/addon\/">/);
 assert.match(html,/Plan boards/);
 const arabic=await (await ask(`/b/${board}`,gate({'x-gtmworks-language':'ar','x-gtmworks-role':'manager'}))).text();
 assert.match(arabic,/<html lang="ar" dir="rtl"/);
 assert.match(arabic,/دورك هنا: مدير/);
 const me=await ask('/api/me',gate({'x-gtmworks-role':'contributor'}));
 assert.deepEqual({...await me.json(),version:undefined},{person,company,role:'contributor',language:'en',version:undefined});
 assert.deepEqual(await upgrade(gate()),{status:101,said:JSON.stringify({kind:'hello',role:'viewer'})});
});

test('a request that skips the gate gets the missing page, on a page, an API route and a socket',async()=>{
 const skips={
  'no key':{...gate(),'x-gtmworks-gate':undefined},
  'another key':gate({'x-gtmworks-gate':randomBytes(32).toString('hex')}),
  'no person':{...gate(),'x-gtmworks-person':undefined},
  'a Role that is none':gate({'x-gtmworks-role':'admin'}),
  'an address outside a Company':gate({'x-forwarded-prefix':'/elsewhere'}),
 };
 for(const [how,raw] of Object.entries(skips)) {
  const headers=Object.fromEntries(Object.entries(raw).filter(([,value])=>value!==undefined));
  for(const path of ['/',`/b/${board}`,'/api/me','/api/boards',`/api/boards/${board}`,'/app.js']) {
   const answer=await ask(path,headers);
   assert.equal(answer.status,404,`${how}: ${path}`);
   assert.equal(await answer.text(),'Not found');
  }
  assert.deepEqual(await upgrade(headers),{status:404},`${how}: the socket`);
 }
});

test('the board\'s reads and writes wait for its database, and a Viewer\'s write is refused before it is asked',async()=>{
 for(const path of ['/api/boards',`/api/boards/${board}`,`/api/boards/${board}/activity`]) {
  const answer=await ask(path,gate({'x-gtmworks-role':'owner'}));
  assert.deepEqual([answer.status,await answer.json()],[503,{error:'notReady'}],path);
 }
 const write=(role,method,path)=>ask(path,{...gate({'x-gtmworks-role':role}),'content-type':'application/json'},{method,body:JSON.stringify({name:'Ideas'})});
 for(const [method,path] of [['POST','/api/boards'],['POST',`/api/boards/${board}/lists`],['PATCH',`/api/lists/${board}`],['POST',`/api/lists/${board}/cards`],['PATCH',`/api/cards/${board}`]]) {
  const refused=await write('viewer',method,path);
  assert.deepEqual([refused.status,await refused.json()],[403,{error:'readOnly'}],`${method} ${path} as a Viewer`);
  assert.equal((await write('contributor',method,path)).status,503,`${method} ${path} as a Contributor`);
 }
 // A board page is the page whatever the board: the board itself is read by its script.
 const page=await ask(`/b/${board}`,gate());
 assert.equal(page.status,200);
 assert.match(await page.text(),new RegExp(`data-board="${board}"`));
 assert.equal((await ask('/b/not-a-board',gate())).status,404);
});

test('a socket that sends a frame larger than the Add-on keeps is closed as too big, and the Add-on still answers',{timeout:10000},async()=>{
 const closed=await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('upgrade',(_answer,socket,early)=>{
   let got=early;
   socket.on('data',data=>{ got=Buffer.concat([got,data]); });
   socket.on('close',()=>resolve(got));
   // A masked text frame that says its payload is 1 GiB, and its first bytes.
   const head=Buffer.alloc(14); head[0]=0x81; head[1]=0x80|127; head.writeBigUInt64BE(1n<<30n,2); randomBytes(4).copy(head,10);
   socket.write(Buffer.concat([head,randomBytes(1024)]));
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
 // The hello frame, then a close frame whose code is 1009 (message too big).
 const hello=2+(closed[1]&0x7f);
 assert.deepEqual([...closed.subarray(hello,hello+4)],[0x88,2,0x03,0xf1]);
 assert.equal((await ask('/api/me',gate())).status,200);
});

test('a ping whose head comes split over several reads is answered with a pong, and a close is answered with a close',{timeout:10000},async()=>{
 const said=await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('upgrade',(_answer,socket,early)=>{
   let got=early;
   socket.on('data',data=>{ got=Buffer.concat([got,data]); });
   socket.on('close',()=>resolve(got));
   const mask=randomBytes(4), payload=Buffer.from('are you there');
   const masked=Buffer.from(payload.map((byte,index)=>byte^mask[index%4]));
   const ping=Buffer.concat([Buffer.from([0x89,0x80|payload.length]),mask,masked]);
   // The ping in three writes, one byte of its head first; then a masked close with code 1000.
   socket.write(ping.subarray(0,1));
   setImmediate(()=>{ socket.write(ping.subarray(1,4)); setImmediate(()=>{
    socket.write(ping.subarray(4));
    const code=Buffer.from([0x03,0xe8]), closeMask=randomBytes(4);
    socket.write(Buffer.concat([Buffer.from([0x88,0x82]),closeMask,Buffer.from(code.map((byte,index)=>byte^closeMask[index%4]))]));
   }); });
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
 const hello=2+(said[1]&0x7f);
 const pong=said.subarray(hello);
 assert.deepEqual([pong[0],pong[1]],[0x8a,13]);
 assert.equal(pong.subarray(2,15).toString('utf8'),'are you there');
 assert.deepEqual([...pong.subarray(15,19)],[0x88,2,0x03,0xe8]);
});

/** A masked frame as a browser sends it. @param {number} opcode @param {Buffer} payload */
function browserFrame(opcode,payload) {
 const length=payload.length, mask=randomBytes(4);
 const head=length<126?Buffer.from([0x80|opcode,0x80|length]):length<65536?Buffer.from([0x80|opcode,0x80|126,length>>8,length&255]):(()=>{ const big=Buffer.alloc(10); big[0]=0x80|opcode; big[1]=0x80|127; big.writeBigUInt64BE(BigInt(length),2); return big; })();
 return Buffer.concat([head,mask,Buffer.from(payload.map((byte,index)=>byte^mask[index%4]))]);
}

test('the Add-on reads a frame of the largest size it keeps whose last bytes come in one read with a ping, and keeps no more than one such frame between reads',()=>{
 const largest=64*1024;
 const big=browserFrame(2,randomBytes(largest)), ping=browserFrame(9,Buffer.from('ok'));
 const reader=frameReader(largest);
 // All but the frame's last 14 bytes, in reads of 1000 bytes; nothing is whole yet, and no more than the frame is kept.
 for(let at=0;at<big.length-14;at+=1000) {
  const {frames,tooBig}=reader.read(big.subarray(at,Math.min(at+1000,big.length-14)));
  assert.deepEqual([frames.length,tooBig],[0,false]);
  assert.ok(reader.kept()<=largest+14,`${reader.kept()} bytes kept`);
 }
 const last=reader.read(Buffer.concat([big.subarray(big.length-14),ping]));
 assert.equal(last.tooBig,false);
 assert.deepEqual(last.frames.map(({opcode,payload})=>[opcode,payload.length]),[[2,largest],[9,2]]);
 assert.equal(last.frames[1].payload.toString('utf8'),'ok');
 assert.equal(reader.kept(),0);
});

test('the Add-on reads a frame whose head comes one byte at a time, and refuses a frame larger than it keeps as soon as its length is read',()=>{
 const reader=frameReader(64*1024);
 const ping=browserFrame(9,Buffer.from('are you there'));
 const read=[...ping].flatMap(byte=>reader.read(Buffer.from([byte])).frames);
 assert.deepEqual(read.map(({opcode,payload})=>[opcode,payload.toString('utf8')]),[[9,'are you there']]);
 // A head that says 1 GiB: refused with its first ten bytes, before any of the payload is kept.
 const huge=Buffer.alloc(10); huge[0]=0x82; huge[1]=0x80|127; huge.writeBigUInt64BE(1n<<30n,2);
 assert.deepEqual(reader.read(huge.subarray(0,9)),{frames:[],tooBig:false});
 assert.deepEqual(reader.read(huge.subarray(9)),{frames:[],tooBig:true});
 assert.equal(reader.kept(),0);
 assert.deepEqual(reader.read(randomBytes(100)),{frames:[],tooBig:true},'nothing is read after');
 // One byte over the largest is refused too; the largest itself is not.
 assert.equal(frameReader(64*1024).read(browserFrame(2,Buffer.alloc(64*1024+1))).tooBig,true);
 assert.equal(frameReader(64*1024).read(browserFrame(2,Buffer.alloc(64*1024))).tooBig,false);
});

test('when gtmworks\'s side of a socket ends, the Add-on closes its own',{timeout:10000},async()=>{
 await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('upgrade',(_answer,socket)=>{ socket.resume(); socket.on('end',resolve); socket.end(); });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
});

test('the Add-on refuses to start without the install\'s gate key, or with one that is not one, or without its database address',async()=>{
 for(const [given,database] of [['',nowhere],['short',nowhere],['g'.repeat(64),nowhere],[key,''],[key,'http://plan_board@127.0.0.1/postgres']]) {
  const started=spawn(process.execPath,['addons/plan-board/server.mjs'],{env:{...process.env,PLAN_BOARD_KEY:given,PLAN_BOARD_DATABASE_URL:database,PORT:String(port+1),HOST:'127.0.0.1'},stdio:'ignore'});
  assert.notEqual(await new Promise(resolve=>started.once('exit',resolve)),0,JSON.stringify([given,database]));
 }
});

test('each of the Add-on\'s strings is in both of its catalogues, and its look is gtmworks\'s values from DESIGN.md',()=>{
 const en=JSON.parse(readFileSync('addons/plan-board/messages/en.json','utf8')), ar=JSON.parse(readFileSync('addons/plan-board/messages/ar.json','utf8'));
 assert.deepEqual(Object.keys(ar).sort(),Object.keys(en).sort());
 // Every string its server and its page script name is in them (#1368).
 const named=[readFileSync('addons/plan-board/server.mjs','utf8'),readFileSync('addons/plan-board/public/app.js','utf8')]
  .flatMap(code=>[...code.matchAll(/\bt\('([A-Za-z]+)'/g)].map(match=>match[1]));
 assert.ok(named.length>30,`${named.length} strings named`);
 for(const name of named) assert.ok(name in en,`${name} is in the catalogues`);
 for(const [name,said] of Object.entries(ar)) assert.notEqual(said.trim(),'',name);
 assert.equal(readFileSync(tokensFile,'utf8'),planBoardTokens(),'node scripts/plan-board-tokens.mjs write');
});


test('a database that takes the connection and then says nothing is given up on, so the Add-on starts trying again', async () => {
 const sockets=[];
 const silent=listen(socket=>{ sockets.push(socket); });
 await new Promise(resolve=>silent.listen(0,'127.0.0.1',resolve));
 const {port}=/** @type {import('node:net').AddressInfo} */(silent.address());
 const started=Date.now();
 try {
  await assert.rejects(openConnection(`postgres://plan_board:x@127.0.0.1:${port}/postgres`,{signInWithin:300}),/did not sign the Add-on in in time/);
  assert.ok(Date.now()-started<5000);
 } finally { for(const socket of sockets) socket.destroy(); silent.close(); }
});

test('with the database refusing connections, every request on the pool is answered with the refusal, none left waiting', async () => {
 const closed=listen();
 await new Promise(resolve=>closed.listen(0,'127.0.0.1',resolve));
 const {port}=/** @type {import('node:net').AddressInfo} */(closed.address());
 await new Promise(resolve=>closed.close(resolve));
 const pool=connectionPool(`postgres://plan_board:x@127.0.0.1:${port}/postgres`,{size:4});
 const answers=await Promise.race([
  Promise.allSettled(Array.from({length:6},()=>pool.query('select 1'))),
  new Promise(resolve=>setTimeout(()=>resolve('still waiting'),5000)),
 ]);
 assert.notEqual(answers,'still waiting');
 assert.deepEqual(/** @type {PromiseSettledResult<unknown>[]} */(answers).map(answer=>answer.status),Array(6).fill('rejected'));
});
