import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { planBoardTokens, tokensFile } from '../scripts/plan-board-tokens.mjs';

// The Plan board Add-on (#1366, ADR 0045) as a running program: it answers only what came through gtmworks's gate, which
// carries the install's gate key and who the person is, and gives the missing page to anything else, on a page, an API
// route and a socket.
const key=randomBytes(32).toString('hex');
const port=18000+Math.floor(Math.random()*1000);
let addon;
before(async()=>{
 addon=spawn(process.execPath,['addons/plan-board/server.mjs'],{env:{...process.env,PLAN_BOARD_KEY:key,PORT:String(port),HOST:'127.0.0.1'},stdio:['ignore','pipe','inherit']});
 await new Promise((resolve,reject)=>{ addon.stdout.on('data',data=>{ if(String(data).includes('listening')) resolve(); }); addon.once('exit',code=>reject(new Error(`the Add-on exited with ${code}`))); });
});
after(()=>{ addon?.kill(); });

const person='20000000-0000-0000-0000-000000000004', company='10000000-0000-0000-0000-000000000001';
const gate=(over={})=>({'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,'x-gtmworks-role':'viewer',
 'x-gtmworks-language':'en','x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs-learning/plan/addon',...over});
const ask=(path,headers={})=>fetch(`http://127.0.0.1:${port}${path}`,{headers});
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
 const arabic=await (await ask('/b/sample',gate({'x-gtmworks-language':'ar','x-gtmworks-role':'manager'}))).text();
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
  for(const path of ['/','/b/sample','/api/me','/app.js']) {
   const answer=await ask(path,headers);
   assert.equal(answer.status,404,`${how}: ${path}`);
   assert.equal(await answer.text(),'Not found');
  }
  assert.deepEqual(await upgrade(headers),{status:404},`${how}: the socket`);
 }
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

test('a frame of the largest size the Add-on keeps, its last bytes and a ping in one read, is taken and the ping answered',{timeout:10000},async()=>{
 const said=await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('upgrade',(_answer,socket,early)=>{
   let got=early;
   socket.on('data',data=>{ got=Buffer.concat([got,data]); if(got.includes(Buffer.from([0x8a,2]))) { socket.destroy(); resolve(got); } });
   socket.on('close',()=>resolve(got));
   // A masked binary frame of 64 KiB, then a masked ping: all but the frame's last 14 bytes go first, the rest with the ping.
   const head=Buffer.alloc(14); head[0]=0x82; head[1]=0x80|127; head.writeBigUInt64BE(BigInt(64*1024),2); randomBytes(4).copy(head,10);
   const big=Buffer.concat([head,randomBytes(64*1024)]);
   const pingMask=randomBytes(4);
   const ping=Buffer.concat([Buffer.from([0x89,0x82]),pingMask,Buffer.from([0x6f^pingMask[0],0x6b^pingMask[1]])]);
   socket.write(big.subarray(0,big.length-14));
   setImmediate(()=>socket.write(Buffer.concat([big.subarray(big.length-14),ping])));
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
 const hello=2+(said[1]&0x7f);
 assert.deepEqual([...said.subarray(hello,hello+4)],[0x8a,2,0x6f,0x6b],'a pong, not a close as too big');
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

test('the Add-on refuses to start without the install\'s gate key, or with one that is not one',async()=>{
 for(const given of ['','short','g'.repeat(64)]) {
  const started=spawn(process.execPath,['addons/plan-board/server.mjs'],{env:{...process.env,PLAN_BOARD_KEY:given,PORT:String(port+1),HOST:'127.0.0.1'},stdio:'ignore'});
  assert.notEqual(await new Promise(resolve=>started.once('exit',resolve)),0,JSON.stringify(given));
 }
});

test('each of the Add-on\'s strings is in both of its catalogues, and its look is gtmworks\'s values from DESIGN.md',()=>{
 const en=JSON.parse(readFileSync('addons/plan-board/messages/en.json','utf8')), ar=JSON.parse(readFileSync('addons/plan-board/messages/ar.json','utf8'));
 assert.deepEqual(Object.keys(ar).sort(),Object.keys(en).sort());
 for(const [name,said] of Object.entries(ar)) assert.notEqual(said.trim(),'',name);
 assert.equal(readFileSync(tokensFile,'utf8'),planBoardTokens(),'node scripts/plan-board-tokens.mjs write');
});

