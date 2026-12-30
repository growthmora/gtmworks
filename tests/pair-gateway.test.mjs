import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { docker, gatewayImage, nodeImage, present, skip } from './gateway-docker.mjs';
import { parseGatewayLog, routedConf } from '../scripts/pair-routing.mjs';
import { exactlyOnce, routedEffect } from '../scripts/pair-handoff-verdict.mjs';

// #3651: the gateway answers every page a candidate is given within the blind limit, whatever the candidate does. Each
// case runs the install's own gateway image (docker-compose.install.yml) with the very file the pair proof writes
// (scripts/pair-routing.mjs over scripts/install-nginx.conf), A and the candidate B as stand-in page processes on a
// network of their own, and makes the fault run 662c179 met (docs/measurements/pair-handoff-replay.md):
//   - a reload of the gateway cut a request sent on a connection it had kept open (the signed-out page's UND_ERR_SOCKET,
//     and the Plan board gate's own read cut at a commit, answered 404);
//   - a candidate killed half-way through a page: the gateway, speaking HTTP/1.0 to it, read the close as the page's end
//     and passed a cut page on as a whole 200 naming no build;
//   - a frozen candidate held a page until it was retired, 1.5 s and more: the gateway cannot tell it from a slow one,
//     so a page it holds goes on to A the moment it is killed (scripts/pair-route-back.mjs kills it first), and a page a
//     slow but working candidate takes long over is still its own;
//   - a stopping candidate ended the page it was rendering for A to render again (lib/graceful-close.mjs).
// It needs Docker: on CI a missing daemon fails it; elsewhere it is skipped, saying why.

const root=resolve(import.meta.dirname,'..');
const run=`pair-gateway-${process.pid}`;
const sleep=(/** @type {number} */ ms)=>new Promise(done=>setTimeout(done,ms));
/** A docker call that leaves the event loop free while the daemon acts, as a page's answer waits on it. */
const dockerAsync=(/** @type {string[]} */ ...args)=>new Promise((done,failed)=>execFile('docker',args,error=>error?failed(error):done()));

// A page process: `/sign-in` answers a page naming its build (gA or gB). The candidate is a page process
// (GTMWORKS_WEB_ROLE=page), which sends each answer whole as gtmworks's web server does (lib/whole-answer.mjs, #3687);
// A is the owner and streams. `?ms=N&on=gB` waits N ms on that build only;
// `?split=N` sends the head and the page's start at once and the rest, with the build, N ms later; `/seen` lists the
// marks (`?mark=`) it was asked. It stops as gtmworks's web server stops (lib/graceful-close.mjs).
const standIn=`
import { createServer } from 'node:http';
import { drainOnClose } from '/lib/graceful-close.mjs';
import { holdsState } from '/lib/web-role.mjs';
import { holdWhole } from '/lib/whole-answer.mjs';
const id=process.env.IDENTITY, seen=[], page=!holdsState();
const server=createServer((asked,answer)=>{
 if(page) holdWhole(answer);
 const url=new URL(asked.url,'http://x'), mark=url.searchParams.get('mark');
 if(mark) seen.push(mark);
 if(url.pathname==='/seen') return answer.end(JSON.stringify(seen));
 asked.resume(); asked.on('end',()=>{
  const split=Number(url.searchParams.get('split')||0);
  if(split) { answer.writeHead(200,{'content-type':'text/html'}); answer.write('<!doctype html><html><body>'+'x'.repeat(2000)); setTimeout(()=>answer.end('<p>'+id+'</p></body></html>'),split); return; }
  const ms=url.searchParams.get('on')===id?Number(url.searchParams.get('ms')||0):0;
  setTimeout(()=>{ answer.writeHead(200,{'content-type':'text/html'}); answer.end('<!doctype html><p>'+id+'</p>'); },ms);
 });
});
const stopping=drainOnClose(server);
server.listen(Number(process.env.PORT));
process.on('SIGTERM',()=>{ void stopping.close().then(()=>process.exit(0)); });
`;

let folder='', port=0, candidate='';
/** The gateway's file for the candidate at its address, written where the gateway reads it, and reloaded. */
const routeTo=(/** @type {string} */ address,/** @type {object} */ more={})=>{
 writeFileSync(join(folder,'default.conf'),routedConf(readFileSync(join(root,'scripts/install-nginx.conf'),'utf8'),{page:address,builds:{gA:'web',gB:address},...more}));
};
const reload=()=>docker('exec',`${run}-gateway`,'nginx','-s','reload');
/** The gateway's worker processes now, by PID. A reload's old workers stay until their requests end, and keep the
 * routing and the candidate failures they already held (`max_fails=1 fail_timeout=10s`, scripts/pair-routing.mjs). */
const workers=()=>new Set(docker('top',`${run}-gateway`,'-eo','pid,args').split('\n').map(line=>/^\s*(\d+)\s+.*nginx: worker process/.exec(line)?.[1]).filter(Boolean));
/** A page asked through the gateway as a browser asks it, on a fresh connection: its status, the build it names and how
 * long it waited, or the error that ended it. `afterHead` runs once its head has arrived, before its body is read. */
async function page(/** @type {string} */ path,/** @type {RequestInit} */ init={},/** @type {() => void} */ afterHead=()=>{}) {
 const at=performance.now();
 try {
  const answer=await fetch(`http://127.0.0.1:${port}${path}`,{signal:AbortSignal.timeout(20000),...init});
  afterHead();
  const text=await answer.text();
  return {status:answer.status,build:/g[AB]/.exec(text)?.[0]??null,took:performance.now()-at};
 } catch(error) { return {error:String(/** @type {any} */ (error).cause?.code??/** @type {any} */ (error).message),took:performance.now()-at}; }
}
/** A stand-in page process on the run's network. */
const startPage=(/** @type {string} */ name,/** @type {string} */ identity,/** @type {string[]} */ alias=[],role='owner')=>docker('run','-d','--name',name,'--network',run,...alias,'-e',`IDENTITY=${identity}`,'-e','PORT=3000','-e',`GTMWORKS_WEB_ROLE=${role}`,
 '-v',`${join(folder,'stand-in.mjs')}:/stand-in.mjs:ro`,...['graceful-close','web-role','whole-answer'].flatMap(file=>['-v',`${join(root,`lib/${file}.mjs`)}:/lib/${file}.mjs:ro`]),/** @type {string} */ (nodeImage),'node','/stand-in.mjs');
/** A fresh candidate B for a case, routed to at its address: a page process, or one that streams as the owner does. */
async function freshCandidate(role='page') {
 spawnSync('docker',['rm','-f',`${run}-candidate`],{stdio:'ignore'});
 startPage(`${run}-candidate`,'gB',[],role);
 candidate=docker('inspect','-f',`{{(index .NetworkSettings.Networks "${run}").IPAddress}}`,`${run}-candidate`);
 // A container's start, not a case: on a loaded machine (the fast loop's parallel steps) it can take more than five seconds.
 // The gateway is routed to the candidate only once it listens, asked from A's container over the run's network: a
 // request the gateway tried on it before then would mark it failed for ten seconds in that one nginx worker
 // (max_fails=1, scripts/pair-routing.mjs), and a case's page reaching that worker would go straight to A (#3751).
 const listening=()=>spawnSync('docker',['exec',`${run}-web`,'wget','-qO-','-T','1',`http://${candidate}:3000/seen`],{stdio:'ignore'}).status===0;
 for(const end=Date.now()+30000;!listening();await sleep(50)) if(Date.now()>end) throw new Error('the candidate never listened');
 routeTo(candidate);
 await reloaded();
 for(const end=Date.now()+30000;Date.now()<end;) { if((await page('/sign-in')).build==='gB') return; await sleep(50); }
 throw new Error('the candidate never served');
}
/** The gateway reloaded, and only its new workers left. */
async function reloaded() {
 const oldWorkers=workers();
 reload();
 // Wait for the reload's old workers to finish: a worker from before it can still hold the candidate's address failed
 // from a case before this one (Docker gives the new candidate the address the last one freed), so freshCandidate
 // cannot stop at the first gB an old unmarked worker answers (#3751, #4111).
 const oldGone=()=>{ const now=workers(); return [...oldWorkers].every(pid=>!now.has(pid)); };
 for(const end=Date.now()+30000;!oldGone();await sleep(50)) if(Date.now()>end) throw new Error('the gateway kept its old workers');
}

before(async () => {
 if(skip) return;
 assert.ok(gatewayImage&&nodeImage,'the gateway and node images are pinned');
 present(gatewayImage); present(nodeImage);
 folder=mkdtempSync(join(tmpdir(),'pair-gateway-'));
 writeFileSync(join(folder,'stand-in.mjs'),standIn);
 writeFileSync(join(folder,'real-ip.conf'),'');
 docker('network','create',run);
 startPage(`${run}-web`,'gA',['--network-alias','web']);
 routeTo('127.0.0.1');
 docker('run','-d','--name',`${run}-gateway`,'--network',run,'-p','127.0.0.1::8080','-v',`${folder}:/etc/nginx/conf.d:ro`,'-v',`${join(folder,'real-ip.conf')}:/etc/nginx/gtmworks-real-ip.conf:ro`,gatewayImage);
 port=Number(docker('port',`${run}-gateway`,'8080/tcp').split('\n')[0].split(':').pop());
 await freshCandidate();
});
after(() => {
 if(skip) return;
 spawnSync('docker',['rm','-f',`${run}-gateway`,`${run}-web`,`${run}-candidate`],{stdio:'ignore'});
 spawnSync('docker',['network','rm',run],{stdio:'ignore'});
 if(folder) rmSync(folder,{recursive:true,force:true});
});

/** The marks the candidate was asked with so far, from A's container over the run's network, or null when it refuses. The
 * event loop stays free meanwhile, as the pages in flight are sent and timed on it. */
const candidateSeen=()=>new Promise((/** @type {(marks:string[]|null)=>void} */ done)=>execFile('docker',['exec',`${run}-web`,'wget','-qO-','-T','1',`http://${candidate}:3000/seen`],(error,answer)=>done(error?null:JSON.parse(answer))));
/** Waits until the candidate holds the requests with these marks. A freeze or a kill at a fixed time after the ask landed,
 * on a busy machine, before the request had come or after its answer had gone (#4182). */
async function reached(/** @type {string[]} */ ...marks) {
 for(const end=Date.now()+20000;!await candidateSeen().then(seen=>marks.every(mark=>seen?.includes(mark)));await sleep(25)) if(Date.now()>end) assert.fail(`the candidate never received ${marks.join(', ')}`);
}

/** Two requests on one connection, as an HTTP/1.1 client sends them: the second on the same connection only when the
 * first answer kept it open, a new one otherwise. `between` runs between them. Each answer's status line, or null when
 * the connection ended with none. */
async function twoInARow(/** @type {() => Promise<void>} */ between) {
 const asked='GET /sign-in HTTP/1.1\r\nHost: gateway\r\n\r\n';
 const open=()=>{ const socket=connect(port,'127.0.0.1'); let text=''; socket.on('data',chunk=>{ text+=chunk; }); socket.on('error',()=>null); return {socket,read:()=>text}; };
 const answered=async(/** @type {{read:()=>string,socket:import('node:net').Socket}} */ connection,/** @type {number} */ from)=>{
  for(const end=Date.now()+3000;Date.now()<end;) { const text=connection.read().slice(from); if(/<\/p>/.test(text)||connection.socket.destroyed||connection.socket.readableEnded) break; await sleep(10); }
  return connection.read().slice(from);
 };
 const first=open(); first.socket.write(asked);
 const one=await answered(first,0);
 const kept=!/^connection: close/im.test(one.split('\r\n\r\n')[0]);
 await between();
 const second=kept?first:open();
 const from=kept?one.length:0;
 second.socket.write(asked);
 const two=await answered(second,from);
 first.socket.destroy(); second.socket.destroy();
 return [one,two].map(text=>/^HTTP\/1\.1 (\d{3})/.exec(text)?.[1]??null);
}

test('a reload of the gateway never cuts a request: no connection is kept open for one to be sent on', { skip }, async () => {
 const [one,two]=await twoInARow(async()=>{ reload(); await sleep(300); });
 assert.equal(one,'200');
 assert.equal(two,'200','the request after the reload is answered, never cut with none');
 // And under load: clients that keep asking, through twenty reloads, never see a request cut.
 let asking=true; const answers=[];
 const client=async()=>{ while(asking) answers.push(await page('/sign-in')); };
 const clients=[client(),client(),client(),client()];
 for(let reloads=0;reloads<20;reloads++) { await sleep(60); reload(); }
 asking=false; await Promise.all(clients);
 assert.deepEqual(answers.filter(answer=>answer.status!==200),[],`${answers.length} requests through 20 reloads, none cut`);
});

test('a candidate killed half-way through a page: the cut page is never passed on as a whole one naming no build', { skip }, async () => {
 // A page process sends nothing until its page is whole (the next case): this is the gateway's own guarantee, for an
 // upstream that streams.
 await freshCandidate('owner');
 // Killed once the page's head and start have reached the browser, so it is surely half-way: the rest is held 10 s, far
 // past any kill, so a slow runner can neither kill it before the request reaches it (A would answer it) nor after the
 // page has ended (it would answer whole), as a kill at a fixed time could (#3683).
 let killed=false;
 const answer=await page('/sign-in?split=10000',{},()=>{ docker('kill',`${run}-candidate`); killed=true; });
 assert.ok(killed,`the candidate was killed half-way: ${JSON.stringify(answer)}`);
 assert.ok(!('status' in answer&&answer.status===200&&answer.build===null),`a whole 200 naming no build: ${JSON.stringify(answer)}`);
 assert.ok('error' in answer,'the page the candidate was cut off in is a failed request, as it was');
});

test('a candidate frozen after a page\'s head was ready: a page process\'s read goes on to A whole, where a streamed one was cut (#3687)', { skip }, async () => {
 /** A page whose head and start are ready at once and whose rest is held 10 s: the candidate freezes once it holds the
  * request and is killed 400 ms later, as the route back kills a frozen candidate. */
 const frozen=async(/** @type {string} */ role,/** @type {string} */ path,/** @type {RequestInit} */ init={})=>{
  await freshCandidate(role);
  const mark=`frozen-${process.pid}`;
  const asked=page(`${path}?split=10000&mark=${mark}`,init);
  await reached(mark);
  docker('pause',`${run}-candidate`);
  await sleep(400);
  docker('kill',`${run}-candidate`);
  return asked;
 };
 // The sign-in page, and a Member's Company page asked signed in (Hermes on #3687: the cut hit both).
 const visits=[['the sign-in page','/sign-in',{}],['a Member\'s Company page','/c/acme-1/home',{headers:{cookie:'sb-gtmworks-auth-token=base64-member'}}]];
 for(const [what,path,init] of /** @type {[string,string,RequestInit][]} */ (visits)) {
  // The code before: the candidate streamed, so its head had gone out and nginx could not send the read again.
  const streamed=await frozen('owner',path,init);
  assert.ok('error' in streamed||streamed.build!=='gA',`${what}: a streamed page is cut, not answered by A: ${JSON.stringify(streamed)}`);
  // A page process had sent nothing: the read goes on to A and the visitor gets the whole page.
  const held=await frozen('page',path,init);
  assert.deepEqual(['status' in held&&held.status,'build' in held&&held.build],[200,'gA'],`${what}: answered by A: ${JSON.stringify(held)}`);
 }
});

test('a frozen candidate: a read it holds goes on to A the moment it is killed, a write it holds never does, and a slow candidate keeps its page', { skip }, async () => {
 await freshCandidate();
 // A page a working candidate takes 900 ms over is its own: no limit of the gateway hands it to A to render again.
 const slow=await page('/sign-in?ms=900&on=gB');
 assert.deepEqual([slow.status,slow.build],[200,'gB'],'a slow candidate answers its own page');
 // In flight on the candidate when it freezes: a read naming no build, and a write, each held longer than the freeze.
 const read=`read-${process.pid}`, mark=`write-${process.pid}`;
 const held=page(`/sign-in?ms=10000&on=gB&mark=${read}`);
 const write=page(`/sign-in?ms=10000&on=gB&mark=${mark}`,{method:'POST',body:'{}'});
 await reached(read,mark);
 docker('pause',`${run}-candidate`);
 await sleep(400);
 // The kill runs beside the read, so the read's answer is timed from when the kill took effect: the docker call takes
 // its own while to return, and that is Docker's time, not the gateway's (#3836). The read is held until the kill starts.
 const killStarted=performance.now();
 const killReturned=new Promise((done,failed)=>execFile('docker',['kill',`${run}-candidate`],error=>error?failed(error):done(performance.now())));
 const [[answer,answered],killedAt]=await Promise.all([held.then(answer=>/** @type {const} */ ([answer,performance.now()])),killReturned]);
 assert.deepEqual([answer.status,answer.build],[200,'gA'],'the read it held is answered by A');
 assert.ok(answered>killStarted,'the frozen candidate held the read until it was killed');
 const afterKill=answered-killedAt;
 assert.ok(afterKill<500,`answered ${Math.round(afterKill)} ms after the kill took effect`);
 assert.notEqual((await write).build,'gA');
 assert.ok(!JSON.parse(docker('exec',`${run}-web`,'wget','-qO-','http://127.0.0.1:3000/seen')).includes(mark),'A never received the write');
});

test('a stopping candidate finishes the page it was rendering, and its next visit goes to A at once', { skip }, async () => {
 await freshCandidate();
 const mark=`stopping-${process.pid}`;
 const rendering=page(`/sign-in?ms=3000&on=gB&mark=${mark}`);
 let drawn=false; void rendering.then(()=>{ drawn=true; });
 await reached(mark);
 docker('kill','-s','TERM',`${run}-candidate`);
 // It takes no new connection once it has read the signal.
 for(const end=Date.now()+2000;await candidateSeen();await sleep(25)) if(Date.now()>end) assert.fail('the stopping candidate still takes connections');
 const next=await page('/sign-in');
 assert.deepEqual([next.build],['gA'],'a refused connection goes on to A');
 assert.ok(!drawn,`the next visit waited ${Math.round(next.took)} ms, for the page the candidate was rendering`);
 const answer=await rendering;
 assert.deepEqual([answer.status,answer.build],[200,'gB'],'the page it was rendering reaches its visitor from the build that drew it, not rendered again by A');
});

test('the gateway\'s line of a page a frozen candidate held names each destination with its own times: how long the candidate held it, then A (#3672)', { skip }, async () => {
 await freshCandidate();
 const mark=`stages-${process.pid}`;
 const held=page(`/sign-in?ms=10000&on=gB&pair=${mark}&mark=${mark}`);
 await reached(mark);
 await dockerAsync('pause',`${run}-candidate`);
 await sleep(500);
 await dockerAsync('kill',`${run}-candidate`);
 const answer=await held;
 assert.deepEqual([answer.status,answer.build],[200,'gA'],'A answers the page the candidate held');
 const line=docker('exec',`${run}-gateway`,'cat','/var/log/nginx/pair-proof.log').split('\n').map(text=>text.split('|')).find(fields=>fields[4]===mark);
 assert.ok(line,'the gateway logged the page');
 // $upstream_addr, then the three times of each destination, in its order (scripts/pair-routing.mjs logFormat).
 const addresses=line[5];
 const [connect,head,answered]=line.slice(15,18).map(field=>field.split(/[ ,]+/).filter(Boolean).map(Number));
 assert.equal(addresses.split(/[ ,]+/).filter(Boolean).length,2,`tried the candidate, then A: ${addresses}`);
 assert.equal(connect.length,2); assert.equal(head.length,2);
 assert.ok(answered[0]>=0.5,`the candidate held it ${answered[0]} s, from before the freeze to the kill`);
 assert.ok(answered[1]<0.3,`A drew it in ${answered[1]} s`);
 // The client's own wait, not the gateway's `$request_time`: that is wall-clock time, so a clock step during the page
 // logs it as 0.000; the client's elapsed time is monotonic.
 const waited=answer.took/1000;
 assert.ok(Math.abs(answered[0]+answered[1]-waited)<0.15,`the two add up to the page's wait: ${answered.join('+')} against ${waited.toFixed(3)}`);
});

test('the pages back on the owner, the candidate kept for its own tabs: a page\'s own socket goes to the build it names, every other socket to the owner (#5321)', { skip }, async () => {
 await freshCandidate();
 /** An upgrade as a browser asks it: the build of the page process that answered it. */
 const socket=(/** @type {string} */ path)=>new Promise((done,failed)=>{
  const asked=request(`http://127.0.0.1:${port}${path}`,{headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':'cGFpci1nYXRld2F5LTEyMw=='}},answer=>{ let text=''; answer.on('data',chunk=>{ text+=chunk; }); answer.on('end',()=>done(/g[AB]/.exec(text)?.[0]??null)); });
  asked.on('error',failed); asked.end();
 });
 /** The gateway's lines of the candidate's page's sockets marked `mark`, judged as the proof judges what a kept tab asked. */
 const judged=(/** @type {string} */ mark)=>{
  const lines=parseGatewayLog(docker('exec',`${run}-gateway`,'cat','/var/log/nginx/pair-proof.log'),new Map([[candidate,'candidate']])).filter(line=>line.pair===mark&&line.identity==='gB');
  assert.equal(lines.length,1,'the gateway logged the socket with the build it names');
  return exactlyOnce([routedEffect('nothing of its build answered by A',lines,'candidate')]);
 };
 routeTo(candidate,{page:'web'});
 await reloaded();
 assert.equal((await page('/sign-in')).build,'gA','the pages are back on the owner');
 const kept=`socket-${process.pid}`;
 assert.equal(await socket(`/api/page-open?dpl=gB&pair=${kept}`),'gB','the candidate\'s own page');
 assert.equal(await socket('/api/page-open?dpl=gA'),'gA','the owner\'s own page');
 assert.equal(await socket('/api/page-open?dpl=gC'),'gA','a build neither is: the owner, as on an install');
 assert.equal(await socket('/api/board/events?dpl=gB'),'gA','a board\'s socket is the owner\'s, whatever it names');
 assert.equal(judged(kept).verdict,'pass');
 // The broken fixture: that socket left on the owner, as it was before.
 routeTo(candidate,{page:'web',socketByBuild:false});
 await reloaded();
 const stray=`stray-${process.pid}`;
 assert.equal(await socket(`/api/page-open?dpl=gB&pair=${stray}`),'gA');
 const caught=judged(stray);
 assert.equal(caught.verdict,'fail');
 assert.deepEqual(/** @type {any} */(caught).lines,[{path:'/api/page-open',build:'gB',answeredBy:['another address']}],'the evidence says which request it was, and no address');
});
