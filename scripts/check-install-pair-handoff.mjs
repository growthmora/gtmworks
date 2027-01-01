// The isolated pair handoff proof (#3502, spec #3498): on the install proof's own disposable install, through its real
// gateway, with real browser sessions and the install's own database and Plan board Add-on, it asks whether a candidate
// app generation B can be warmed privately beside the serving generation A and take new visits from it while every open
// tab, stream, Turn and job of A goes on, and be switched back without losing a write. It is a feasibility proof only:
// it enables no updater path, changes nothing outside the install it was given, and leaves that install serving A.
//
// The install proof's `pair-handoff` area (scripts/ci-install-check.sh) makes the install and its first run, the Plan
// board Add-on and the candidate image B (scripts/pair-handoff-candidate.sh), then runs this in the Playwright image on
// the install machine's own network, with the machine's Docker socket. It drives Docker through the Engine API alone:
// the candidate container, the gateway's reload, a kill or a pause, and the reads of each container's connections.
//
// What it records goes to PAIR_EVIDENCE as JSON, redacted: ids of synthetic fixtures, statuses, counts, monotonic times
// (ms since the run began), image and build ids; never a key, token, cookie, password or environment value. Each
// invariant's own observations are recorded with the check that judges them (scripts/pair-handoff-verdict.mjs), so
// `node scripts/pair-handoff-verdict.mjs <evidence>` judges a run again from them. A step that cannot be observed is
// recorded as such and judged inconclusive; nothing is assumed.
//
// #3523 and #3525 build on it. The candidate runs as a page process (GTMWORKS_WEB_ROLE=page, lib/web-role.mjs): its
// starts are audited for any effect with an active Turn, and every stateful piece (the Turn sockets, the Conversation
// and board streams, the Screen, the worker's queued job and due timer, a callback, the Add-on's mail to a local sink)
// is observed reaching its one owner once, through the gateway's own log of each synthetic identifier. Each build names
// itself (lib/build-identity.mjs), and the gateway keeps a document on the build that drew it: its files, RSC reads and
// Server Actions, before and after the switch and after rollback, a request naming a build no generation serves refused.
// #3526 makes the candidate fail: slow, unready, mismatched and dead, before the gate, between the gate and the commit,
// during the commit, just after it and after it acknowledged a write, with Turns, streams and requests in flight. Every
// switch to a candidate routes the address the gate validated with A as each request's backup, a watcher routes the
// install back to verified A on the candidate's first failure, and every write across it is read back once.
//   APP_ORIGIN, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ENGINE_KEY, PAIR_CANDIDATE_IMAGE,
//   PAIR_REPEAT_IMAGE (a second build of A's source), PLAN_BOARD_RECEIVING_SECRET, PAIR_EVIDENCE
//   (pair-handoff-evidence.json), PAIR_PROBE_MS (100), PAIR_SEED (3502), PAIR_HOLD_SECONDS (150), PAIR_BLIND_LIMIT_MS (2000),
//   PAIR_REVISION (the commit run, recorded)
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright';
import { answersRead, completeFrom, watchAnswers } from './pair-answer-whole.mjs';
import { compareBuilds, identityFrom } from './pair-build-identity.mjs';
import { connectionLives, tcpTable } from './pair-handoff-connections.mjs';
import { acknowledgedChoiceKept, acknowledgedWrite, baselineLimit, destinationsOf, evidenceFormat, failoverWitness, failureCases, faultBoundary, fixedReference, heldCases, judgeAgain, liveReadCarried, overall, ownerReadDuring, routedEffect, routedTo, strayLines, withRequests, witnessedCases } from './pair-handoff-verdict.mjs';
// #3527, the integrated replay: every observation is recorded raw, for scripts/pair-handoff-verdict.mjs to judge again from
// it: the bytes each file was served against its build's own manifest, each document's status and route, requests that
// failed before an answer and whether its code ran, the install's own rows of each comment and move (never a substring
// of a history read), both answers and both reads of competing writes, the Screen's refusals and the Owner's socket, and
// the candidate's own sockets around a fault. The run also records what it ran: the revision, both apps' images and
// builds, the pinned Add-on, the Engine, worker, gateway and database images.
import { ownerKey, ownerKeyHeader, openTurnsPath } from '../lib/open-turns-read.mjs';
import { logged, pairField, pairLogFile, readGatewayLog, routedConf as pairRoutedConf, slowServed } from './pair-routing.mjs';
import { arrangeHeld, faultOnce, reachedCandidate } from './pair-held-write.mjs';
import { routeBack } from './pair-route-back.mjs';
import { generationIn, probeThread } from './pair-probes.mjs';
import { connectDriver } from './pair-driver.mjs';
import { hostIdentity, hostIdentityFrom, identityCommand, separatePlacement } from './pair-placement.mjs';
import { runnerReader, slowRequests, startSampler } from './pair-load.mjs';
import { eventLoopPath } from '../lib/event-loop-read.mjs';

const origin=process.env.APP_ORIGIN||'http://127.0.0.1:3000';
const anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, service=process.env.SUPABASE_SERVICE_ROLE_KEY, engineKey=process.env.ENGINE_KEY;
const candidateImage=process.env.PAIR_CANDIDATE_IMAGE, repeatImage=process.env.PAIR_REPEAT_IMAGE;
const receivingSecret=process.env.PLAN_BOARD_RECEIVING_SECRET;
const evidencePath=process.env.PAIR_EVIDENCE||'pair-handoff-evidence.json';
const cadence=Number(process.env.PAIR_PROBE_MS||100);
const seed=Number(process.env.PAIR_SEED||3502);
assert.ok(anon&&service&&engineKey&&candidateImage&&repeatImage&&receivingSecret,'the two keys, ENGINE_KEY, PLAN_BOARD_RECEIVING_SECRET, PAIR_CANDIDATE_IMAGE and PAIR_REPEAT_IMAGE are set');
const project='gtmworks-install', engineName='gtmworks-engine-first', candidateName='gtmworks-pair-candidate', modelName='gtmworks-pair-model';
const nginxConf='scripts/install-nginx.conf';
// The fake model holds each Turn's answer this long, so a Turn is still working through warm-up and the switch.
const holdSeconds=Number(process.env.PAIR_HOLD_SECONDS||150);
const blindLimit=Number(process.env.PAIR_BLIND_LIMIT_MS||2000);
/** A journey request that waits longer keeps its id and its gateway line in the evidence (#5355). */
const slowOver=blindLimit/2;

// One seeded stream of numbers (mulberry32) for every choice the run makes, so a replay with the same seed makes the same.
const random=(state=>()=>{ state|=0; state=state+0x6d2b79f5|0; let t=Math.imul(state^state>>>15,1|state); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; })(seed);
const token=(/** @type {string} */ prefix)=>`${prefix}-${seed}-${Math.floor(random()*1e9).toString(36)}`;
/** A comment's request key (#3522) made from its token, so the seed fixes it as it fixes the token: uuid-shaped. @param {string} of */
const keyFrom=of=>createHash('sha256').update(of).digest('hex').replace(/^(.{8})(.{4})(.{3})(.{3})(.{12}).*$/,'$1-$2-4$3-8$4-$5');
const started=performance.now();
const now=()=>Math.round((performance.now()-started)*10)/10;
const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));
/** Calls `check` until it answers truthy or `ms` pass, then gives that answer (or null). @template T @param {()=>T|Promise<T>} check @param {number} [ms] */
const waitUntil=async(check,ms=20000)=>{ for(const end=now()+ms;now()<end;) { const found=await check(); if(found) return found; await sleep(100); } return null; };
const sha256=(/** @type {Buffer|string} */ bytes)=>createHash('sha256').update(bytes).digest('hex');
/** Every change a board stream carried (#3527), parsed whole from the socket's text: each JSON object that starts a change
 * frame, read to its balanced end, with its entry's kind, card and what it holds; a frame that does not parse is kept as
 * unreadable, never dropped. @param {string} text */
function changeFrames(text) {
 const out=[];
 for(let at=text.indexOf('{"kind":"change"');at!==-1;at=text.indexOf('{"kind":"change"',at+1)) {
  let depth=0, quoted=false, escaped=false, end=-1;
  for(let index=at;index<text.length;index++) {
   const char=text[index];
   if(quoted) { if(escaped) escaped=false; else if(char==='\\') escaped=true; else if(char==='"') quoted=false; continue; }
   if(char==='"') quoted=true; else if(char==='{') depth++; else if(char==='}'&&--depth===0) { end=index; break; }
  }
  try { const frame=JSON.parse(Buffer.from(text.slice(at,end+1),'latin1').toString('utf8')); out.push({id:String(frame.id),kind:frame.entry?.kind??null,card:frame.entry?.card??null,after:frame.entry?.after??null}); }
  catch { out.push({id:null,kind:'unreadable',card:null,after:null}); }
 }
 return out;
}

/** @type {any} */
const evidence={issue:3502,replay:3527,revision:process.env.PAIR_REVISION||null,format:evidenceFormat,seed,cadenceMs:cadence,blindLimitMs:blindLimit,holdSeconds,origin,phases:[],identities:{},journeys:{},observations:{},notes:[],errors:[],commands:{count:0,kept:[]}};
/** Every command the run makes (a Docker call, a command in a container), redacted: its words cut at 100 characters, a
 * long token (a key, a token, a hash) replaced, never an environment value; the first 600 kept, all counted (#3523). */
const command=(/** @type {string} */ where,/** @type {string[]} */ words)=>{
 evidence.commands.count++;
 if(evidence.commands.kept.length<600) evidence.commands.kept.push({at:now(),where,command:words.map(word=>String(word).replace(/[A-Za-z0-9_\-.+/=]{32,}/g,'<redacted>').replace(/\s+/g,' ').slice(0,100)).join(' ')});
};
const phase=(/** @type {string} */ name)=>{ evidence.phases.push({name,at:now()}); console.log(`[${(now()/1000).toFixed(1)}s] ${name}`); };
const note=(/** @type {string} */ text)=>{ evidence.notes.push({at:now(),text}); console.log(`[${(now()/1000).toFixed(1)}s]   ${text}`); };
/** One invariant's observations and the check that judges them. */
const observe=(/** @type {string} */ name,/** @type {string} */ check,/** @type {any[]} */ args)=>{ evidence.observations[name]={check,args}; };
/** A deliberately broken fixture: the same check, which must judge it a failure (scripts/pair-handoff-verdict.mjs caught). */
const brokenFixture=(/** @type {string} */ name,/** @type {string} */ check,/** @type {any[]} */ args)=>{ evidence.observations[`broken fixture: ${name}`]={check,args,expect:'fail'}; };
/** A control the check must hold back as inconclusive, never pass (#3755, scripts/pair-handoff-verdict.mjs heldBack). */
const heldBackControl=(/** @type {string} */ name,/** @type {string} */ check,/** @type {any[]} */ args)=>{ evidence.observations[name]={check,args,expect:'inconclusive'}; };
const save=()=>{ evidence.verdicts=judgeAgain(evidence); evidence.overall=overall(evidence.verdicts); writeFileSync(evidencePath,`${JSON.stringify(evidence,null,1)}\n`); };

// ---- Docker, through the Engine API on the machine's socket --------------------------------------------------------
/** @returns {Promise<any>} */
function docker(method,path,body,{raw=false,timeout=120000,quiet=false}={}) {
 // The host's samples (#3755), every second, are counted with the load they read, not kept as commands.
 if(!quiet) command('docker',[method,path.split('?')[0]]);
 return new Promise((resolve,reject)=>{
  const asked=httpRequest({socketPath:'/var/run/docker.sock',method,path,headers:body?{'content-type':'application/json'}:{}},answer=>{
   const chunks=[]; answer.on('data',chunk=>chunks.push(chunk));
   answer.on('end',()=>{
    const text=Buffer.concat(chunks).toString('utf8');
    if((answer.statusCode??500)>=400) return reject(new Error(`docker ${method} ${path.split('?')[0]}: ${answer.statusCode} ${text.slice(0,200)}`));
    try { resolve(raw?text:(text?JSON.parse(text):null)); } catch { resolve(text); }
   });
  });
  asked.on('error',reject);
  asked.setTimeout(timeout,()=>asked.destroy(new Error(`docker ${method} ${path} timed out`)));
  if(body) asked.write(JSON.stringify(body));
  asked.end();
 });
}
/** An exec's output: Docker streams it on the connection it takes over (an upgrade), which ends with the command. */
function execOutput(id,timeout) {
 return new Promise((resolve,reject)=>{
  const asked=httpRequest({socketPath:'/var/run/docker.sock',method:'POST',path:`/exec/${id}/start`,headers:{'content-type':'application/json',Connection:'Upgrade',Upgrade:'tcp'}});
  const timer=setTimeout(()=>{ asked.destroy(); reject(new Error(`exec ${id.slice(0,12)} timed out`)); },timeout);
  asked.on('upgrade',(_answer,socket,head)=>{
   const chunks=[head]; let done=false;
   const finish=()=>{ if(done) return; done=true; clearTimeout(timer); socket.destroy(); resolve(demultiplexed(Buffer.concat(chunks))); };
   socket.on('data',chunk=>chunks.push(chunk)); socket.on('end',finish); socket.on('close',finish); socket.on('error',finish);
  });
  asked.on('response',answer=>{ const chunks=[]; answer.on('data',chunk=>chunks.push(chunk)); answer.on('end',()=>{ clearTimeout(timer); const text=Buffer.concat(chunks).toString('utf8'); if((answer.statusCode??500)>=400) reject(new Error(`exec start: ${answer.statusCode} ${text.slice(0,200)}`)); else resolve(text); }); });
  asked.on('error',error=>{ clearTimeout(timer); reject(error); });
  asked.end(JSON.stringify({Detach:false,Tty:false}));
 });
}
/** Docker's stream with no terminal: frames of an 8-byte header (stream, then the length) and their bytes, stdout and
 * stderr together in their order. */
function demultiplexed(/** @type {Buffer} */ raw) {
 const parts=[];
 for(let at=0;at+8<=raw.length;) { const size=raw.readUInt32BE(at+4); parts.push(raw.subarray(at+8,at+8+size)); at+=8+size; }
 return Buffer.concat(parts).toString('utf8');
}
/** A command in a container: its exit code and its output (stdout and stderr together). */
async function inside(container,cmd,{env=[],timeout=120000}={}) {
 command(`in ${String(container).slice(0,12)}`,cmd);
 const {Id}=await docker('POST',`/containers/${container}/exec`,{Cmd:cmd,Env:env,AttachStdout:true,AttachStderr:true,Tty:false});
 const out=await execOutput(Id,timeout);
 const {ExitCode}=await docker('GET',`/exec/${Id}/json`);
 return {code:ExitCode,out:String(out)};
}
const serviceOf=async(/** @type {string} */ name)=>(await docker('GET',`/containers/json?filters=${encodeURIComponent(JSON.stringify({label:[`com.docker.compose.project=${project}`,`com.docker.compose.service=${name}`]}))}`))[0]?.Id??null;
const inspect=(/** @type {string} */ id)=>docker('GET',`/containers/${id}/json`).catch(()=>null);
/** Who a container is: its name, id and start, the identity an owner keeps across a switch. */
const ownerOf=async(/** @type {string|null} */ id)=>{ const found=id?await inspect(id):null; return found?.State?.Running?`${found.Name.slice(1)}:${found.Id.slice(0,12)}@${found.State.StartedAt}`:null; };
const imageOf=async(/** @type {string|null} */ id)=>(id?(await inspect(id))?.Image??null:null);
/** Every running container of the install with each of its addresses, to name a connection's other end. */
async function addressBook() {
 const book=new Map();
 for(const listed of await docker('GET','/containers/json')) {
  const found=await inspect(listed.Id);
  // A container of the install's own compose project by its service; any other (an Engine, a sandbox) by its name.
  const project=found?.Config?.Labels?.['com.docker.compose.project'];
  const name=(project==='gtmworks-install'&&found?.Config?.Labels?.['com.docker.compose.service'])||found?.Name?.slice(1)||listed.Id.slice(0,12);
  for(const network of Object.values(found?.NetworkSettings?.Networks??{})) if(network.IPAddress) book.set(network.IPAddress,name);
 }
 return book;
}
/** A container's TCP connections, read from its own /proc/net/tcp and tcp6: established and opening ones, with each end,
 * or null when the read failed (scripts/pair-handoff-connections.mjs tcpTable). The IPv4 table must be read; tcp6 may be
 * absent. */
async function connectionsOf(container) {
 return tcpTable(await inside(container,['sh','-c','cat /proc/net/tcp && { cat /proc/net/tcp6 2>/dev/null; true; }'],{timeout:10000}));
}

// ---- The install and its people ------------------------------------------------------------------------------------
const cookieName='sb-gtmworks-auth-token';
async function json(path,init={}) {
 const answer=await fetch(`${origin}${path}`,init);
 const text=await answer.text();
 assert.ok(answer.ok,`${init.method??'GET'} ${path.split('?')[0]}: HTTP ${answer.status} ${text.slice(0,200)}`);
 return text?JSON.parse(text):null;
}
const asService={apikey:service,Authorization:`Bearer ${service}`,'content-type':'application/json'};
async function sessionOf(email,password) {
 const session=await json('/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:anon,'content-type':'application/json'},body:JSON.stringify({email,password})});
 return {person:session.user.id,cookie:`${cookieName}=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`,session};
}
/** A request through the gateway as a person: status, body and how long it took. */
async function call(method,path,cookie,body,{timeout=20000,headers={}}={}) {
 const answer=await fetch(`${origin}${path}`,{method,redirect:'manual',signal:AbortSignal.timeout(timeout),headers:{...(cookie?{cookie}:{}),origin,...headers,...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const text=await answer.text();
 let parsed=text; try { parsed=text?JSON.parse(text):null; } catch { /* a page */ }
 return {status:answer.status,body:parsed,text,headers:answer.headers};
}

/** A request written by hand on its own connection through the gateway, for what fetch cannot do: its body sent in two
 * halves with `between` run in the gap (a late answer), or the connection dropped `dropAfter` ms after it was sent, its
 * answer never read (a lost acknowledgement). Resolves with the answer's status line, or `dropped`. A `between` that
 * answers false drops the connection before the second half (#3694): the request never ends, so it is never answered
 * nor stored, and it resolves `abandoned`. */
function handWritten(method,path,cookie,body,{between=null,dropAfter=null,lose=false}={}) {
 const url=new URL(origin);
 const payload=Buffer.from(JSON.stringify(body));
 return new Promise((resolve,reject)=>{
  const socket=connect(Number(url.port||80),url.hostname==='localhost'?'127.0.0.1':url.hostname);
  let answer='';
  // `lose` (#3526): the answer is never read, so the client never sees any of it, whole or in part; the connection is
  // dropped `dropAfter` ms after the request went out, and what is resolved is how many bytes of it had reached the
  // client's socket, unread (`answerBytesUnread`). The write's own effect is read back separately.
  if(!lose) socket.on('data',chunk=>{ answer+=chunk.toString('latin1'); });
  socket.on('error',error=>lose?resolve({lost:true,read:0,error:String(error.message).slice(0,60)}):reject(error));
  let abandoned=false;
  socket.on('close',()=>resolve(lose?{lost:true,read:0,answerBytesUnread:socket.bytesRead}:abandoned?'abandoned':dropAfter!==null?'dropped':answer.split('\r\n')[0]));
  socket.on('connect',async()=>{
   socket.write(`${method} ${path} HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${origin}\r\nCookie: ${cookie}\r\nContent-Type: application/json\r\nContent-Length: ${payload.length}\r\nConnection: close\r\n\r\n`);
   const half=Math.floor(payload.length/2);
   socket.write(payload.subarray(0,half));
   if(between&&(await between())===false) { abandoned=true; socket.destroy(); return; }
   socket.write(payload.subarray(half));
   if(dropAfter!==null) setTimeout(()=>socket.destroy(),dropAfter);
  });
 });
}

// ---- Which generation served an answer ------------------------------------------------------------------------------
/** @type {{A:string|null,B:string|null}} */
const builds={A:null,B:null};
/** @type {{A:Set<string>,B:Set<string>}} */
const statics={A:new Set(),B:new Set()};
/** Each build's own bytes of every script and stylesheet (#3527): path to digest, read from the build. @type {{A:Map<string,string>,B:Map<string,string>}} */
const digests={A:new Map(),B:new Map()};
/** The generation a page or RSC answer names by its build's identity (Next's deploymentId: the page's `data-dpl-id` and
 * every file it loads, `?dpl=<id>`), `mixed` when it names both, null when none. */
const generationOf=(/** @type {string} */ text)=>generationIn(text,builds);
/** The generation a static file belongs to: the one build that has it, or null when both have it. */
const staticOf=(/** @type {string} */ path)=>{ const a=statics.A.has(path), b=statics.B.has(path); return a&&!b?'A':b&&!a?'B':null; };
/** A running container's build identity (scripts/pair-build-identity.mjs), read from its own `.next` folder. */
async function buildOf(container) {
 const read=async(/** @type {string[]} */ cmd)=>(await inside(container,cmd,{timeout:30000})).out;
 const files=(await read(['find','/app/.next/static','-type','f'])).split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>line.replace('/app/.next/static/',''));
 return identityFrom(await read(['cat','/app/.next/BUILD_ID']),await read(['cat','/app/.next/server/server-reference-manifest.json']),files,await read(['cat','/app/.next/required-server-files.json']));
}
/** The bytes of each file a running build serves under `/_next/static` (#3527: scripts, stylesheets, fonts and media), from its own `.next/static`: path to digest. */
async function digestsOf(container) {
 const read=await inside(container,['sh','-c',"cd /app/.next/static && find . -type f -exec sha256sum {} +"],{timeout:60000});
 return new Map(read.out.split('\n').map(line=>line.trim().split(/\s+/)).filter(parts=>parts.length===2&&/^[0-9a-f]{64}$/.test(parts[0])).map(([digest,file])=>[`/_next/static/${file.replace(/^\.\//,'')}`,digest]));
}
/** The Server Actions' encryption key of a running build, held in memory only to look for it where it must never be
 * (#3525): never recorded, logged or written. */
const actionKeyOf=async(/** @type {string} */ container)=>{ try { return JSON.parse((await inside(container,['cat','/app/.next/server/server-reference-manifest.json'],{timeout:30000})).out).encryptionKey??null; } catch { return null; } };
/** An image's build identity without serving it: a container of it that only sleeps, read and removed. */
async function identityOfImage(image,name) {
 await docker('DELETE',`/containers/${name}?force=true`).catch(()=>null);
 const {Id}=await docker('POST',`/containers/create?name=${name}`,{Image:image,Entrypoint:['sleep','600'],Cmd:[],Labels:{'gtmworks.pair-proof':'identity'},HostConfig:{NetworkMode:'none'}});
 // The build's Server Actions key comes back beside its identity, for the exposure scan alone: kept in memory, never
 // in the evidence.
 try { await docker('POST',`/containers/${Id}/start`); return {...await buildOf(Id),key:await actionKeyOf(Id)}; }
 finally { await docker('DELETE',`/containers/${Id}?force=true`).catch(()=>null); }
}

// ---- The fake model, held Turns and the Engine ----------------------------------------------------------------------
// The model the Company's profile is pointed at for this run: an OpenAI-compatible server in a container of its own on
// the Engine's networks, which holds each streamed answer `holdSeconds` and answers with a word the run chose, so the
// Agent event a Turn delivers is identified uniquely and counted in the Engine's own session.
const modelServer=`
const http=require('node:http');
const hold=Number(process.env.HOLD||60)*1000; const asked=[];
http.createServer((request,response)=>{ let raw=''; request.on('data',c=>{raw+=c;}); request.on('end',()=>{
 if(request.url==='/asked'){ response.end(JSON.stringify(asked)); return; }
 if(request.method!=='POST'||!request.url.endsWith('/chat/completions')){ response.writeHead(404); return response.end(); }
 let body={}; try{ body=JSON.parse(raw||'{}'); }catch{}
 const text=JSON.stringify(body.messages||[]); const word=(text.match(/pair-event-[a-z0-9-]+/g)||[]).pop()||'pair-event-none';
 asked.push({at:Date.now(),word,stream:Boolean(body.stream)});
 const reply='Delivered '+word+'.'; const usage={prompt_tokens:20,completion_tokens:8,total_tokens:28};
 setTimeout(()=>{
  if(!body.stream){ response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:{role:'assistant',content:reply},finish_reason:'stop'}],usage})); }
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  const chunk=(choices,extra={})=>response.write('data: '+JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})+'\\n\\n');
  chunk([{index:0,delta:{role:'assistant',content:reply},finish_reason:null}]); chunk([{index:0,delta:{},finish_reason:'stop'}]); chunk([],{usage}); response.end('data: [DONE]\\n\\n');
 },body.stream?hold:0);
});}).listen(8080,'0.0.0.0');`;

// The local mail sink (#3523): tests/smtp-catcher.mjs on the Add-on's loopback port 2525, and on 2526 what it received,
// each mail's sender, recipients and subject only (never its login), for the run to count from inside it.
const sinkName='gtmworks-pair-mail-sink';
const sinkServer=`
import { createServer } from 'node:http';
import { smtpCatcher } from '/sink/smtp-catcher.mjs';
const sink=await smtpCatcher({host:'127.0.0.1',port:2525});
createServer((_request,response)=>{ response.setHeader('content-type','application/json'); response.end(JSON.stringify(sink.mails.map(({from,to,message})=>({from,to,subject:(message.match(/^Subject: (.*)$/m)||[])[1]||''})))); }).listen(2526,'127.0.0.1');`;

// A watcher of the candidate's own sockets (#3527), started in its network namespace from the Engine's image (whose Python
// asks the kernel's sock_diag), which keeps sampling while the candidate is paused: every 50 ms, each established
// connection on its port 3000, by the other end's address and port, with the bytes TCP received on it (`received`,
// tcp_info's bytes_received, counted when they arrive whether or not the paused app reads them) and those it holds
// unread (`rx`), on the wall clock, stamped once the kernel has answered (#3694): a sample stamped before the fault holds
// only what arrived before it (stamped as it began, a second half sent after the fault read 3 ms before it, run
// 50271071417). A sample is one JSON line when it differs from the last line written, and at least one a second whatever
// it holds, so a read from any whole second on (`since`) still holds every connection open then (#3755): sampled every
// 20 ms and written every time, the watcher itself took 0.35-0.4 CPU of the runner's four in the cases it ran
// (docs/measurements/pair-handoff-load.md), beside the candidate whose first burst kept Members waiting.
const socketWatcher=`import socket,struct,time,json,sys
def dump(family):
    s=socket.socket(socket.AF_NETLINK,socket.SOCK_RAW,4)
    req=struct.pack('=BBBBI',family,socket.IPPROTO_TCP,1<<1,0,1<<1)+b'\\0'*48
    s.sendto(struct.pack('=IHHII',16+len(req),20,0x301,1,0)+req,(0,0))
    out=[];done=False
    while not done:
        data=s.recv(65536);at=0
        while at+16<=len(data):
            length,kind=struct.unpack_from('=IH',data,at)
            if kind in (2,3) or length<16: done=True;break
            msg=at+16
            sport,dport=struct.unpack_from('>HH',data,msg+4)
            dst=data[msg+24:msg+40]
            peer=socket.inet_ntop(socket.AF_INET,dst[:4]) if family==socket.AF_INET else socket.inet_ntop(socket.AF_INET6,dst)
            if peer.startswith('::ffff:'): peer=peer[7:]
            rq=struct.unpack_from('=I',data,msg+56)[0]
            received=None;attr=msg+72
            while attr+4<=at+length:
                alen,atype=struct.unpack_from('=HH',data,attr)
                if alen<4: break
                if atype==2 and alen>=4+136: received=struct.unpack_from('=Q',data,attr+4+128)[0]
                attr+=(alen+3)&~3
            if sport==3000: out.append({'peer':'%s:%d'%(peer,dport),'rx':rq,'received':received})
            at+=(length+3)&~3
    s.close();return out
last=None;written_at=0
while True:
    found=dump(socket.AF_INET)+dump(socket.AF_INET6)
    at=int(time.time()*1000)
    if found!=last or at-written_at>=1000:
        print(json.dumps({'at':at,'connections':found}),flush=True);last=found;written_at=at
    time.sleep(0.05)
`;

/** A page asked on a connection of its own, closed after it (#3652): a kept-alive connection stays with one nginx worker,
 * an old one after a reload, while a fresh one is taken as a new visitor's is. Its status and text; `failed` with no
 * text when it got no answer. @param {string} path @returns {Promise<{status:number|string,text:string}>} */
const freshPage=path=>new Promise(resolve=>{
 const asked=httpRequest(new URL(path,origin),{agent:false,headers:{Connection:'close'},timeout:30000},answer=>{ const chunks=[]; answer.on('data',chunk=>chunks.push(chunk)); answer.on('end',()=>resolve({status:answer.statusCode??'failed',text:Buffer.concat(chunks).toString('utf8')})); answer.on('error',()=>resolve({status:'failed',text:''})); });
 asked.on('timeout',()=>asked.destroy(new Error('timeout'))); asked.on('error',()=>resolve({status:'failed',text:''})); asked.end();
});

// ---- The gateway's routing ------------------------------------------------------------------------------------------
const servedConf=readFileSync(nginxConf,'utf8');
/** The gateway's file for a pair (scripts/pair-routing.mjs), made from the served one. @param {Parameters<typeof pairRoutedConf>[1]} routing */
const routedConf=routing=>pairRoutedConf(servedConf,routing);
let gateway='';
/** Each routing's own window: from its write to its reload's end, a request may meet either side. */
const routings=[];
/** Write the gateway's file in place (the container holds it by a bind mount of this file) and reload nginx, which keeps
 * every open connection on its old workers. Returns the routing's record when the reload is done, on the monotonic
 * clock: `from` the file's write, `reloaded` the reload's end (a commit's two ends, #3526), `to` once confirmed.
 * `during` runs inside the commit (a fault during it), once the commit has taken effect and before it is acknowledged
 * (#3652's follow-up, CAIO on #3652): the reload asked, and a fresh visit served by `during.serves`, the generation the
 * routing sends pages to (`effective`, null when none was within 5 s). Run before the reload, as it was, the fault met
 * the routing to A alone: run 50479894560's dead candidate was killed before its routing took effect, so no failover
 * could be witnessed. `reloaded` is the commit acknowledged: the reload asked and, with a fault during it, the fault
 * made. `after` runs the moment it is acknowledged (a fault immediately after it, #3526). `settle` false returns at once
 * after it, for a caller that watches what is served itself (a failed candidate's case).
 * @param {string} conf @param {string} why @param {string[]|null} [identities]
 * @param {{during?:{serves:string,run:()=>Promise<void>}|null,after?:(()=>Promise<void>)|null,settle?:boolean}} [options] */
async function route(conf,why,identities=null,{during=null,after=null,settle=true}={}) {
 const from=now();
 writeFileSync(nginxConf,conf);
 const tested=await inside(gateway,['nginx','-t']);
 assert.equal(tested.code,0,`the gateway accepts the routing for ${why}: ${tested.out.slice(0,300)}`);
 const reload=await inside(gateway,['nginx','-s','reload']);
 assert.equal(reload.code,0,`the gateway reloads for ${why}`);
 const signalled=now();
 let effective=null;
 if(during) {
  // A fresh connection is taken by a new worker once the reload has started them, so the first such visit served by the
  // routing's own generation is the commit in effect; each is marked so the gateway's log names it.
  for(let n=0,deadline=now()+5000;now()<deadline;n++) {
   if(generationOf((await freshPage(`/sign-in?pair=pair-commit-${n}`)).text)===during.serves) { effective=now(); break; }
   await sleep(20);
  }
  await during.run();
 }
 const reloaded=now();
 if(after) await after();
 // A reload is asynchronous: the new workers take new connections once the old ones are told to stop. At least 300 ms,
 // and for a routing to one generation, until three fresh visits in a row are served by it (at most 10 s), so the
 // window in which either side may answer ends only once the gateway has switched.
 if(settle) await sleep(300);
 let confirmed=null;
 if(identities?.length===1) {
  confirmed=false;
  for(let streak=0,deadline=now()+10000;now()<deadline;) {
   const served=generationOf((await call('GET','/sign-in','',undefined,{timeout:5000}).catch(()=>({text:''}))).text??'');
   streak=served===identities[0]?streak+1:0;
   if(streak>=3) { confirmed=true; break; }
   await sleep(50);
  }
 }
 const routing={from,signalled,effective,reloaded,to:now(),why,identities,confirmed};
 routings.push(routing); note(`gateway routed: ${why}${confirmed===false?' (not confirmed within 10 s)':''}`); return routing;
}

// ---- Run ------------------------------------------------------------------------------------------------------------
// The browser and probes run in a driver on another host when `PAIR_DRIVER` names one (#3755, scripts/pair-driver.mjs):
// `ws://<address>:<port>/<token>`, on a private network the install's host shares. Its address and token are never written
// to the evidence or the log. Without one they run here, on the install's own host, and no separation is claimed.
const driver=process.env.PAIR_DRIVER?await connectDriver(process.env.PAIR_DRIVER):null;
// The browser server's address carries a path of its own: a failure to reach it is said without it.
const browser=driver?await chromium.connect(await driver.browserEndpoint()).catch(()=>{ throw new Error('the driver\'s browser could not be connected'); }):await chromium.launch();
/** A text with the driver's address and token taken out, for what the evidence keeps of an error. @param {string} text */
const redacted=text=>[process.env.PAIR_DRIVER,process.env.PAIR_DRIVER?.split('/').pop()].filter(secret=>secret&&secret.length>=32).reduce((kept,secret)=>kept.split(/** @type {string} */ (secret)).join('<driver>'),text);
/** The journeys probed every `cadence` ms from the baseline to the end, on a thread of their own (scripts/pair-probes.mjs):
 * the run's own work on this thread never sends a probe late or reads its answer late (#3687). @type {any[]} */ const probes=[];
let candidate=null, model=null;
/** Where the time goes (#3755, scripts/pair-load.mjs): the host sampled every second from the baseline to the end. */
let sampler=null;
/** The repeat build's Server Actions key, read with its identity, for the exposure scan only (never in the evidence). */
let repeatKey=null;
/** Every container the run made and removes however it ends. */
const made=new Set([candidateName,`${candidateName}-unready`,`${candidateName}-owner`,`${candidateName}-repeat`,modelName,sinkName]);
// Recorded first and set true only after the last observation, so a run an error cuts short is never judged go.
observe('the run reached its end','ranToEnd',[false]);
try {
 phase('setup: the people, the Plan board and the Engine model (first setup, once)');
 gateway=await serviceOf('gateway');
 // Where the browser and probes run beside the install (#3755): each side's host by its own kernel, the install's read
 // in its gateway's container, the browser and probes' by the driver (or by this process when there is none). The
 // offset between the driver's clock and this one is kept with it; the probes' samples are moved onto this run's clock.
 // A run on the install's own host records its placement as `same host` and does not block its verdict.
 const installHost=hostIdentityFrom((await inside(gateway,identityCommand).catch(()=>({out:''}))).out);
 const placement={mode:driver?'driver':'local',install:installHost,driver:driver?.identity??hostIdentity(),clock:driver?{start:driver.clock,end:null}:null};
 const told=separatePlacement(placement);
 evidence.placement={...placement,where:told.where};
 note(`placement: the browser and probes ${driver?'in a driver':'in this process'}, ${told.where}: ${told.reason}`);
 // Its controls, from this run's own identities: the install's host as the driver's, and a host not identified.
 heldBackControl('placement control: the browser and probes on the install\'s own host','separatePlacement',[{install:installHost,driver:installHost,clock:{start:{offset:0,trip:0},end:{offset:0,trip:0}}}]);
 heldBackControl('placement control: the browser and probes on a host not identified','separatePlacement',[{install:installHost,driver:{boot:null,cpus:null,cpu:null,kernel:null},clock:{start:{offset:0,trip:0},end:{offset:0,trip:0}}}]);
 const webA=await serviceOf('web'), worker=await serviceOf('worker'), addon=await serviceOf('plan-board'), db=await serviceOf('db');
 const engine=(await inspect(engineName))?.Id??null;
 assert.ok(gateway&&webA&&worker&&addon&&db&&engine,'the install runs its gateway, web, worker, Plan board Add-on, database and first Engine');
 const owners=async()=>({gateway:await ownerOf(gateway),web:await ownerOf(webA),worker:await ownerOf(worker),addon:await ownerOf(addon),engine:await ownerOf(engine),db:await ownerOf(db)});
 const workerCount=async()=>(await docker('GET','/containers/json')).filter(found=>String(found.Command).includes('worker/index.mjs')).length;
 const asSuperuser=async(/** @type {string} */ query)=>{ const done=await inside(db,['psql','-X','-h','/var/run/postgresql','-U','supabase_admin','-d','postgres','-At','-c',query]); assert.equal(done.code,0,`database write: ${done.out.slice(0,200)}`); return done.out.trim(); };
 const sql=async(/** @type {string} */ query)=>{ const done=await inside(db,['psql','-X','-U','postgres','-d','postgres','-At','-c',query]); assert.equal(done.code,0,`database read: ${done.out.slice(0,200)}`); return done.out.trim(); };
 const dbAudit=async()=>({roles:await sql("select md5(string_agg(rolname||':'||rolsuper||rolcanlogin||rolcreaterole||coalesce(rolpassword,''),',' order by rolname)) from pg_authid"),
  migrations:await sql('select count(*)||\':\'||max(name) from gtmworks_install.schema_migrations'),
  addonMigrations:await sql("select coalesce((select count(*)::text from plan_board.migrations),'none')").catch(()=>'unread'),
  grants:await sql("select md5(string_agg(grantee||privilege_type||table_schema||table_name,',' order by grantee,table_schema,table_name,privilege_type)) from information_schema.role_table_grants"),
  // Subscriptions and publications (logical replication, realtime): a consumer a candidate could add at its start.
  subscriptions:await sql("select (select count(*) from pg_subscription)||':'||(select count(*) from pg_publication)||':'||coalesce((select count(*)::text from realtime.subscription),'none')").catch(()=>'unread')});

 // Names for every address the run sees: the install's containers, then each container the run starts.
 const names=await addressBook();
 const remember=async(/** @type {string} */ container,/** @type {string} */ name)=>{ for(const network of Object.values((await inspect(container))?.NetworkSettings?.Networks??{})) if(network.IPAddress) names.set(network.IPAddress,name); };
 /** The gateway's own log of the run (see `logged`): each line with its addresses named, as they were when the run named
  * them (`names`, kept up to date by `remember`). While the probes run, a read names the fixed strings its lines hold, so
  * the gateway's container filters the log and the proof parses only those lines (#3687, scripts/pair-routing.mjs
  * gatewayLogCommand); the whole log is read only once the probes have stopped. */
 const gatewayLog=(/** @type {string[]} */ ...match)=>readGatewayLog(cmd=>inside(gateway,cmd,{timeout:30000}),{match,names});
 /** Which containers answered the requests carrying a synthetic identifier (`?pair=<id>`); a line naming none is kept as
  * null, not observed (#3532). */
 const destinationsOfPair=async(/** @type {string} */ id)=>destinationsOf((await gatewayLog(pairField(id))).filter(line=>line.pair===id));
 // The served routing, with the run's own log, from here on: nothing else of it changes.
 await inside(gateway,['sh','-c',`: > ${pairLogFile}`]);
 await route(logged(slowServed(servedConf)),'the served routing, with the run\'s log');

 const ownersBefore=await owners();
 const auditBefore=await dbAudit();
 evidence.identities.A={image:await imageOf(webA)};
 evidence.identities.addon={image:await imageOf(addon)};
 const a=await buildOf(webA);
 builds.A=a.identity; statics.A=new Set(a.statics);
 assert.ok(a.identity,'A\'s build names itself (lib/build-identity.mjs)');
 evidence.identities.A={...evidence.identities.A,identity:a.identity,build:a.buildId,actions:a.actions.length,actionKeyHash:a.actionKeyHash,statics:a.statics.length};
 const runningAddon=evidence.identities.addon.image;
 // What ran (#3527): the images of the Engine, the worker, the gateway and the database, the Add-on's own version, and each
 // build's bytes, read from the containers themselves.
 evidence.identities.engine={image:await imageOf(engine)};
 evidence.identities.worker={image:await imageOf(worker)};
 evidence.identities.gateway={image:await imageOf(gateway)};
 evidence.identities.db={image:await imageOf(db)};
 evidence.identities.addon.version=(await inside(addon,['node','-e',"console.log(require('/addon/package.json').version)"]).catch(()=>({out:''}))).out.trim().split('\n').pop()||null;
 evidence.identities.revision=evidence.revision;
 evidence.identities.delta='candidate B: one unused stylesheet rule appended to app/shell.css and app/settings.css (scripts/pair-handoff-candidate.sh)';
 digests.A=await digestsOf(webA);
 evidence.identities.A.digests=digests.A.size;
 // A second build of A's own source (scripts/pair-handoff-candidate.sh, unchanged): repeat builds are compared too.
 const again=await identityOfImage(repeatImage,`${candidateName}-repeat`);
 repeatKey=again.key;
 evidence.identities.repeat={image:repeatImage,identity:again.identity,build:again.buildId,actions:again.actions.length,actionKeyHash:again.actionKeyHash,statics:again.statics.length,compared:compareBuilds(a,again)};

 const admin=await sessionOf('proxy-owner@example.com','proxy-owner-password');
 const [{company,companies:{slug}}]=await json(`/rest/v1/members?select=company:company_id,companies(slug)&person_id=eq.${admin.person}&role=eq.owner&removed_at=is.null&limit=1`,{headers:asService});
 const memberEmail=`pair-member-${randomBytes(4).toString('hex')}@example.com`, memberSecret=`pair-member-${randomBytes(6).toString('hex')}`;
 const madeMember=await json('/auth/v1/admin/users',{method:'POST',headers:asService,body:JSON.stringify({email:memberEmail,password:memberSecret,email_confirm:true})});
 await json('/rest/v1/people',{method:'POST',headers:{...asService,Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({id:madeMember.id,name:'Pair member'})});
 await json('/rest/v1/members',{method:'POST',headers:asService,body:JSON.stringify({company_id:company,person_id:madeMember.id,role:'contributor'})});
 const member=await sessionOf(memberEmail,memberSecret);
 const member2Email=`pair-member2-${randomBytes(4).toString('hex')}@example.com`, member2Secret=`pair-member2-${randomBytes(6).toString('hex')}`;
 const madeMember2=await json('/auth/v1/admin/users',{method:'POST',headers:asService,body:JSON.stringify({email:member2Email,password:member2Secret,email_confirm:true})});
 await json('/rest/v1/people',{method:'POST',headers:{...asService,Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({id:madeMember2.id,name:'Pair second member'})});
 await json('/rest/v1/members',{method:'POST',headers:asService,body:JSON.stringify({company_id:company,person_id:madeMember2.id,role:'contributor'})});
 const member2=await sessionOf(member2Email,member2Secret);
 const addonPath=`/c/${slug}/plan/addon`;
 const madeBy=async(what,answer,status=201)=>{ assert.equal(answer.status,status,`${what}: HTTP ${answer.status} ${answer.text.slice(0,200)}`); return answer.body; };
 const board=(await madeBy('the pair board',await call('POST',`${addonPath}/api/boards`,admin.cookie,{name:'Pair proof board'}))).id;
 const lists={};
 for(const name of ['Ideas','Doing','Done']) lists[name]=(await madeBy(`list ${name}`,await call('POST',`${addonPath}/api/boards/${board}/lists`,admin.cookie,{name}))).id;
 const card=(await madeBy('the handoff card',await call('POST',`${addonPath}/api/lists/${lists.Ideas}/cards`,admin.cookie,{name:'Handoff card',at:'end'}))).id;
 // The Members are known to the Add-on once they open it through the gate, and are then added to the board, as a person's
 // own Administrator adds them. The second Member joins the revoked-access fixture later.
 assert.equal((await call('GET',`${addonPath}/api/me`,member.cookie)).status,200,'the Member opens the Plan board');
 assert.equal((await call('GET',`${addonPath}/api/me`,member2.cookie)).status,200,'the second Member opens the Plan board');
 await madeBy('the Member on the board',await call('POST',`${addonPath}/api/boards/${board}/members`,admin.cookie,{person:member.person,role:'member'}));
 await madeBy('the second Member on the board',await call('POST',`${addonPath}/api/boards/${board}/members`,admin.cookie,{person:member2.person,role:'member'}));
 const denied=(await madeBy('the private board',await call('POST',`${addonPath}/api/boards`,admin.cookie,{name:'Pair private board',visibility:'private'}))).id;
 const deniedRead=async()=>(await call('GET',`${addonPath}/api/boards/${denied}`,member.cookie)).status;
 const deniedBefore=await deniedRead();
 note(`fixtures: Company ${slug}, two Member contributors, board ${board.slice(0,8)} with three lists and one card, private board ${denied.slice(0,8)} the Members are refused (HTTP ${deniedBefore})`);

 // The fake model, on every network the Engine is on, and the Company's profile pointed at it.
 const engineNetworks=Object.keys((await inspect(engine)).NetworkSettings.Networks);
 await docker('DELETE',`/containers/${modelName}?force=true`).catch(()=>null);
 const nodeImage=(await inspect(webA)).Config.Image;
 model=(await docker('POST',`/containers/create?name=${modelName}`,{Image:nodeImage,User:'node',Entrypoint:['node','-e',modelServer],Cmd:[],Env:[`HOLD=${holdSeconds}`],HostConfig:{NetworkMode:engineNetworks[0]}})).Id;
 for(const network of engineNetworks.slice(1)) await docker('POST',`/networks/${network}/connect`,{Container:model});
 await docker('POST',`/containers/${model}/start`);
 const profile=(await json(`/rest/v1/hermes_agents?select=id,profile,is_default&company_id=eq.${company}`,{headers:{apikey:anon,Authorization:`Bearer ${admin.session.access_token}`}})).find(found=>found.is_default);
 assert.ok(profile,'the Company has its main Agent');
 // The main Agent added to the board as a Member, acting as itself through the Engine's member route (#3421, ADR 0068).
 await madeBy('the board Agent on the board',await call('POST',`${addonPath}/api/boards/${board}/members`,admin.cookie,{agent:profile.id,role:'member'}));
 note(`board Agent ${profile.id.slice(0,8)} added to the pair board as a Member`);
 /** One call of a member Agent's Plan board tools route, as the Engine's plugin makes it: the Company's key and its profile. */
 const agentCall=async(/** @type {string} */ method,/** @type {string} */ path,/** @type {unknown} */ body,/** @type {Record<string,string>} */ headers={})=>{
  const answer=await fetch(`${origin}/api/plan-board/member/${path}`,{method,redirect:'manual',signal:AbortSignal.timeout(20000),headers:{authorization:`Bearer ${engineKey}`,'x-gtmworks-profile':profile.profile,...headers,...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const text=await answer.text(); let parsed=text; try { parsed=text?JSON.parse(text):null; } catch { /* not JSON */ }
  return {status:answer.status,body:parsed,text};
 };
 const pointed=await inside(webA,['node','-e',`fetch('http://${engineName}:9119/api/config?profile=${profile.profile}',{method:'PUT',headers:{Authorization:'Bearer '+process.env.ENGINE_KEY,'Content-Type':'application/json'},body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:'http://${modelName}:8080/v1',api_key:'fake-model-key',context_length:128000}}})}).then(r=>{console.log(r.status);process.exit(r.ok?0:1)},()=>process.exit(1))`],{env:[`ENGINE_KEY=${engineKey}`]});
 assert.equal(pointed.code,0,`the Company's profile points at the run's model: ${pointed.out.slice(0,120)}`);

 // The local mail sink (#3523): an SMTP catcher (tests/smtp-catcher.mjs) inside the Add-on's own network namespace, on
 // the loopback address the area's settings point the Add-on at, so no mail leaves the machine. It answers its count on
 // a second loopback port only the run reads, from inside it.
 await docker('DELETE',`/containers/${sinkName}?force=true`).catch(()=>null);
 const sink=(await docker('POST',`/containers/create?name=${sinkName}`,{Image:nodeImage,User:'node',Entrypoint:['node','--input-type=module','-e',sinkServer],Cmd:[],Labels:{'gtmworks.pair-proof':'mail sink'},
  HostConfig:{NetworkMode:`container:${addon}`,Binds:[`${process.cwd()}/tests/smtp-catcher.mjs:/sink/smtp-catcher.mjs:ro`]}})).Id;
 await docker('POST',`/containers/${sink}/start`);
 const mails=async()=>{ for(let tries=0;tries<20;tries++) { const read=await inside(sink,['node','-e',"fetch('http://127.0.0.1:2526/').then(r=>r.text()).then(t=>console.log(t),()=>console.log('unread'))"]).catch(()=>({out:'unread'})); try { return JSON.parse(read.out); } catch { await sleep(500); } } return null; };
 assert.ok(await mails(),'the local mail sink answers');

 /** A Turn started by a person's send through the gateway, which holds it on whichever web process took the send. */
 const conversationTurn=async(cookie,word,{sendKey=randomUUID(),conversation=randomUUID(),pair=token('pair-turn')}={})=>{
  const answer=await call('POST',`/api/conversations?pair=${pair}`,cookie,{company,conversation,sendKey,message:`Hold this Turn and answer with ${word}.`,agent:profile.id},{timeout:60000});
  return {status:answer.status,conversation,sendKey,pair,state:answer.body&&typeof answer.body==='object'?Object.keys(answer.body).join(','):String(answer.text).slice(0,80)};
 };
 /** How many times the Agent event `word` is in its Conversation's own Engine session: read from the Engine's durable
  * store, the profile's state.db, read-only, by the session the Conversation's row names. */
 const deliveredCount=async(conversation,word)=>{
  const session=await sql(`select coalesce(hermes_session_id,'') from public.conversations where id='${conversation}'`).catch(()=>'');
  if(!/^[\w.-]+$/.test(session)) { note(`the Conversation ${conversation.slice(0,8)} names no Engine session`); return null; }
  const read=await inside(engine,['/opt/hermes/.venv/bin/python','-c',`import sqlite3,sys
c=sqlite3.connect('file:/opt/data/profiles/${profile.profile}/state.db?mode=ro',uri=True)
print(c.execute("select count(*) from messages where session_id=? and role='assistant' and content like ?",(sys.argv[1],'%'+sys.argv[2]+'%')).fetchone()[0])`,session,word]);
  const value=read.out.trim().split('\n').pop();
  if(read.code!==0||!/^\d+$/.test(value??'')) { note(`the Agent event ${word} could not be read back: ${read.out.trim().slice(-160)}`); return null; }
  return Number(value);
 };
 /** One JSON-RPC call on the Engine's management listener (`/api/ws`), as the Engine contract makes it, from inside A
  * with the Engine's key in A's environment only for that command. */
 const engineCall=async(/** @type {string} */ method,params={})=>{
  const ran=await inside(webA,['node','-e',`const s=new WebSocket('ws://${engineName}:9119/api/ws?token='+encodeURIComponent(process.env.ENGINE_KEY));
const t=setTimeout(()=>{console.log(JSON.stringify({error:'timeout'}));process.exit(1)},90000);
s.addEventListener('message',e=>{const f=JSON.parse(String(e.data)); if(f.method==='event'&&f.params?.type==='gateway.ready'){s.send(JSON.stringify({jsonrpc:'2.0',id:1,method:process.argv[1],params:JSON.parse(process.argv[2])}));return;} if(f.id===1){clearTimeout(t);console.log(JSON.stringify(f.error?{error:f.error.message}:{result:f.result}));s.close();process.exit(0);}});
s.addEventListener('error',()=>{console.log(JSON.stringify({error:'socket'}));process.exit(1)});`,method,JSON.stringify({profile:profile.profile,...params})],{env:[`ENGINE_KEY=${engineKey}`],timeout:120000});
  try { return JSON.parse(ran.out.trim().split('\n').pop()); } catch { return {error:ran.out.trim().slice(-200)}; }
 };

 // ---- Where the time goes, sampled every second from here to the end (#3755, scripts/pair-load.mjs) ----
 // Each container's CPU and memory from Docker's one-shot stats, the runner's own Chromium and Node from its /proc, and
 // A's event loop, read straight at its address (lib/event-loop-read.mjs), so the
 // report can say beside each slow answer what was busy: A's own loop, another container, or the runner itself.
 evidence.load={};
 /** @type {any[]} the containers the last sample listed, each with its name and addresses */ let listedNow=[];
 const loopKey=await ownerKey({SUPABASE_SERVICE_ROLE_KEY:service});
 const nameOf=(/** @type {any} */ listed)=>(listed.Labels?.['com.docker.compose.project']===project&&listed.Labels?.['com.docker.compose.service'])||listed.Names?.[0]?.slice(1)||listed.Id.slice(0,12);
 const ipOf=(/** @type {any} */ listed)=>Object.values(listed?.NetworkSettings?.Networks??{}).map((/** @type {any} */ network)=>network.IPAddress).find(Boolean)??null;
 const loopOf=(/** @type {(listed:any)=>boolean} */ which)=>()=>{
  const ip=ipOf(listedNow.find(which));
  return ip&&loopKey?fetch(`http://${ip}:3000${eventLoopPath}`,{headers:{[ownerKeyHeader]:loopKey},cache:'no-store',signal:AbortSignal.timeout(5000)}).then(answer=>answer.ok?answer.json():null):null;
 };
 sampler=startSampler({load:evidence.load,now,
  containers:async()=>{ listedNow=await docker('GET','/containers/json',undefined,{quiet:true,timeout:5000}); return listedNow.map(listed=>[nameOf(listed),listed.Id]); },
  stats:id=>docker('GET',`/containers/${id}/stats?stream=false&one-shot=true`,undefined,{quiet:true,timeout:5000}),
  runner:runnerReader(),
  // A's loop alone: a read of a candidate's would be a connection its start audit rightly counts as an effect.
  loops:{A:loopOf(listed=>nameOf(listed)==='web')}});
 /** The database's own account of its work at a moment (#3755): each statement's calls and time so far, from
  * pg_stat_statements (the busiest 200 by time, with their role), and the sessions and transactions it has served, so the
  * report can say what the database spent between two moments. A read that fails is kept as unread, never as none. */
 const databaseWork=async(/** @type {string} */ label)=>{
  const statements=await sql("select coalesce(json_agg(t),'[]') from (select s.queryid::text id,r.rolname who,s.calls,round(s.total_exec_time::numeric,1) ms,left(regexp_replace(s.query,'\\s+',' ','g'),140) query from extensions.pg_stat_statements s left join pg_roles r on r.oid=s.userid order by s.total_exec_time desc limit 200) t").then(text=>JSON.parse(text),()=>null);
  const database=await sql("select json_build_object('sessions',sum(sessions),'commits',sum(xact_commit),'rows',sum(tup_returned)+sum(tup_fetched),'active',(select count(*) from pg_stat_activity where state='active'),'connections',(select count(*) from pg_stat_activity where backend_type='client backend'),'by',(select json_object_agg(who,n) from (select coalesce(nullif(application_name,''),usename,backend_type) who,count(*) n from pg_stat_activity group by 1) c)) from pg_stat_database").then(text=>JSON.parse(text),()=>null);
  (evidence.load.database??=[]).push({at:now(),label,statements,database});
 };
 // A quiet moment before the probes begin: what the install spends with nothing asked.
 await databaseWork('before the probes');
 await sleep(5000);
 await databaseWork('after 5 s with nothing asked');

 // ---- Probes, continuous from here to the end: warm-up, switch, recovery, adverse cases ----
 phase('baseline: A alone, no update');
 // Each journey is data the probes' thread asks and judges (#3687): a visit names its generation by the builds named here,
 // and keeps the gateway's id of its request, so its own line names where it went and how long each destination took
 // (#3672), and how much of the page came and whether it came to its end: a member's whole page, never part of one.
 // Each journey is sent every `cadence` ms whatever its answers take (#3652), up to the blind limit's worth in flight.
 probes.push((driver?driver.probes:probeThread)({origin,cadence,clockBase:performance.timeOrigin+started,journeys:evidence.journeys,builds,inFlight:Math.ceil(blindLimit/cadence)+1,load:evidence.load.probes,slowOver},[
  {name:'signed-out page',path:'/sign-in',cookie:'',check:'visit'},
  {name:'member page',path:`/c/${slug}/home`,cookie:member.cookie,check:'visit'},
  {name:'Add-on API',path:`${addonPath}/api/me`,cookie:member.cookie,check:'member'},
  {name:'health',path:'/api/health',cookie:'',check:'ok'},
  // The Add-on's board page through the gate, which the owner keeps and which asks the pinned Add-on its contract before
  // it passes a request on (#3526): an authenticated visit of the Member's own board, its board named in the answer.
  {name:'Plan board through the gate',path:`${addonPath}/b/${board}`,cookie:member.cookie,check:'board',board},
 ]));

 // A live board stream through the gate, opened on A before anything changes and kept open to the end: every move the
 // run makes must reach it once and in order, whichever generation took the move.
 const liveOf=(path,cookie)=>new Promise(resolve=>{
  const url=new URL(path,origin);
  const asked=httpRequest(url,{headers:{Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':randomBytes(16).toString('base64'),origin:url.origin,cookie}});
  asked.setTimeout(15000,()=>{ asked.destroy(); resolve({status:'timed out'}); });
  asked.on('upgrade',(_answer,socket,early)=>{ asked.setTimeout(0); const live={status:101,socket,text:early.toString('latin1'),closedAt:null,closeFrame:null,lastData:null}; socket.on('data',data=>{ live.text+=data.toString('latin1'); live.lastData=now(); const at=data.indexOf(0x88); if(at!==-1&&live.closeFrame===null) live.closeFrame={at:now(),code:data.length>=at+4?data.readUInt16BE(at+2):null}; }); socket.on('close',hadError=>{ live.closedAt=now(); live.closedWithError=hadError; }); socket.on('error',()=>{}); resolve(live); });
  asked.on('response',answer=>{ answer.resume(); resolve({status:answer.statusCode}); });
  asked.on('error',error=>resolve({status:error.message}));
  asked.end();
 });
 const boardPair=token('pair-board-stream');
 const boardLive=await liveOf(`${addonPath}/live?board=${board}&pair=${boardPair}`,member.cookie);
 assert.equal(boardLive.status,101,`the Member's board stream opens: ${boardLive.status}`);
 // The second Member's board stream, open as long: live changes must reach both tabs once, in order.
 const boardPairSecond=token('pair-board-stream');
 const boardLiveSecond=await liveOf(`${addonPath}/live?board=${board}&pair=${boardPairSecond}`,member2.cookie);
 assert.equal(boardLiveSecond.status,101,`the second Member's board stream opens: ${boardLiveSecond.status}`);
 /** Every write the run triggers through the gateway (#3652), each timed from its trigger to its saved row: its journey
  * (what kind of write, sent where), the phase it was triggered in, when (the run's clock and the wall clock, which the
  * database shares), each attempt's answer and how long the last took, and how its row is found once the run is over
  * (`row`: a comment's words, a description's text, a move's list and position). A retry is an attempt of the write it
  * retries (`again`). Only ids, times and statuses reach the evidence. @type {any[]} */
 const writeLedger=[];
 /** An answer's status as a number when it has one: a fetch's, a hand-written status line's; else what came. */
 const statusOf=(/** @type {any} */ answer)=>typeof answer?.status==='number'?answer.status:answer?.lost?'lost':typeof answer==='string'?Number(answer.split(' ')[1])||answer.slice(0,40):String(answer?.status??'failed');
 /** One attempt of a write: sent, answered, its answer kept on the write. */
 const attempt=async(/** @type {any} */ write,/** @type {()=>Promise<any>} */ send)=>{
  const at=now();
  try { const answer=await send(); write.statuses.push(statusOf(answer)); write.answered=answer?.lost?null:Math.round(now()-at); return answer; }
  catch(error) { write.statuses.push('failed'); write.answered=null; throw error; }
 };
 /** A write triggered now: its first attempt, and the write (`again` sends another attempt of it). */
 const timed=(/** @type {string} */ journey,/** @type {Record<string,unknown>} */ row)=>{
  const write={journey,phase:evidence.phases.at(-1)?.name??null,triggered:now(),wall:Date.now(),row,statuses:[],answered:null};
  writeLedger.push(write);
  return {write,send:(/** @type {()=>Promise<any>} */ send)=>attempt(write,send)};
 };
 /** A card move to another list; the board stream must carry its activity entry once. */
 const move=async(cookie,to,position)=>{
  const answer=await timed('a card move',{moved:{list:lists[to],position}}).send(()=>call('PATCH',`${addonPath}/api/cards/${card}`,cookie,{list:lists[to],position}));
  return {status:answer.status,to};
 };
 /** A count read from the install's own tables: null when the read failed, never a number made up. */
 const countOf=async(/** @type {string} */ query)=>{ const read=await sql(query).catch(()=>null); return read!==null&&/^\d+$/.test(read)?Number(read):null; };
 /** The card's moves as the Add-on's own table holds them (#3527): each history row's id, who made it, its card, list and
  * position; null when the read failed. */
 const movesRead=async()=>{ const read=await sql(`select id||'|'||person_id||'|'||card_id||'|'||coalesce(after->>'list','')||'|'||coalesce(after->>'position','') from plan_board.activity where card_id='${card}' and kind='card.moved' order by id`).catch(()=>null);
  return read===null?null:read.split('\n').filter(Boolean).map(line=>{ const [id,actor,cardId,list,position]=line.split('|'); return {id,actor,card:cardId,list,position:Number(position)}; }); };
 /** Every move the run meant (#3527), anchored before anything is read back: who, which card, which list and position, and
  * the history rows that appeared for the card while it was made. @type {any[]} */
 const intendedMoves=[];
 const anchored=async(/** @type {string} */ label,/** @type {string} */ actor,/** @type {string} */ to,/** @type {number} */ position,/** @type {()=>Promise<any>} */ act)=>{
  const before=await movesRead(); const answer=await act(); const after=await movesRead();
  intendedMoves.push({label,actor,card,list:lists[to],position,status:answer?.status??null,recorded:before&&after?after.filter(row=>!before.some(old=>old.id===row.id)):null});
  return answer;
 };
 /** A comment's rows as the Add-on holds them (#3527): each comment of those words, its card, its author and the request
  * key that wrote it; null when the read failed. */
 const commentRows=async(/** @type {string} */ body)=>{ const read=await sql(`select c.id||'|'||c.card_id||'|'||coalesce(c.person_id::text,'')||'|'||coalesce(r.request_key::text,'') from plan_board.comments c left join plan_board.comment_requests r on r.comment_id=c.id where c.body='${body}' order by c.made_at,c.id`).catch(()=>null);
  return read===null?null:read.split('\n').filter(Boolean).map(line=>{ const [id,cardId,author,key]=line.split('|'); return {id,card:cardId,author,key:key||null}; }); };
 const commentCount=async(/** @type {string} */ body)=>(await commentRows(body))?.length??null;
 const addedFor=(/** @type {string} */ id)=>countOf(`select count(*) from plan_board.activity where kind='comment.added' and after->>'comment'='${id}'`);
 const describedAs=(/** @type {string} */ text)=>countOf(`select count(*) from plan_board.activity where card_id='${card}' and kind='card.described' and after->>'description'='${text}'`);

 // The old tabs: the Administrator on Settings' Your voice (a Server Action and a lazily loaded stylesheet), and on the
 // Company home (an in-app move). Each sets a marker a reload would lose, and the Settings tab holds a draft typed into
 // its own field, which only its document keeps (#3525).
 const contextOf=async(who)=>{ const context=await browser.newContext({baseURL:origin}); await context.addCookies([{name:cookieName,value:who.cookie.slice(cookieName.length+1),url:origin}]); return context; };
 const adminContext=await contextOf(admin);
 const responses=new Map();
 // A tab's files are kept with their bytes' digest and the build they name (`dpl`), and a file whose request failed before
 // any answer is kept too (#3527): a dropped script is no answer, never left out.
 const watch=(page,label)=>{ const seen=[]; responses.set(label,seen);
  page.on('requestfailed',request=>{ const url=new URL(request.url()); if(url.pathname.startsWith('/_next/static/')) seen.push({at:now(),failed:url.pathname,dpl:url.searchParams.get('dpl'),error:request.failure()?.errorText??null}); });
  page.on('response',response=>{ const url=new URL(response.url()); const path=url.pathname; const headers=response.request().headers(); if(path.startsWith('/_next/static/')) { const entry={at:now(),path,dpl:url.searchParams.get('dpl'),status:response.status(),identity:staticOf(path),digest:/** @type {string|null|undefined} */ (undefined)}; seen.push(entry); response.body().then(body=>{ entry.digest=sha256(body); },()=>{ entry.digest=null; }); } else if(headers.rsc||headers['next-action']) seen.push({at:now(),rsc:Boolean(headers.rsc),action:Boolean(headers['next-action']),identity:headers['x-deployment-id']??null,status:response.status(),path,request:response.headers()['x-pair-request']??null}); }); page.on('framenavigated',frame=>{ if(frame===page.mainFrame()) seen.push({at:now(),navigated:frame.url()}); }); return seen; };
 // The Server Action every journey presses is Your voice's longest recording (#3652, app/settings-your-voice.tsx): a
 // person's own choice, saved on their row in `people` as it is made. The theme it replaces left with ADR 0070 (#3718).
 // A choice read back is its value as text, `own` when the person keeps each Agent's own, and null when it was not read.
 const choiceOf=async(person)=>{ const [row]=await json(`/rest/v1/people?select=voice_longest_recording&id=eq.${person}`,{headers:asService}).catch(()=>[]); return row?(row.voice_longest_recording===null?'own':String(row.voice_longest_recording)):null; };
 /** A browser visit as it was served (#3527): the document's status and route, the build it names, every file it loaded
  * with the build that file names and its bytes against that build's manifest, files that failed before an answer, and
  * whether the app's own code ran in it (Next's client sets `window.next` when its bootstrap runs). */
 const visitOf=async(page,seen,from,{route,status})=>{
  for(const end=now()+5000;now()<end&&seen.slice(from).some(entry=>entry.path&&!entry.rsc&&!entry.action&&entry.digest===undefined);) await sleep(100);
  const identity=generationOf(await page.content().catch(()=>''));
  const manifest=identity==='A'?digests.A:identity==='B'?digests.B:new Map();
  const entries=seen.slice(from);
  const assets=entries.filter(entry=>entry.path&&!entry.rsc&&!entry.action&&entry.status!==undefined).map(entry=>({path:entry.path,dpl:entry.dpl,...(entry.dpl!==null?{dplIdentity:entry.dpl===builds.A?'A':entry.dpl===builds.B?'B':null}:{}),status:entry.status,identity:entry.identity,digest:entry.digest??null,expected:manifest.get(entry.path)??null}));
  const failed=entries.filter(entry=>entry.failed).map(entry=>({path:entry.failed,dpl:entry.dpl,error:entry.error}));
  const executed=await page.evaluate(()=>Boolean(/** @type {any} */ (globalThis).next?.version)).catch(()=>null);
  return {at:now(),identity,browser:true,route,status,executed,failed,assets};
 };
 const oldTab=await adminContext.newPage(); watch(oldTab,'old tab');
 await oldTab.goto(`/c/${slug}/settings?section=your-voice`,{waitUntil:'networkidle'});
 const oldMarker=token('tab');
 await oldTab.evaluate(marker=>{ /** @type {any} */ (window).pairMarker=marker; },oldMarker);
 const oldIdentity=generationOf(await oldTab.content());
 const oldChoice=await choiceOf(admin.person);
 note(`old tab opened on Settings at generation ${oldIdentity}`);
 // A draft: text typed into the Settings search field of the old tab and never sent; only the document holds it.
 const draftField='#sov-find';
 const oldDraft=token('draft');
 const draftOf=async(page)=>page.locator(draftField).first().inputValue({timeout:5000}).catch(()=>null);
 /** Waits until React mounted the Settings search field, whose value it controls: a fill before hydration is reset. */
 const waitHydrated=async(/** @type {any} */ page)=>page.waitForFunction(()=>{ const field=document.getElementById('sov-find'); return Boolean(field)&&Object.keys(/** @type {any} */ (field)).some(key=>key.startsWith('__react')); },undefined,{timeout:30000}).then(()=>true,()=>false);
 /** Sets the Settings search draft through the input React controls, and checks that it stays once the field is hydrated. */
 const fillDraft=async(/** @type {any} */ page,/** @type {string} */ value)=>{
  await waitHydrated(page);
  for(let tries=0;tries<5;tries++) {
   await page.locator(draftField).first().evaluate((/** @type {any} */ field,/** @type {string} */ text)=>{
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
    setter?.call(field,text);
    field.dispatchEvent(new Event('input',{bubbles:true}));
   },value).catch(()=>null);
   if(await draftOf(page)===value) { await sleep(400); if(await draftOf(page)===value) return true; }
   await sleep(200);
  }
  return false;
 };
 if(!await fillDraft(oldTab,oldDraft)) note('the old tab could not keep a draft');
 const homeTab=await adminContext.newPage(); const homeSeen=watch(homeTab,'home tab');
 await homeTab.goto(`/c/${slug}/home`,{waitUntil:'networkidle'});
 const homeMarker=token('tab');
 await homeTab.evaluate(marker=>{ /** @type {any} */ (window).pairMarker=marker; },homeMarker);
 const markerOf=async page=>page.evaluate(()=>/** @type {any} */ (window).pairMarker??'').catch(()=>null);

 // The Plan board tab (#3505): an open board page for the Member with a marker, an unsaved comment draft in an open card,
 // its hashed board files and its service worker. Its sockets are passed through with their hello's version replaced
 // once `boardSaid.version` names another Add-on, as an upgrade and rollback would.
 const boardOfferShown=page=>page.locator('#refresh-offer').isVisible();
 const visibleModals=page=>page.evaluate(()=>[...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter(el=>{ const rect=el.getBoundingClientRect(), style=getComputedStyle(el); return !el.hasAttribute('hidden')&&style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0; }).length);
 const canvasRect=page=>page.evaluate(()=>{ const el=document.getElementById('canvas'); if(!el) return null; const r=el.getBoundingClientRect(); return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)}; });
 const rectShift=(before,after)=>before&&after?Math.round(Math.abs(before.x-after.x)+Math.abs(before.y-after.y)+Math.abs(before.width-after.width)+Math.abs(before.height-after.height)):null;
 const boardFilesOf=async(page,label)=>page.evaluate(async label=>{
  const urls=new Set();
  for(const link of document.querySelectorAll('link[rel="modulepreload"][href],link[rel="stylesheet"][href]')) { try { urls.add(new URL(link.getAttribute('href'),document.baseURI).pathname); } catch { /* ignore */ } }
  for(const script of document.querySelectorAll('script[src]')) { try { urls.add(new URL(script.getAttribute('src'),document.baseURI).pathname); } catch { /* ignore */ } }
  const out=[]; let n=0;
  for(const file of [...urls].sort()) { const pair=`${label}-${n++}`; try { const answer=await fetch(`${file}?pair=${pair}`,{cache:'no-store'}); const bytes=new Uint8Array(await answer.arrayBuffer()); const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(byte=>byte.toString(16).padStart(2,'0')).join(''); out.push({file,status:answer.status,digest,size:bytes.length}); } catch(error) { out.push({file,status:String(error),digest:null}); } }
  return out;
 },label);
 const workerOf=async page=>page.evaluate(async()=>{
  const url=new URL('sw.js',document.baseURI).href;
  const reg=await navigator.serviceWorker.getRegistration();
  const scriptURL=reg?(reg.active?.scriptURL??reg.installing?.scriptURL??reg.waiting?.scriptURL??null):null;
  let digest=null,status=null;
  try { const answer=await fetch(url,{cache:'no-store'}); status=answer.status; const bytes=new Uint8Array(await answer.arrayBuffer()); digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(byte=>byte.toString(16).padStart(2,'0')).join(''); } catch { /* not observed */ }
  return {registered:Boolean(reg),scope:reg?.scope??null,scriptURL,state:reg?.active?.state??null,status,digest};
 });
 const boardContext=await contextOf(member);
 const boardSaid={version:''}, boardDrops=[];
 let boardHellos=0;
 await boardContext.routeWebSocket(/\/plan\/addon\/live/,socket=>{
  const server=socket.connectToServer();
  server.onMessage(message=>{
   const hello=typeof message==='string'?JSON.parse(message):null;
   if(hello?.kind==='hello') boardHellos++;
   socket.send(boardSaid.version&&hello?.kind==='hello'?JSON.stringify({...hello,version:boardSaid.version}):message);
  });
  boardDrops.push(()=>{ socket.close(); server.close(); });
 });
 const boardTab=await boardContext.newPage();
 const boardLoads={count:0}; boardTab.on('load',()=>{ boardLoads.count++; });
 await boardTab.goto(`${addonPath}/b/${board}`,{waitUntil:'networkidle'});
 await boardTab.waitForFunction(()=>document.getElementById('live')?.dataset.live==='open',undefined,{timeout:30000});
 const boardTabMarker=token('board-tab');
 await boardTab.evaluate(marker=>{ /** @type {any} */ (window).pairMarker=marker; },boardTabMarker);
 const boardTabDraft=token('board-draft');
 await boardTab.locator(`#canvas [data-card="${card}"]`).click({timeout:15000});
 await boardTab.locator('#card-title').waitFor({state:'visible',timeout:15000});
 await boardTab.getByRole('button',{name:'Write a comment…'}).click({timeout:15000});
 await boardTab.locator('.comment-input').fill(boardTabDraft,{timeout:15000});
 await boardTab.evaluate(async()=>{ const reg=await navigator.serviceWorker.register(new URL('sw.js',document.baseURI).href); await navigator.serviceWorker.ready; return reg.scope; });
 const swBefore=await workerOf(boardTab);
 const boardAssetsBefore=await boardFilesOf(boardTab,token('pair-board-assets'));
 const boardAssetsExpected=new Map(boardAssetsBefore.map(found=>[found.file,found.digest]));
 const boardRectBefore=await canvasRect(boardTab);
 const boardModalsBefore=await visibleModals(boardTab);
 note(`open board tab: marker set, comment draft typed, board files ${boardAssetsBefore.length}, service worker ${swBefore.registered?'registered':'not registered'}`);
 /** A choice pressed in a tab: the Server Action of the build that drew the tab, answered by whoever the gateway routes it to. */
 const pressChoice=async(page,choice,person,wait=2500,settle=10000)=>{
  const actions=[];
  // Each answer's own body is waited for (#3526): `complete` is true only once the tab received all of it, false when
  // the connection was cut mid-answer, and absent while it is still arriving, so a cut-off 200 acknowledges nothing.
  // Whole is the tab's own read of the answer to its end (#3619, scripts/pair-answer-whole.mjs): neither `finished()`
  // nor `body()` tells a cut-off answer from one the page let go of once it had its value.
  await watchAnswers(page).catch(()=>null);
  const listen=response=>{ if(response.request().method()==='POST'&&response.request().headers()['next-action']) { const answer={status:response.status(),action:response.request().headers()['next-action'].slice(0,8),identity:response.request().headers()['x-deployment-id']===builds.A?'A':response.request().headers()['x-deployment-id']===builds.B?'B':null,notFound:response.headers()['x-nextjs-action-not-found']??null,request:response.headers()['x-pair-request']??null,at:now()}; actions.push(answer); } };
  page.on('response',listen);
  const from=Date.now();
  const pressedAt=now();
  await page.locator('#yv-limit').selectOption(choice==='own'?'':choice,{timeout:10000}).catch(error=>actions.push({error:String(error.message).slice(0,120),at:now()}));
  await sleep(wait);
  // Then until its answer arrived, or `settle` ms more (#3652): Your voice's answer redraws the section, and under the
  // probes' load it can come after the fixed wait, its choice saved but no answer seen. A press left in flight on purpose
  // (the stray one across a failure) passes 0.
  for(const end=now()+settle;now()<end&&!actions.some(action=>typeof action.status==='number'||action.error);) await sleep(100);
  page.off('response',listen);
  const reads=await answersRead(page);
  completeFrom(actions,reads);
  // Diagnosis (#3652): the tab's own read of each answer (whole, bytes) and whether the tab still had a record of it.
  for(const action of actions) {
   const mine=action.request?reads.filter(entry=>entry.request===action.request):[];
   action.recorded=mine.length>0;
   action.whole=mine.length===1?mine[0].whole:null;
   action.bytes=mine.length===1?mine[0].bytes:null;
  }
  return {actions,saved:await choiceOf(person),from,to:Date.now(),pressedAt,settledAt:now(),reads};
 };
 /** A tab moves inside the app (a link, not a reload): its RSC read names the build that drew it. Returns what it read,
  * whether it reached the link's page, and whether its document survived. */
 const moveInside=async(page,seen,marker)=>{
  const from=seen.length;
  // The first link of the app to another of its pages, pressed as a person's click reaches it (the document's own
  // click, which Next's link takes), not by Playwright's pointer, which waits on the page's moving parts.
  const to=await page.evaluate(({prefix,here})=>{ const link=[...document.querySelectorAll(`a[href^="${prefix}"]`)].find(found=>new URL(found.href).pathname!==here); if(!link) return null; link.click(); return link.getAttribute('href'); },{prefix:`/c/${slug}/`,here:new URL(page.url()).pathname}).catch(error=>{ note(`an in-app link could not be pressed: ${String(error.message).slice(0,80)}`); return null; });
  // Until the tab is on the page it was moved to and settled, or ten seconds have passed.
  const reached=()=>Boolean(to)&&new URL(page.url()).pathname===new URL(to,origin).pathname;
  for(const end=now()+10000;now()<end&&!reached();) await sleep(250);
  await sleep(1500);
  const reads=seen.slice(from).filter(entry=>entry.rsc);
  return {to:to?.replace(slug,'<slug>')??null,moved:reached(),reads,kept:await markerOf(page),marker};
 };
 /** Every file of a build fetched from inside a tab as its own lazy loader asks for it (`?dpl=<its build>`), each
  * marked so the gateway's log names who answered. */
 const lazyFiles=async(page,files,identity,label)=>page.evaluate(async({files,identity,label})=>{ const out=[]; let n=0; for(const file of files) { const pair=`${label}-${n++}`; try { const answer=await fetch(`${file}?dpl=${identity}&pair=${pair}`,{cache:'no-store'}); const bytes=new Uint8Array(await answer.arrayBuffer()); const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(byte=>byte.toString(16).padStart(2,'0')).join(''); out.push({file,pair,status:answer.status,type:answer.headers.get('content-type'),size:bytes.length,digest}); } catch(error) { out.push({file,pair,status:String(error),digest:null}); } } return out; },{files,identity,label});
 /** Each fetched file judged by its bytes against the build that names it (#3527, scripts/pair-handoff-verdict.mjs servedBytes). */
 const bytesOf=(/** @type {any[]} */ fetched,/** @type {Map<string,string>} */ manifest)=>fetched.map(found=>({file:found.file,status:found.status,type:found.type??null,size:found.size??null,digest:found.digest??null,expected:manifest.get(found.file)??null}));
 /** A deferred module of a build run in a tab's own retained document (#3527): a script chunk of that build the document
  * has not loaded yet, added to it as its own loader adds one (`?dpl=<build>`), seen run there by the bundler's chunk
  * registry being called while it loads. Only a chunk is chosen, never a runtime; with no registry, or no chunk left, it
  * is not observed (null). */
 const runDeferred=async(page,files,identity)=>page.evaluate(async({files,identity})=>{
  const loaded=new Set(performance.getEntriesByType('resource').map(entry=>new URL(entry.name).pathname));
  const scope=/** @type {any} */ (globalThis);
  const registryOf=()=>scope.TURBOPACK??scope.webpackChunk_N_E??null;
  if(!registryOf()||typeof registryOf().push!=='function') return {executed:null,file:null,why:'no chunk registry in the document'};
  for(const file of files.filter(found=>found.endsWith('.js')&&!loaded.has(found))) {
   const text=await (await fetch(`${file}?dpl=${identity}`,{cache:'no-store'})).text().catch(()=>'');
   if(!/^\s*\(\s*(globalThis\.TURBOPACK|self\.webpackChunk)/.test(text)||/TURBOPACK_CHUNK_LISTS|__turbopack_load__|function registerChunk/.test(text.slice(0,4000))) continue;
   const registry=registryOf(); const push=registry.push; let pushed=0;
   registry.push=function(...args) { pushed++; return push.apply(this,args); };
   const loadedNow=await new Promise(resolve=>{ const script=document.createElement('script'); script.src=`${file}?dpl=${identity}`; script.onload=()=>resolve(true); script.onerror=()=>resolve(false); document.head.append(script); });
   registry.push=push;
   return {executed:loadedNow?pushed>0:false,file,why:loadedNow?null:'the script did not load'};
  }
  return {executed:null,file:null,why:'no chunk of the build left unloaded'};
 },{files,identity}).catch(error=>({executed:null,file:null,why:String(error?.message).slice(0,80)}));

 // Baseline journeys on A: the controls each later journey is compared with.
 const choices=['30','60','120','300'];
 const firstChoice=choices.find(choice=>choice!==oldChoice), secondChoice=choices.find(choice=>choice!==firstChoice&&choice!==oldChoice);
 const baselineChoice=await pressChoice(oldTab,firstChoice,admin.person);
 note(`baseline Server Action from the old tab: ${JSON.stringify(baselineChoice.actions)}; choice read back ${baselineChoice.saved}`);
 const baselineMove=await anchored('baseline move to Doing',member.person,'Doing',1000,()=>move(member.cookie,'Doing',1000));
 const baselineComment=token('comment');
 const baselineCommented=await timed('a comment through the Plan board gate',{comment:baselineComment}).send(()=>call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:baselineComment}));
 note(`baseline move ${baselineMove.status}, comment ${baselineCommented.status}`);
 // A lost acknowledgement and a retry, on A alone: the comment's answer is cut off before it is read, and the page sends
 // the same comment again with the same request key, as the Plan board's page does (#3522, the Add-on's comment request
 // key: addons/plan-board/store/comments.mjs commentOnce, tests/plan-board-comment-retry.spec.ts).
 const lostAck=token('comment'), lostKey=keyFrom(lostAck);
 // The whole request is sent and the connection is dropped 1.5 s later, its answer unread: the Add-on has committed it.
 const lostWrite=timed('a comment through the Plan board gate',{comment:lostAck});
 const lostAnswer=await lostWrite.send(()=>handWritten('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:lostAck,request:lostKey},{dropAfter:1500}));
 const retried=await lostWrite.send(()=>call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:lostAck,request:lostKey}));
 note(`a comment whose answer was lost (${lostAnswer}), sent again: ${retried.status}`);
 // The baseline Agent event: one Turn answered on A with no switch, its answer counted in the Engine's own session.
 const baselineWord=token('pair-event');
 const baselineTurn=await conversationTurn(admin.cookie,baselineWord);
 note(`baseline Turn ${baselineTurn.status} ${baselineTurn.state}`);
 await sleep(4000);

 // ---- The baseline gate (#3652's follow-up, CAIO on #3652): A alone under the very probes the switch is judged by ----
 // Nothing else is asked for 35 s: the same journeys at the same cadence with the same requests in flight, so each
 // probe's longest wait here is what the probes themselves cost the host (scripts/pair-handoff-verdict.mjs
 // cleanBaseline). The baseline above also runs the baseline journeys, its tabs and a Turn, so it measures more than
 // the probes.
 // It begins after 20 s more with nothing asked, unjudged: run 50488034424's gate began 4 s after the baseline Turn's
 // answer and its first seconds were that Turn's work still draining (A alone answered its health in 49 ms at p50 once
 // it had), which is not the probes' cost.
 phase('baseline gate: A alone under the probes, nothing else asked');
 await sleep(18000);
 await databaseWork('the gate\'s start');
 await sleep(2000);
 const gateFrom=now();
 await sleep(15000);
 const baselineGate={from:gateFrom,to:now()};
 await databaseWork('the gate\'s end');

 // ---- Warm-up: the candidate B beside A, a page process, private, with no traffic ----
 phase('warm-up: candidate B started privately as a page process (the recurring switch begins)');
 const heldWord=token('pair-event');
 const heldTurn=await conversationTurn(admin.cookie,heldWord);
 note(`held Turn started on A before B exists: ${heldTurn.status} ${heldTurn.state}`);
 const connectionsBefore={web:await connectionsOf(webA)};
 const engineAddresses=[...names].filter(([,name])=>name===engineName).map(([ip])=>ip);
 const toEngine=list=>list?list.filter(found=>engineAddresses.includes(found.remote.ip)):null;
 note(`A holds ${toEngine(connectionsBefore.web)?.length??'(unread)'} connections to the Engine before B starts`);
 const aInspect=await inspect(webA);
 const webNetworks=Object.keys(aInspect.NetworkSettings.Networks);
 // A candidate's environment is A's, with its role: a page process (lib/web-role.mjs), or a second owner (a broken fixture).
 const roleEnv=(/** @type {'page'|'owner'} */ role)=>[...aInspect.Config.Env.filter(entry=>!entry.startsWith('GTMWORKS_WEB_ROLE=')),...(role==='page'?['GTMWORKS_WEB_ROLE=page']:[])];
 const startCandidate=async(/** @type {string} */ name,/** @type {string} */ image,/** @type {'page'|'owner'} */ role)=>{
  await docker('DELETE',`/containers/${name}?force=true`).catch(()=>null);
  const id=(await docker('POST',`/containers/create?name=${name}`,{Image:image,Env:roleEnv(role),Cmd:aInspect.Config.Cmd,Entrypoint:aInspect.Config.Entrypoint,Healthcheck:aInspect.Config.Healthcheck,Labels:{'gtmworks.pair-proof':role==='page'?'candidate':'second owner'},HostConfig:{NetworkMode:webNetworks[0]}})).Id;
  for(const network of webNetworks.slice(1)) await docker('POST',`/networks/${network}/connect`,{Container:id});
  return id;
 };
 const ipsOf=async(/** @type {string} */ container)=>Object.values((await inspect(container))?.NetworkSettings?.Networks??{}).map(network=>network.IPAddress).filter(Boolean);
 /** A candidate's start, audited until `settleMs` after it is healthy: every connection it opens or accepts but the
  * gateway's, every request it makes through the gateway (the database API, the Add-on), every database session from
  * its address, every process beside its web server, and a Turn resumed in its log. A connection with the gateway is
  * not judged by itself: every request it carried is in the gateway's own log, judged one by one (one inside the run's
  * own private checks is a read it asked for, withRequests), except one the candidate holds open over 20 s (a socket,
  * whose log line is written only when it closes). Any other connection is kept with when it was first and last seen
  * (`connections`): one opened and gone inside a private check is a call of one answer that check's render made, and any
  * other an effect (withRequests, #3591). A database session is an effect even inside a private check (#3532). A read of the sessions,
  * the processes or the log that fails is recorded (`unread`), never taken for none. */
 const auditStart=async(/** @type {string} */ container,/** @type {string} */ label,{settleMs=20000,during=null}={})=>{
  const startedAt=now();
  const seen=[]; let sampled=0, ready=null, duringDone=null, duringEnd=null;
  /** @type {Set<string>} what could not be read, so its absence proves nothing (#3532) */
  const unread=new Set();
  /** @type {Map<number,{from:number,to:number}>} each outbound connection to the gateway, by its local port */
  const held=new Map();
  /** Every other connection's life across the polls (scripts/pair-handoff-connections.mjs, #3591): a poll that fails proves
   * nothing, so only a later successful one ends a life, and a failed poll is missing coverage. */
  const lives=connectionLives();
  const ips=await ipsOf(container);
  while(now()-startedAt<180000) {
   const list=await connectionsOf(container).catch(()=>null);
   /** @type {{ends:string,what:string}[]} */
   const others=[];
   if(!list) lives.poll(null,Date.now(),now());
   if(list) {
    sampled++;
    for(const found of list) {
     const inbound=found.local.port===3000;
     const peer=names.get(found.remote.ip)??found.remote.ip;
     if(peer==='gateway') { if(!inbound) held.set(found.local.port,{from:held.get(found.local.port)?.from??now(),to:now()}); continue; }
     if(ips.includes(found.remote.ip)||found.remote.ip==='127.0.0.1'||found.remote.ip==='::1') continue;
     const what=`${inbound?'in':'out'} ${peer}:${inbound?found.local.port:found.remote.port}`;
     const ends=`${found.local.port} ${found.remote.ip}:${found.remote.port}`;
     others.push({ends,what});
    }
    lives.poll(others,Date.now(),now());
    const sessions=Number(await sql(`select count(*) from pg_stat_activity where client_addr in (${ips.map(ip=>`'${ip}'`).join(',')||"'0.0.0.0'"})`).catch(()=>'NaN'));
    if(!Number.isInteger(sessions)) unread.add('database sessions');
    else if(sessions) seen.push({at:now(),kind:'database session',what:`${sessions} sessions from the candidate`});
   }
   if(!ready&&(await inspect(container))?.State?.Health?.Status==='healthy') { ready=now(); note(`${label}: healthy ${Math.round(ready-startedAt)} ms after start`); if(during) duringDone=during().finally(()=>{ duringEnd=now(); }); }
   // The settle period is sampled too, from readiness, or from the end of the run's own checks when there are some.
   const settledFrom=during?duringEnd:ready;
   if(settledFrom&&now()-settledFrom>settleMs) break;
   await sleep(250);
  }
  if(duringDone) await duringDone;
  // A call the database declares stable or immutable is a read (`pg_proc.provolatile`); any other call through
  // `/rest/v1/rpc/` may write, so it is judged as a write (#3523).
  const called=[...new Set((await gatewayLog('|POST|/rpc/')).filter(line=>line.method==='POST'&&line.uri.startsWith('/rpc/')).map(line=>line.uri.slice(5)).filter(name=>/^[a-z_][a-z0-9_]*$/.test(name)))];
  const readOnly=new Set(called.length?(await sql(`select proname from pg_proc group by proname having bool_and(provolatile in ('s','i')) and proname in (${called.map(name=>`'${name}'`).join(',')})`).catch(()=>'')).split('\n').filter(Boolean):[]);  // Through the gateway: every request from the candidate's address, its method and path (never its query).
  // Read by every address named as one of the candidate's, its own among them: the log's second field.
  const named=new Set(ips.map(ip=>names.get(ip)).filter(Boolean));
  const addresses=[...new Set([...ips,...[...names].filter(([,name])=>named.has(name)).map(([address])=>address)])];
  const requests=(addresses.length?await gatewayLog(...addresses.map(address=>`|${address}|`)):[]).filter(line=>ips.some(ip=>names.get(ip)===line.from||line.from===ip)&&line.at>=0).map(line=>({at:now(),kind:'request',what:`${line.method} ${line.uri}`,method:line.method==='POST'&&line.uri.startsWith('/rpc/')&&readOnly.has(line.uri.slice(5))?'CALL':line.method,stamp:line.at}));
  const processes=(await inside(container,['sh','-c','for f in /proc/[0-9]*/cmdline; do tr "\\0" " " < "$f"; echo; done 2>/dev/null']).catch(()=>{ unread.add('processes'); return {out:''}; })).out.split('\n').map(line=>line.trim()).filter(Boolean);
  if(!processes.length) unread.add('processes');
  // Beside the server: its own health check, this read, and `runc init`, the container runtime starting an exec (a
  // health check or one of the run's reads) before it becomes that command, none of them the app's.
  const extra=processes.filter(line=>!/scripts\/web-server\.mjs|fetch\('http:\/\/127\.0\.0\.1:3000\/api\/health'\)|^sh -c |\/proc\/\[0-9\]|^tr |^node lib\/install-env\.mjs|^runc init$/.test(line));
  const log=(await docker('GET',`/containers/${container}/logs?stdout=true&stderr=true&tail=200`,undefined,{raw:true}).catch(()=>{ unread.add('log'); return ''; })).replace(/[^\x20-\x7e\n]/g,'');
  const resumed=log.split('\n').filter(line=>/resum|Turns not resumed/i.test(line)).map(line=>line.trim().slice(0,160));
  for(const [port,{from,to}] of held) if(to-from>20000) seen.push({at:from,kind:'connection',what:`out gateway, held ${Math.round((to-from)/1000)} s from port ${port}`});
  const effects=[...seen,...extra.map(line=>({at:now(),kind:'process',what:line.slice(0,120)})),...resumed.map(line=>({at:now(),kind:'resume',what:line}))];
  if(lives.unread) unread.add('connections');
  return {sampled,ready,effects,connections:lives.lives,requests,processes,resumed,unread:[...unread]};
 };
 // Requests through the gateway, judged once a start is over (scripts/pair-handoff-verdict.mjs withRequests).
 const wall=()=>Date.now();
 const warmStart=now(), warmWall=wall();
 candidate=await startCandidate(candidateName,candidateImage,'page');
 await docker('POST',`/containers/${candidate}/start`);
 await remember(candidate,'candidate');
 const firstStart=await auditStart(candidate,'candidate B, first start');
 assert.ok(firstStart.ready,'the candidate became healthy within three minutes');
 const firstStartWall=wall();
 const b=await buildOf(candidate);
 builds.B=b.identity; statics.B=new Set(b.statics);
 for(const one of probes) one.builds(builds);
 digests.B=await digestsOf(candidate);
 const compared=compareBuilds(a,b);
 evidence.identities.B={image:await imageOf(candidate),identity:b.identity,build:b.buildId,actions:b.actions.length,actionKeyHash:b.actionKeyHash,statics:b.statics.length,digests:digests.B.size,compared,sharedActions:compared.actions.shared,aStaticsMissingInB:compared.statics.onlyA};
 evidence.identities.candidateProcesses=firstStart.processes;
 note(`candidate B: identity ${b.identity}, build ${b.buildId}, ${compared.actions.shared} of ${a.actions.length} Server Action ids shared with A, ${compared.statics.onlyA} of A's static files missing in B`);
 note(`candidate's first start: ${firstStart.sampled} samples, effects ${[...firstStart.effects,...firstStart.connections].map(effect=>effect.what).join(', ')||'none'}`);
 // Repeated starts: the same candidate started again twice, each audited the same way, the held Turn still working.
 const repeated=[];
 for(let again=1;again<=2;again++) {
  const from=wall();
  await docker('POST',`/containers/${candidate}/restart?t=10`);
  repeated.push({audit:await auditStart(candidate,`candidate B, start ${again+1}`),from,to:wall()});
 }
 /** A candidate warmed privately before it is validated (#3755), B before the switch and each failure case's candidate
  * before its gate: the pages a Member's visit asks of a page process, the signed-out page and a Member's Home, each
  * rendered three times from inside it, so the first Members routed to it after the commit are not the ones its first
  * renders keep waiting. A candidate started again for a case had served only the signed-out page to the gate, and its
  * first Home took over a second. What it answered is not judged here: a candidate that cannot render is the gate's and
  * the watcher's to refuse. One process in the container asks them all, one after another. Each carries the install's
  * own key (lib/open-turns-read.mjs ownerKey), as the private checks do: a render the install asks for itself notes no
  * Member as active (lib/member-activity.mjs notesActivity, #3766). @param {string} container */
 const warmPrivately=container=>inside(container,['node','-e',`(async()=>{ for(let round=0;round<3;round++) for(const [path,cookie] of [['/sign-in',''],[process.argv[1],process.env.PAIR_COOKIE]])
  await fetch('http://127.0.0.1:3000'+path,{headers:{cookie,'${ownerKeyHeader}':process.env.PAIR_KEY},redirect:'manual'}).then(r=>r.text(),()=>null); })()`,`/c/${slug}/home`],{env:[`PAIR_COOKIE=${member.cookie}`,`PAIR_KEY=${loopKey}`],timeout:60000}).catch(()=>null);
 // The run's own private signed-in checks: Home and Account, each through B's own address from inside it, as the
 // Owner, each in a window of its own; the candidate is then sampled 20 s more after the last. Each page's result is
 // kept, redacted (#3532): its status, where a redirect pointed (its path only), the build it names, whether it carries
 // its own signed-in marker (Home's dashboard; Settings, still keyed `account` as the grader's privatePages
 // name it, by Your voice's longest recording) and whether it is a sign-in form. A redirect is
 // not followed: a page that sends the person to sign in is that answer, never the sign-in page's 200.
 const windows=[];
 /** @type {{page:string,status:number|string|null,location:string|null,build:string|null,signedIn:boolean|null,signInForm:boolean|null}[]} */
 const privatePagesSeen=[];
 const privateCheck=async()=>{
  for(const [page,path,marker] of [['home',`/c/${slug}/home`,'class="home-dashboard"'],['account',`/c/${slug}/settings?section=your-voice`,'id="yv-limit"']]) {
   const window={from:now(),wallFrom:wall()};
   const visit=await inside(candidate,['node','-e',`const [path,marker,a,b]=process.argv.slice(1);
fetch('http://127.0.0.1:3000'+path,{headers:{cookie:process.env.PAIR_COOKIE,'${ownerKeyHeader}':process.env.PAIR_KEY},redirect:'manual'}).then(async r=>{const t=await r.text(); const at=r.headers.get('location');
console.log(JSON.stringify({status:r.status,location:at?new URL(at,'http://candidate').pathname:null,build:t.includes(b)?(t.includes(a)?'mixed':'B'):t.includes(a)?'A':null,signedIn:t.includes(marker),signInForm:t.includes('autocomplete="current-password"')}));},e=>console.log(JSON.stringify({status:'failed'})))`,path,marker,builds.A??'',b.identity??''],{env:[`PAIR_COOKIE=${admin.cookie}`,`PAIR_KEY=${loopKey}`]}).catch(()=>({out:''}));
   let result={status:null,location:null,build:null,signedIn:null,signInForm:null};
   try { result={...result,...JSON.parse(visit.out.trim().split('\n').pop()??'')}; } catch { /* unread: no result */ }
   privatePagesSeen.push({page,...result,location:result.location?.replace(slug,'<slug>')??null});
   window.to=now(); window.wallTo=wall(); window.what=`${page}: ${result.status} ${result.build??'?'}${result.signedIn?' signed in':''}${result.signInForm?' sign-in form':''}`;
   windows.push(window);
  }
  // B warmed as each failure case's candidate is (#3755), inside this audit and in a window of its own (#3766): its
  // private checks drew Home once, and the first Members routed to it at the switch waited 1.1-1.2 s (run 50524824020).
  // Its renders are judged as the checks' are, so a write one of them made (a Member noted as active) fails the line.
  const warm={from:now(),wallFrom:wall()};
  await warmPrivately(candidate);
  windows.push({...warm,to:now(),wallTo:wall(),what:'warm-up: sign-in and Home, three rounds'});
 };
 const privateFrom=wall();
 const privateAudit=await auditStart(candidate,'candidate B, private checks',{during:privateCheck});
 const privateTo=wall();
 note(`candidate's private signed-in checks: ${windows.map(window=>window.what).join('; ')}`);
 observe('candidate start-up: first start, before traffic and while warming','quietStartup',[withRequests(firstStart,[],{from:warmWall,to:firstStartWall})]);
 // Each restart is observed on its own: one never ready or never sampled leaves the whole unobserved (no samples), and
 // what one could not read is unread for the whole; an effect any of them recorded fails it all the same.
 const restarts=repeated.map(({audit,from,to})=>withRequests(audit,[],{from,to}));
 observe('candidate start-up: repeated starts','quietStartup',[{sampled:restarts.every(one=>one.ready&&one.sampled)?restarts.reduce((sum,one)=>sum+one.sampled,0):0,unread:[...new Set(restarts.flatMap(one=>one.unread))],effects:restarts.flatMap(one=>one.effects),privateReads:restarts.flatMap(one=>one.privateReads)}]);
 observe('candidate start-up: private signed-in checks','privateStartup',[{...withRequests(privateAudit,windows,{from:privateFrom,to:privateTo}),pages:privatePagesSeen}]);
 evidence.startup={first:{ready:firstStart.ready-warmStart,samples:firstStart.sampled},repeated:repeated.map(({audit})=>({samples:audit.sampled,effects:audit.effects.length+audit.connections.length})),privateWindows:windows.map(({from,to,what})=>({from,to,what}))};
 const candidateLog=(await docker('GET',`/containers/${candidate}/logs?stdout=true&stderr=true&tail=40`,undefined,{raw:true})).replace(/[^\x20-\x7e\n]/g,'').split('\n').map(line=>line.trim()).filter(line=>line&&!/key|token|secret|password/i.test(line)).map(line=>line.slice(0,160));
 evidence.identities.B.log=candidateLog;
 // Turn ownership: which web processes hold Engine connections now, with the held Turn still working.
 const ownersOfTurn={A:toEngine(await connectionsOf(webA))?.length??null,B:toEngine(await connectionsOf(candidate))?.length??null};
 note(`Engine connections with the held Turn working: A ${ownersOfTurn.A}, B ${ownersOfTurn.B}`);
 evidence.turnSockets={beforeB:toEngine(connectionsBefore.web)?.length??null,warm:ownersOfTurn};


 // The routing gate every switch to a candidate passes before any traffic moves (the proof's own, since no updater path
 // exists): the candidate's own health check says healthy, a page it serves privately names the build expected of it,
 // and the pair it would make names the Add-on image the install runs (the pin). A refused attempt routes nothing.
 const gateAttempts=[];
 const gate=async(container,pair)=>{
  const health=(await inspect(container))?.State?.Health?.Status??'gone';
  const served=health!=='healthy'?'not asked':(await inside(container,['node','-e',"fetch('http://127.0.0.1:3000/sign-in').then(async r=>console.log(r.status+((await r.text()).includes(process.argv[1])?' build':' other')),()=>console.log('unreachable'))",pair.build]).catch(()=>({out:'unreachable'}))).out.trim();
  return [...(health==='healthy'?[]:[`health ${health}`]),...(health==='healthy'&&served!=='200 build'?[`served ${served}`]:[]),...(pair.addon===runningAddon?[]:['the pair breaks the Add-on pin'])];
 };
 /** One attempt to route page parts to a candidate through the gate. Returns whether it routed. */
 const attemptSwitch=async(what,expected,container,pair,conf,{identities=null}={})=>{
  const refused=await gate(container,pair);
  const routed=!refused.length;
  if(routed) await route(conf,what,identities); else note(`gateway refused: ${what} (${refused.join(', ')})`);
  gateAttempts.push({what,expected,routed,refused});
  return routed;
 };
 /** A description saved as a person's page saves it: the text it opened named with the new one. */
 const saveDescription=async(cookie,description)=>{
  const opened=(await call('GET',`${addonPath}/api/cards/${card}`,cookie)).body?.description??'';
  return timed('a card description',{described:description}).send(()=>call('PATCH',`${addonPath}/api/cards/${card}`,cookie,{description,opened}));
 };
 const descriptionNow=async()=>(await call('GET',`${addonPath}/api/cards/${card}`,member.cookie)).body?.description??null;
 const startHealthy=async(container)=>{ await docker('POST',`/containers/${container}/start`); for(let left=240;left>0;left--) { if((await inspect(container))?.State?.Health?.Status==='healthy') return true; await sleep(500); } return false; };
 const pairB={build:b.identity,addon:runningAddon};
 // The routings of the pair: page parts to B with every document kept on its own build; back to A with B kept for
 // the documents it drew; and A alone, with B retired.
 const switched=()=>routedConf({page:candidateName,builds:{[builds.A]:'web',[builds.B]:candidateName}});
 const back=()=>routedConf({page:'web',builds:{[builds.A]:'web',[builds.B]:candidateName}});
 const alone=()=>routedConf({page:'web',builds:{[builds.A]:'web'}});

 // ---- The switch: page parts routed to B; every API route, stream and socket stays on the owner, A ----
 phase('switch: page parts routed to B; the owner (A) keeps every API route, stream, socket and Turn');
 // Delayed replies to the old tab (#3525): A's smallest file of at least 150 KB (its largest under it when none is)
 // and an RSC read of its page, asked before the switch and answered by the gateway at a twelfth of each reply's size
 // a second, as it was sent the first time, so each is still arriving when the switch commits. The file must be A's own
 // (its digest the one A's container holds).
 const [slowSize,slowFile]=(await inside(webA,['sh','-c',"cd /app/.next && find static -type f -name '*.js' -exec wc -c {} + | grep -v ' total$' | sort -n | awk '{last=$0} !found&&$1>=150000{print;found=1} END{if(!found)print last}'"])).out.trim().split(/\s+/);
 const slowDigest=(await inside(webA,['sh','-c',`sha256sum /app/.next/${slowFile}`])).out.trim().split(/\s+/)[0];
 const oldPage=new URL(oldTab.url()).pathname;
 // The RSC read's own bytes, its `pair` marker (the only part of the address that differs between reads) taken out, so a
 // read of the same page made on A just before it is the reference a delayed one must match whole (#3527).
 const rscDigest=async(/** @type {string} */ pair)=>oldTab.evaluate(async({page,identity,pair})=>{ const answer=await fetch(`${page}?pair=${pair}`,{headers:{RSC:'1','x-deployment-id':identity},cache:'no-store'}); const text=(await answer.text()).split(pair).join('<pair>'); return {status:answer.status,digest:[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(byte=>byte.toString(16).padStart(2,'0')).join(''),size:text.length}; },{page:oldPage,identity:builds.A,pair}).catch(()=>({status:'failed',digest:null,size:null}));
 const sent=await oldTab.evaluate(async({file,identity,page,pairs})=>{
  // The bytes on the wire (compressed), or the body's own when the browser does not say.
  const sizeOf=async(url,init)=>{ const body=await (await fetch(url,{...init,cache:'no-store'})).arrayBuffer(); return performance.getEntriesByName(new URL(url,location.href).href).at(-1)?.encodedBodySize||body.byteLength; };
  return {file:await sizeOf(`/_next/${file}?dpl=${identity}&pair=${pairs.file}`),read:await sizeOf(`${page}?pair=${pairs.read}`,{headers:{RSC:'1','x-deployment-id':identity}})};
 },{file:slowFile,identity:builds.A,page:oldPage,pairs:{file:token('size-file'),read:token('size-rsc')}});
 // Reference reads back to back, in the state the delayed read is asked in (#3652), until two in a row agree, at most
 // five, every one recorded (#3760): the page alternates between two states 48 bytes apart (runs 50492159937 and
 // 50509558944: 41946 and 41898 bytes), so two reads alone can land on both and leave the delayed read with no fixed
 // reference and its broken twin uncaught. The verdict takes the first agreeing pair (fixedReference).
 const rscReferences=[];
 for(let read=0;read<5;read++) {
  rscReferences.push(await rscDigest(token('reference-rsc')));
  const agreed=fixedReference(rscReferences.slice(-2).map(found=>found.digest),rscReferences.slice(-2).map(found=>found.size));
  if(agreed.digest!==null||agreed.size!==null) break;
 }
 note(`reference reads of the old tab's RSC page: ${rscReferences.map(found=>found.size).join(', ')} bytes`);
 const paceOf=(/** @type {number} */ bytes)=>Math.max(16,Math.floor(bytes/12));
 const delayedFrom=now();
 const delayedPairs={file:token(`slow-${paceOf(sent.file)}`),read:token(`slow-${paceOf(sent.read)}`)};
 const delayedReplies=oldTab.evaluate(async({file,identity,pairs})=>{
  const fileAnswer=await fetch(`/_next/${file}?dpl=${identity}&pair=${pairs.file}`,{cache:'no-store'});
  const bytes=new Uint8Array(await fileAnswer.arrayBuffer());
  const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  return {file:{status:fileAnswer.status,size:bytes.length,digest}};
 },{file:slowFile,identity:builds.A,pairs:{file:delayedPairs.file}}).then(found=>({...found,at:now()}),error=>({error:String(error?.message).slice(0,120),at:now()}));
 const delayedRead=oldTab.evaluate(async({path,identity,pair,builds})=>{
  const answer=await fetch(`${path}?pair=${pair}`,{headers:{RSC:'1','x-deployment-id':identity},cache:'no-store'});
  const text=(await answer.text()).split(pair).join('<pair>');
  const names=text.includes(builds.A)&&text.includes(builds.B)?'mixed':text.includes(builds.A)?'A':text.includes(builds.B)?'B':null;
  return {status:answer.status,type:answer.headers.get('content-type'),size:text.length,names,digest:[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(byte=>byte.toString(16).padStart(2,'0')).join('')};
 },{path:oldPage,identity:builds.A,pair:delayedPairs.read,builds}).then(found=>({...found,at:now()}),error=>({error:String(error?.message).slice(0,120),at:now()}));
 await sleep(1000);
 // A late answer: a comment whose request is half sent on A's routing and finished after the switch's commit.
 const lateComment=token('comment');
 // The switch's commit: the time B was confirmed serving new visits, or 0 when it never was (then nothing is scored as
 // crossing it).
 let committed=0;
 const lateStatus=await timed('a comment through the Plan board gate',{comment:lateComment}).send(()=>handWritten('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:lateComment},{between:async()=>{ const routed=await attemptSwitch('page parts to B','accepted',candidate,pairB,switched(),{identities:['B']}); if(routed&&routings.at(-1)?.confirmed===true) committed=now(); }}));
 note(`a comment half sent before the switch and finished after it (the switch committed at ${committed} ms): ${lateStatus}`);
 const [delayedFile,delayedRsc]=await Promise.all([delayedReplies,delayedRead]);
 note(`delayed replies to the old tab across the switch (${sent.file} and ${sent.read} bytes sent): file ${delayedFile.file?.status??delayedFile.error} ${delayedFile.file?.digest===slowDigest?'A\'s own':'other'}, RSC ${delayedRsc.status??delayedRsc.error}, both after the commit: ${delayedFile.at>committed&&delayedRsc.at>committed}`);
 // New visits after the commit: a new tab, then a candidate-era Settings tab of the Member, with a marker and a draft.
 const memberContext=await contextOf(member);
 const newTab=await memberContext.newPage(); const newSeen=watch(newTab,'new tab');
 const newOpened=await newTab.goto(`/c/${slug}/home`,{waitUntil:'networkidle'}).catch(()=>null);
 const newVisit=await visitOf(newTab,newSeen,0,{route:'/c/<slug>/home',status:newOpened?.status()??null});
 const bTab=await memberContext.newPage(); const bSeen=watch(bTab,'candidate-era tab');
 await bTab.goto(`/c/${slug}/settings?section=your-voice`,{waitUntil:'networkidle'});
 const bIdentity=generationOf(await bTab.content());
 const bMarker=token('tab'), bDraft=token('draft');
 await bTab.evaluate(marker=>{ /** @type {any} */ (window).pairMarker=marker; },bMarker);
 if(!await fillDraft(bTab,bDraft)) note('the candidate-era tab could not keep a draft');
 note(`candidate-era tab opened on Settings at generation ${bIdentity}`);
 // A page drawn by B while the held Turn works (#3532): B holds no Turn, so it reads the Turns open now from the owner
 // (lib/open-turns-read.mjs) and draws the held Turn's Agent working. The owner is asked, through the gateway's `/api/`,
 // whether the held Turn is still open, so a Turn that ended first decides nothing; and a read of the owner from B is looked
 // for in the gateway's log by the render's own id (#3561, #3591): the member-page probe renders on B too, and its reads are
 // never counted for this one.
 /** The Conversations whose Turns the owner holds open now (lib/open-turns-read.mjs, through the gateway's `/api/`), or
  * null when the read failed. */
 const openNow=async()=>{ const answer=await fetch(`${origin}${openTurnsPath}?company=${company}`,{headers:{[ownerKeyHeader]:/** @type {string} */ (await ownerKey({SUPABASE_SERVICE_ROLE_KEY:service}))}}).catch(()=>null); const body=answer?.ok?await answer.json().catch(()=>null):null; return Array.isArray(body?.turns)?new Set(body.turns.map(found=>found.conversation)):null; };
 const heldOpen=async()=>{ const open=await openNow(); return open?open.has(heldTurn.conversation):null; };
 const openBefore=await heldOpen();
 // The render's own id, the gateway's (`X-Pair-Request`), to find B's own owner read among its lines (ownerReadDuring, #3591).
 const renderStart=Date.now();
 const workingPage=await call('GET',`/c/${slug}/home`,admin.cookie).catch(()=>({status:'failed',text:'',headers:null}));
 const renderEnd=Date.now();
 const openAfter=await heldOpen();
 const workingDrawn={status:workingPage.status,drawnBy:generationOf(workingPage.text??''),working:new RegExp(`data-agent="${profile.id}"[^>]*data-state="working"`).test(workingPage.text??''),open:openBefore===true&&openAfter===true?true:openBefore===null||openAfter===null?null:false,start:renderStart,end:renderEnd,render:workingPage.headers?.get('x-pair-request')??null};
 note(`a page drawn by ${workingDrawn.drawnBy} with the held Turn ${workingDrawn.open?'open':'not seen open'}: its Agent ${workingDrawn.working?'working':'not drawn working'}`);
 // The old tab's lazily loaded files: every static file of A's build, asked as its own loader asks (`?dpl=<A>`).
 const oldLazy=await lazyFiles(oldTab,a.statics,builds.A,token('pair-lazy-a'));
 const oldLazyMissing=oldLazy.filter(found=>found.status!==200);
 // And one deferred module of A's, not yet loaded by the old tab's document, run in it after the switch (#3527).
 const oldModule=await runDeferred(oldTab,a.statics,builds.A);
 note(`a deferred module of A run in the old tab after the switch: ${oldModule.executed===true?'ran':oldModule.executed===false?'did not run':`not observed (${oldModule.why})`}`);
 note(`old tab's static files of A after the switch: ${oldLazy.length-oldLazyMissing.length} answered, ${oldLazyMissing.length} missing`);
 // The old tab's API through the gateway: a route and the Add-on, each marked; the owner answers both.
 const apiPair=token('pair-api');
 const oldApi=await oldTab.evaluate(async({path,pair})=>{ const out=[]; for(const [n,one] of ['/api/health',`${path}/api/me`].entries()) { const answer=await fetch(`${one}?pair=${pair}-${n}`,{cache:'no-store'}); out.push({path:one.replace(/\/c\/[^/]+/,'/c/<slug>'),pair:`${pair}-${n}`,status:answer.status}); } return out; },{path:addonPath,pair:apiPair});
 note(`old tab's API after the switch: ${JSON.stringify(oldApi.map(({path,status})=>({path,status})))}`);
 // The old tab's Server Action after the switch: the same press as the baseline's, the other choice.
 const switchedChoice=await pressChoice(oldTab,secondChoice,admin.person);
 note(`old tab's Server Action after the switch: ${JSON.stringify(switchedChoice.actions)}; choice read back ${switchedChoice.saved}`);
 const oldMarkerAfterAction=await markerOf(oldTab);
 const oldDraftAfterSwitch=await draftOf(oldTab);
 // The Member's writes through the owner: a description saved (a draft sent), a comment, a move, each read back.
 const draft=token('draft');
 const drafted=await saveDescription(member.cookie,draft);
 const overlapComment=token('comment');
 const overlapCommented=await timed('a comment through the Plan board gate',{comment:overlapComment}).send(()=>call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:overlapComment}));
 const overlapMove=await anchored('a move to Done during the overlap',member.person,'Done',2000,()=>move(member.cookie,'Done',2000));
 // Competing writes to one key from both generations at once: the same card's description, opened from the same text,
 // saved through A (inside its own process) and through B (inside its own). The one owner, the Add-on, must serialize them.
 const competing={A:token('same-key-a'),B:token('same-key-b')};
 const competedFrom=(await call('GET',`${addonPath}/api/cards/${card}`,member.cookie)).body?.description??'';
 const competeThrough=(container,text)=>inside(container,['node','-e',`fetch('http://127.0.0.1:3000${addonPath}/api/cards/${card}',{method:'PATCH',headers:{cookie:process.env.PAIR_COOKIE,'content-type':'application/json'},body:process.env.PAIR_BODY}).then(r=>console.log(r.status))`],{env:[`PAIR_COOKIE=${member.cookie}`,`PAIR_BODY=${JSON.stringify({description:text,opened:competedFrom})}`]}).then(ran=>Number(ran.out.trim())||ran.out.trim());
 const [competedA,competedB]=await Promise.all([competeThrough(webA,competing.A),competeThrough(candidate,competing.B)]);
 const competedTo=await descriptionNow();
 note(`competing writes to one description: through A ${competedA}, through B ${competedB}; kept ${competedTo===competing.A?'A\'s':competedTo===competing.B?'B\'s':'neither'}`);
 note(`Member's writes: description ${drafted.status}, comment ${overlapCommented.status}, move ${overlapMove.status}`);
 // The Plan board's composer in a real browser at the install's own ingress (#3522, #3613, #3527): the Member's tab drawn
 // by B opens the card, and its first comment is sent through the gateway and saved, its 201 then cut halfway through
 // its JSON on the way back (a loopback server hands the browser the Add-on's own status and headers and half its
 // body). The page must send the same key once more, draw the comment it is answered with once, let the box go and throw
 // nothing; then a second comment, answered whole, saves and draws once too.
 const composer=await (async()=>{
  /** @type {{status:number,json:string}[]} */ const handed=[];
  const cutServer=createServer((request,response)=>{ request.resume(); const {status,json}=/** @type {{status:number,json:string}} */ (handed.shift()); response.writeHead(status,{'content-type':'application/json','content-length':String(Buffer.byteLength(json))}); response.write(json.slice(0,Math.floor(json.length/2))); setTimeout(()=>response.socket?.destroy(),50); });
  await new Promise(resolve=>cutServer.listen(0,'127.0.0.1',()=>resolve(undefined)));
  const cutPort=/** @type {import('node:net').AddressInfo} */ (cutServer.address()).port;
  const page=await memberContext.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error.message).slice(0,160)));
  /** @type {{request:string,body:string,cut:boolean,status:number|null}[]} */ const attempts=[];
  let cuts=0;
  await page.route('**/plan/addon/api/cards/*/comments',async route=>{
   if(route.request().method()!=='POST') return route.continue();
   const sent=/** @type {{request:string,body:string}} */ (route.request().postDataJSON());
   if(cuts>0) { cuts--; const answer=await route.fetch(); handed.push({status:answer.status(),json:await answer.text()}); attempts.push({...sent,cut:true,status:answer.status()}); return route.continue({url:`http://127.0.0.1:${cutPort}/cut`}); }
   attempts.push({...sent,cut:false,status:null});
   return route.continue();
  });
  const words=token('composer'), after=token('composer');
  /** @type {any[]} */ const composed=[];
  const result={drawnBy:null,attempts,errors,first:{words,cleared:null,drawn:null,drawnId:null,persisted:null,saveFailed:null},second:{words:after,cleared:null,drawn:null,drawnId:null,persisted:null},error:null};
  try {
   await page.goto(`/c/${slug}/plan/c/${card}`,{waitUntil:'networkidle'});
   result.drawnBy=generationOf(await page.content());
   const frame=page.frameLocator('iframe');
   const open=frame.getByRole('dialog',{name:'Handoff card'});
   const box=open.getByRole('textbox',{name:'Write a comment…'});
   const comments=open.locator('.history-item.comment');
   // Each comment is timed from the key press that sends it (#3652); its attempts' answers are the ones the page was handed.
   const write=async(/** @type {string} */ text)=>{ if(!await box.isVisible().catch(()=>false)) await open.getByRole('button',{name:'Write a comment…'}).click({timeout:15000}); await box.fill(text,{timeout:15000}); composed.push(timed('a comment from the Plan board composer',{comment:text}).write); await box.press('Control+Enter'); };
   const settle=async(/** @type {any} */ into,/** @type {string} */ text)=>{
    for(const end=now()+15000;now()<end&&(await box.inputValue().catch(()=>null))!=='';) await sleep(200);
    into.cleared=(await box.inputValue().catch(()=>null))==='';
    for(const end=now()+10000;now()<end&&await comments.filter({hasText:text}).count()!==1;) await sleep(200);
    into.drawn=await comments.filter({hasText:text}).count();
    into.drawnId=await comments.filter({hasText:text}).first().getAttribute('data-comment',{timeout:2000}).catch(()=>null);
    into.persisted=await commentRows(text);
   };
   cuts=1;
   await write(words);
   await settle(result.first,words);
   result.first.saveFailed=await frame.getByText('Couldn’t save that change').count().catch(()=>null);
   await write(after);
   await settle(result.second,after);
  } catch(error) { result.error=String(/** @type {Error} */ (error)?.message).slice(0,160); }
  await page.close().catch(()=>null);
  cutServer.close();
  // What each composed comment was answered: a cut answer's status as the Add-on gave it, a whole one's as the page saw it.
  for(const write of composed) write.statuses.push(...attempts.filter(found=>found.body===write.row.comment).map(found=>found.cut?`cut ${found.status}`:'whole'));
  return result;
 })();
 note(`composer at the ingress, its first 201 cut: ${composer.attempts.length} attempts (${composer.attempts.map(found=>found.cut?`cut ${found.status}`:'whole').join(', ')}), drawn ${composer.first.drawn}, box ${composer.first.cleared?'let go':'held'}, ${composer.errors.length} page errors; then a whole one drawn ${composer.second.drawn}${composer.error?`; stopped: ${composer.error}`:''}`);
 // The old home tab, drawn by A before the switch, moves inside the app (a link, not a reload): its RSC read names A,
 // and the gateway keeps it on A.
 const softIdentity=generationOf(await homeTab.content());
 const softMove=await moveInside(homeTab,homeSeen,homeMarker);
 note(`a tab of A (${softIdentity}) moving inside the app to ${softMove.to} after the switch: ${softMove.reads.length} RSC reads naming ${[...new Set(softMove.reads.map(read=>read.identity===builds.A?'A':read.identity===builds.B?'B':'none'))].join(',')}, marker ${softMove.kept===homeMarker?'kept':'lost (the page was reloaded)'}`);
 // A voluntary refresh: the person reloads that tab during the overlap, and gets B's coherent pair. The status comes
 // from the document's own response; `load` ends the reload, and `visitOf` waits for its files as everywhere else.
 const refreshFrom=homeSeen.length;
 const refreshResponse=homeTab.waitForResponse(answer=>answer.request().isNavigationRequest()&&answer.frame()===homeTab.mainFrame(),{timeout:30000}).catch(()=>null);
 await homeTab.reload({waitUntil:'load'}).catch(error=>{ note(`the refresh did not finish: ${String(error.message).slice(0,80)}`); return null; });
 const document=await refreshResponse;
 const refreshVisit=await visitOf(homeTab,homeSeen,refreshFrom,{route:new URL(homeTab.url()).pathname.replace(slug,'<slug>'),status:document?.status()??null});
 note(`voluntary refresh during the overlap: generation ${refreshVisit.identity}, ${refreshVisit.assets.length} files, document ${refreshVisit.status??'unread'}`);

 // ---- The owners, across the overlap (#3523): every stateful piece reaches A, the worker or the Add-on, once ----
 phase('owners: the Screen, a queued job, a due timer, a callback, mail and the Conversation stream, during the overlap');
 // The Conversation's live read of the held Turn, through the gateway, opened first and read for six seconds: each
 // JSON line's kind is kept (a beat is not the Turn's), and whether the Turn's own word is in it.
 const streamPair=token('pair-conversation-live');
 const streamReading=fetch(`${origin}/api/conversation-live?company=${company}&conversation=${heldTurn.conversation}&pair=${streamPair}`,{headers:{cookie:admin.cookie,origin},signal:AbortSignal.timeout(6000)}).then(async answer=>{
  let text=''; try { for await (const chunk of answer.body) text+=Buffer.from(chunk).toString('utf8'); } catch { /* the read ends at its time */ }
  // Each line keeps its kind and the send key it names (#2755): only a line naming the held Turn's own key is that Turn
  // (#3532); a shelf, a beat or another Turn's line is not.
  const lines=text.split('\n').filter(Boolean).map(line=>{ try { const said=JSON.parse(line); return {kind:'beat' in said?'beat':'shelf' in said?'shelf':'end' in said?`end:${said.end}`:Object.keys(said)[0]??'empty',key:typeof said.key==='string'?said.key:null}; } catch { return {kind:'unreadable',key:null}; } });
  return {status:answer.status,bytes:Buffer.byteLength(text),lines,word:text.includes(heldWord)};
 },()=>({status:'failed',bytes:0,lines:[],word:false}));
 const { default: WebSocketClient }=await import('ws');
 const candidateIp=(await ipsOf(candidate))[0];
 /** A Screen socket (ADR 0060) opened as a person, through the gateway or straight to one process; it answers the
  * RFB handshake with no password when asked, and records every control message it hears. */
 const screenAt=(base,cookie,pair)=>new Promise(resolve=>{
  const seen={status:null,said:[],control:null,refused:null,refusedBy:null,closed:null,closedAt:null,socket:null,bytes:Buffer.alloc(0)};
  const socket=new WebSocketClient(`${base}/api/display/ws?company=${company}&agent=${profile.id}&pair=${pair}`,{headers:{cookie,origin,host:new URL(origin).host}});
  seen.socket=socket;
  socket.on('unexpected-response',(_request,answer)=>{ seen.status=answer.statusCode; answer.resume(); resolve(seen); });
  socket.on('open',()=>{ seen.status=101; resolve(seen); });
  socket.on('message',(data,binary)=>{ if(binary) { seen.bytes=Buffer.concat([seen.bytes,data]); return; } try { const said=JSON.parse(String(data)); seen.said.push(said); if(said.control) seen.control=said.control; if(said.refused) { seen.refused=said.refused; seen.refusedBy=said.by??null; } } catch { /* not ours */ } });
  socket.on('close',code=>{ seen.closed=code; seen.closedAt=now(); });
  socket.on('error',error=>{ seen.error=String(error.message).slice(0,120); resolve(seen); });
 });
 const until=async(/** @type {()=>unknown} */ ready,ms=20000)=>{ for(const end=now()+ms;now()<end;) { const found=ready(); if(found) return found; await sleep(200); } return null; };
 /** The RFB handshake a viewer makes before its stream is drawn: the version, no password, a shared session. */
 const handshake=async(screen)=>{
  const take=async(count)=>{ if(!await until(()=>screen.bytes.length>=count,15000)) return null; const out=screen.bytes.subarray(0,count); screen.bytes=screen.bytes.subarray(count); return out; };
  if(!await take(12)) return false;
  screen.socket.send(Buffer.from('RFB 003.008\n'));
  const count=await take(1); if(!count) return false;
  const types=await take(count[0]); if(!types||!types.includes(1)) return false;
  screen.socket.send(Buffer.from([1]));
  if(!await take(4)) return false;
  screen.socket.send(Buffer.from([1]));
  const init=await take(24); if(!init) return false;
  await take(init.readUInt32BE(20));
  return true;
 };
 const woken=await engineCall('display.start');
 note(`the Company's Screen woken in its sandbox (display.start): ${woken.error?`refused: ${woken.error}`:`running ${woken.result?.running}`}`);
 const screenPairs={owner:token('pair-screen-owner'),second:token('pair-screen-second'),page:token('pair-screen-page')};
 const ownerScreen=await screenAt(origin.replace(/^http/,'ws'),admin.cookie,screenPairs.owner);
 await until(()=>ownerScreen.said.some(said=>said.stream==='open'),20000);
 const shaken=await handshake(ownerScreen);
 ownerScreen.socket.send(JSON.stringify({take:true}));
 const ownerHeld=Boolean(await until(()=>ownerScreen.control==='mine',20000));
 const secondScreen=await screenAt(origin.replace(/^http/,'ws'),member.cookie,screenPairs.second);
 await until(()=>secondScreen.control,10000);
 secondScreen.socket.send(JSON.stringify({take:true}));
 await until(()=>secondScreen.refused||secondScreen.control==='mine',15000);
 const pageScreen=await screenAt(`ws://${candidateIp}:3000`,member.cookie,screenPairs.page);
 const leaseDuring=(await engineCall('display.status')).result?.lease?.holder??null;
 const screenDuring={ownerHeld,holders:[['the Owner',ownerScreen],['the second claim',secondScreen]].filter(([,screen])=>screen.control==='mine').map(([who])=>who),second:secondScreen.refused?'refused':secondScreen.control==='mine'?'granted':null,page:pageScreen.status,lease:leaseDuring,handshake:shaken};
 note(`Screen during the overlap: the Owner ${ownerScreen.control}, the second claim ${screenDuring.second} (${secondScreen.refused??'-'}), a claim sent to the page process answered ${pageScreen.status}, lease ${leaseDuring}`);

 // A queued job the worker takes: a Plan board file to write (lib/plan-board-files.mjs), written once to the install's
 // own storage. Its storage request names who took it.
 const jobFile=randomUUID();
 await asSuperuser(`insert into public.plan_board_file_writes(company_id,file,bytes,type) values ('${company}','${jobFile}',convert_to('pair job ${jobFile}','UTF8'),'text/plain')`);
 let jobDone=false;
 for(let tries=0;tries<80&&!jobDone;tries++) { jobDone=await sql(`select count(*) from public.plan_board_file_writes where file='${jobFile}'`)==='0'; if(!jobDone) await sleep(500); }
 const jobLines=(await gatewayLog(jobFile)).filter(line=>line.uri.includes(jobFile)&&line.method!=='GET');
 const jobStored=Number(await sql(`select count(*) from storage.objects where bucket_id='plan-board' and name='${company}/${jobFile}'`));
 note(`queued job: ${jobDone?'taken':'not taken within 40 s'}; ${jobLines.length} storage writes from ${[...new Set(jobLines.map(line=>line.from))].join(',')||'none'}; stored ${jobStored}`);
 // A due timer the worker keeps: a held Agent change 16 minutes old, which its "Held changes" pass logs once.
 const timerAt=await asSuperuser(`insert into public.held_agent_changes(company_id,agent_id,agent_name,actor_id,act,held_at) values ('${company}','${profile.id}','Pair timer','${admin.person}','memory_reset',date_trunc('milliseconds',now())-interval '16 minutes') returning to_char(held_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS')`).then(out=>out.split('\n')[0].trim());
 const timerFrom=wall();
 const timerLogged=async()=>Number(await sql(`select count(*) from public.company_log where company_id='${company}' and source='hermes_agent_audit' and agent_id='${profile.id}' and details->>'unconfirmed'='true' and created_at at time zone 'UTC'='${timerAt}'`));
 let timerCount=0;
 for(let tries=0;tries<150&&!(timerCount=await timerLogged());tries++) await sleep(1000);
 await sleep(2000); timerCount=await timerLogged();
 const timerLines=(await gatewayLog('|/rpc/finish_held_agent_changes|')).filter(line=>line.uri==='/rpc/finish_held_agent_changes'&&line.at>=timerFrom-120000);
 note(`due timer: logged ${timerCount} times; its pass called from ${[...new Set(timerLines.map(line=>line.from))].join(',')||'none'}`);
 // Mail to the local sink: the Add-on sends the Administrator their board's address (routes/email.mjs).
 const adminEmail='proxy-owner@example.com';
 const mailsBefore=(await mails())?.filter(mail=>mail.to.includes(adminEmail)).length??null;
 const mailPair=token('pair-mail');
 const mailAsked=await call('POST',`${addonPath}/api/boards/${board}/email/send?pair=${mailPair}`,admin.cookie,{});
 let mailsAfter=null;
 for(let tries=0;tries<30;tries++) { mailsAfter=(await mails())?.filter(mail=>mail.to.includes(adminEmail)).length??null; if(mailsAfter!==null&&mailsBefore!==null&&mailsAfter>mailsBefore) break; await sleep(500); }
 await sleep(3000); mailsAfter=(await mails())?.filter(mail=>mail.to.includes(adminEmail)).length??null;
 note(`mail: asked ${mailAsked.status}; the sink received ${mailsBefore===null||mailsAfter===null?'(unread)':mailsAfter-mailsBefore}`);
 // A callback into the install with no outside service: the install's mail service handing a message over
 // (app/api/plan-board-email, its secret the area set), which the Add-on writes as a card once (#1840).
 const boardAddress=(await call('GET',`${addonPath}/api/boards/${board}/email`,admin.cookie)).body?.address??null;
 const callbackId=token('pair-callback');
 const callbackMail=(address,id)=>[`From: Pair Owner <${adminEmail}>`,`To: ${address}`,`Subject: Pair callback ${id}`,`Message-ID: <${id}@pair.test>`,`Date: ${new Date().toUTCString()}`,'Content-Type: text/plain; charset=utf-8','',`A card by mail ${id}`,''].join('\r\n');
 const callback=async(base,id,address)=>{ const answer=await fetch(`${base}/api/plan-board-email?to=${encodeURIComponent(address)}&pair=${id}`,{method:'POST',headers:{authorization:`Bearer ${receivingSecret}`,'content-type':'message/rfc822'},body:callbackMail(address,id),signal:AbortSignal.timeout(20000)}).catch(()=>null); return answer?.status??'failed'; };
 const callbackStatus=boardAddress?await callback(origin,callbackId,boardAddress):'no address';
 await sleep(1500);
 // A count that could not be read is null, never a number (scripts/pair-handoff-verdict.mjs oneOwner).
 const cardsByMail=async(id)=>{ const read=await sql(`select count(*) from plan_board.cards where name like '%${id}%'`).catch(()=>null); return read!==null&&/^\d+$/.test(read)?Number(read):null; };
 const callbackCards=await cardsByMail(callbackId);
 note(`callback: ${callbackStatus}; cards written ${callbackCards}`);
 const streamRead=await streamReading;
 note(`the held Turn's live read: ${streamRead.status}, ${streamRead.bytes} bytes, ${streamRead.lines.length} lines (${[...new Set(streamRead.lines)].join(',')||'none'}), the held Turn's word ${streamRead.word?'seen':'not seen'}`);

 // The old tab's draft, still in its document while both generations serve.
 const oldDraftDuring=await draftOf(oldTab);
 // While both generations serve: what each process holds in memory, and the clients the gateway still keeps on A.
 const statsOf=async(container)=>{ const stats=await docker('GET',`/containers/${container}/stats?stream=false`).catch(()=>null); return {memoryBytes:stats?.memory_stats?.usage??null,limitBytes:stats?.memory_stats?.limit??null}; };
 evidence.capacity={A:await statsOf(webA),B:await statsOf(candidate),retainedOnA:(await connectionsOf(gateway).catch(()=>null))?.filter(found=>names.get(found.remote.ip)==='web').length??null};
 note(`overlap headroom: A ${evidence.capacity.A.memoryBytes} bytes, B ${evidence.capacity.B.memoryBytes} bytes of ${evidence.capacity.A.limitBytes}; ${evidence.capacity.retainedOnA} gateway connections still on A`);
 const memberSocketDuring={status:boardLive.status,closed:boardLive.closedAt};
 const deniedDuring=await deniedRead();
 // The Member's own open documents read the private board through the gateway (#3525: current permissions): the
 // candidate-era tab, drawn by B, during the overlap and again after the rollback.
 const deniedFromTab=()=>bTab.evaluate(async path=>(await fetch(path,{cache:'no-store'})).status,`${addonPath}/api/boards/${denied}`).catch(()=>'failed');
 const deniedTabDuring=await deniedFromTab();

 // ---- Open-tab, board and Agent continuity (#3505): refresh choice, worker, hashed files, two Members, a board Agent,
 // live broadcast to both tabs and revoked access, all during the overlap.
 phase('continuity: refresh choice, worker, hashed board files, two Members, a board Agent and revoked access');
 // The board tab's draft and marker are still there after the switch; the offer is hidden while its own Add-on answers
 // its hello. The canvas did not move as the offer is drawn, modal-free.
 const boardTabKept=async()=>({marker:(await markerOf(boardTab))===boardTabMarker,draft:(await boardTab.locator('.comment-input').inputValue({timeout:5000}).catch(()=>null))===boardTabDraft});
 const boardPhase=async(version,expectOffer)=>{
  boardSaid.version=version;
  const before=boardHellos;
  for(const drop of boardDrops.splice(0)) drop();
  await waitUntil(()=>boardHellos>before&&(expectOffer?boardOfferShown(boardTab):true));
  if(expectOffer) await waitUntil(()=>boardOfferShown(boardTab),5000);
  else await sleep(500);
  await sleep(300);
  const kept=await boardTabKept();
  return {offer:await boardOfferShown(boardTab),reloaded:boardLoads.count!==1,modal:(await visibleModals(boardTab))>boardModalsBefore,kept:kept.marker&&kept.draft,shift:rectShift(boardRectBefore,await canvasRect(boardTab))};
 };
 const refreshBefore=await boardPhase('',false);
 const refreshNewer=await boardPhase('0.17.0',true);
 const refreshRollback=await boardPhase('0.16.0',false);
 const refreshOlder=await boardPhase('0.15.0',false);
 const boardSaidBefore=boardHellos; boardSaid.version=''; for(const drop of boardDrops.splice(0)) drop(); await waitUntil(()=>boardHellos>boardSaidBefore);
 const boardRefreshObserved={before:refreshBefore,newer:refreshNewer,rollback:refreshRollback,older:refreshOlder};
 note(`board tab refresh choice: before ${refreshBefore.offer}, newer ${refreshNewer.offer}, rollback ${refreshRollback.offer}, older ${refreshOlder.offer}; reloads ${boardLoads.count-1}, work kept ${refreshNewer.kept&&refreshRollback.kept&&refreshOlder.kept}`);
 const boardAssetsDuring=await boardFilesOf(boardTab,token('pair-board-assets'));
 const swDuring=await workerOf(boardTab);
 const boardTabMarkerDuring=(await markerOf(boardTab))===boardTabMarker, boardTabDraftDuring=(await boardTab.locator('.comment-input').inputValue({timeout:5000}).catch(()=>null))===boardTabDraft;
 note(`board tab during overlap: marker ${boardTabMarkerDuring?'kept':'lost'}, draft ${boardTabDraftDuring?'kept':'lost'}, service worker ${swDuring.registered?'registered':'lost'}`);
 // Two Members and the board Agent write during the overlap; two fresh board streams carry every activity once, in order.
 const continuityPairOne=token('pair-board-first'), continuityPairTwo=token('pair-board-second');
 const continuityLiveOne=await liveOf(`${addonPath}/live?board=${board}&pair=${continuityPairOne}`,member.cookie);
 const continuityLiveTwo=await liveOf(`${addonPath}/live?board=${board}&pair=${continuityPairTwo}`,member2.cookie);
 assert.equal(continuityLiveOne.status,101,`the first Member's live stream opens for continuity: ${continuityLiveOne.status}`);
 assert.equal(continuityLiveTwo.status,101,`the second Member's live stream opens for continuity: ${continuityLiveTwo.status}`);
 const streamStart=Number(await sql(`select coalesce(max(id),0) from plan_board.activity where board_id='${board}'`));
 const member2Comment=token('comment'), member2ListName=token('list'), agentComment=token('comment');
 const member2Commented=await call('POST',`${addonPath}/api/cards/${card}/comments`,member2.cookie,{body:member2Comment});
 assert.equal(member2Commented.status,201,`the second Member comments: HTTP ${member2Commented.status}`);
 const member2List=await call('POST',`${addonPath}/api/boards/${board}/lists`,member2.cookie,{name:member2ListName});
 assert.equal(member2List.status,201,`the second Member makes a list: HTTP ${member2List.status} ${member2List.text.slice(0,160)}`);
 const newListId=member2List.body?.id;
 assert.ok(newListId,'the second Member\'s list has an id');
 const agentCommented=await agentCall('POST',`cards/${card}/comments`,{body:agentComment});
 assert.equal(agentCommented.status,201,`the board Agent comments: HTTP ${agentCommented.status} ${agentCommented.text.slice(0,160)}`);
 const agentMoveBefore=await movesRead();
 const agentMoved=await agentCall('POST',`cards/${card}/move`,{list:newListId,at:'end'});
 assert.equal(agentMoved.status,200,`the board Agent moves the card: HTTP ${agentMoved.status} ${agentMoved.text.slice(0,160)}`);
 const agentMoveAfter=await movesRead();
 const agentMoveRows=agentMoveBefore&&agentMoveAfter?agentMoveAfter.filter(row=>!agentMoveBefore.some(old=>old.id===row.id)):null;
 // The board stream carries this move too; keep it among the moves the run meant so the live-event check expects it.
 intendedMoves.push({label:'the board Agent move during the overlap',actor:profile.id,card,list:newListId,position:agentMoveRows?.[0]?.position??null,status:agentMoved.status,recorded:agentMoveRows});
 const continuityRows=(await sql(`select id||'|'||kind||'|'||coalesce(person_id::text,'')||'|'||coalesce(agent_id::text,'') from plan_board.activity where board_id='${board}' and id>${streamStart} order by id`)).split('\n').filter(Boolean).map(line=>{ const [id,kind,person,agent]=line.split('|'); return {id,kind,person:person||null,agent:agent||null}; });
 const continuityExpected=continuityRows.map(row=>row.id);
 await waitUntil(()=>{ const one=changeFrames(continuityLiveOne.text??''), two=changeFrames(continuityLiveTwo.text??''); return one.length>=continuityExpected.length&&two.length>=continuityExpected.length; },10000);
 await sleep(800);
 const framesOne=changeFrames(continuityLiveOne.text??''), framesTwo=changeFrames(continuityLiveTwo.text??'');
 const continuityReceivedOne=framesOne.map(frame=>frame.id??'unreadable'), continuityReceivedTwo=framesTwo.map(frame=>frame.id??'unreadable');
 continuityLiveOne.socket?.destroy(); continuityLiveTwo.socket?.destroy(); await sleep(300);
 const cardHistory=await call('GET',`${addonPath}/api/cards/${card}/history`,member.cookie);
 const historyComments=Array.isArray(cardHistory.body?.comments)?cardHistory.body.comments:[];
 const member2History=historyComments.find(comment=>comment.body===member2Comment), agentHistory=historyComments.find(comment=>comment.body===agentComment);
 const agentMoveEntry=Array.isArray(cardHistory.body?.activity)?cardHistory.body.activity.find(entry=>entry.kind==='card.moved'&&entry.agent?.id===profile.id&&String(entry.after?.list??'').toLowerCase()===String(newListId).toLowerCase()):null;
 const boardActivity=await call('GET',`${addonPath}/api/boards/${board}/activity?limit=200`,member.cookie);
 const listActivity=Array.isArray(boardActivity.body)?boardActivity.body.find(entry=>entry.kind==='list.created'&&entry.after?.name===member2ListName):null;
 // The list, both comments and the Agent's move read back once from the Add-on's own tables and API.
 const member2CommentRows=await commentRows(member2Comment), agentCommentRows=await commentRows(agentComment);
 const member2ListCount=Number(await sql(`select count(*) from plan_board.lists where board_id='${board}' and name='${member2ListName}'`));
 const agentMoveCount=Number(await sql(`select count(*) from plan_board.activity where card_id='${card}' and kind='card.moved' and agent_id='${profile.id}' and after->>'list'='${newListId}'`));
 const actorsObserved=[
  {what:'the second Member\'s comment, in history',actual:String(member2History?.person?.id??''),expected:member2.person},
  {what:'the second Member\'s comment, as a person\'s not an Agent\'s',actual:member2History?.agent?.id??'none',expected:'none'},
  {what:'the board Agent\'s comment, its author and Agent',actual:`${agentHistory?.person?.id??''}|${agentHistory?.agent?.id??''}`,expected:`${profile.id}|${profile.id}`},
  {what:'the board Agent\'s move, in card history',actual:`${agentMoveEntry?.person?.id??''}|${agentMoveEntry?.agent?.id??''}`,expected:`${profile.id}|${profile.id}`},
  {what:'the second Member\'s list, in board activity',actual:String(listActivity?.person?.id??''),expected:member2.person}];
 note(`two Members and a board Agent: comments ${member2Commented.status}/${agentCommented.status}, list ${member2List.status}, Agent move ${agentMoved.status}; activity rows ${continuityRows.map(row=>row.kind).join(', ')}; frames on both streams ${continuityReceivedOne.length}/${continuityReceivedTwo.length}`);
 // Revoked access on the private board: the second Member is added, reads and opens a socket; removed, both are refused
 // and the socket is closed. A spoofed gate header from the first Member changes nothing.
 const member2OnDenied=await call('POST',`${addonPath}/api/boards/${denied}/members`,admin.cookie,{person:member2.person,role:'member'});
 const deniedBeforeRevoke=await call('GET',`${addonPath}/api/boards/${denied}`,member2.cookie);
 const revokedPair=token('pair-revoked'), revokedSocket=await liveOf(`${addonPath}/live?board=${denied}&pair=${revokedPair}`,member2.cookie);
 const revokedRemoved=await call('DELETE',`${addonPath}/api/boards/${denied}/members/${member2.person}`,admin.cookie);
 await waitUntil(()=>revokedSocket.closedAt!==null,8000);
 const deniedAfterRevoke=await call('GET',`${addonPath}/api/boards/${denied}`,member2.cookie);
 const spoofedRead=await call('GET',`${addonPath}/api/boards/${denied}`,member.cookie,undefined,{headers:{'x-gtmworks-person':member2.person,'x-gtmworks-role':'owner','x-gtmworks-company':company,'x-gtmworks-agent':member2.person}});
 const revokedObserved=[{what:'private board, the added second Member reads it',before:200,after:deniedAfterRevoke.status,socketClosed:revokedSocket.closedAt!==null}];
 const spoofedObserved={before:deniedBefore,after:spoofedRead.status};
 note(`revoked access: added ${member2OnDenied.status}, read ${deniedBeforeRevoke.status}, removed ${revokedRemoved.status}, read ${deniedAfterRevoke.status}, socket ${revokedSocket.closedAt!==null?'closed':'open'}; spoofed header read ${spoofedRead.status}`);
 const member2Name=await sql(`select coalesce(name,'') from public.people where id='${member2.person}'`).catch(()=>null);

 // ---- Recovery: back to A by routing, B kept for the documents it drew, then retired ----
 phase('recovery: routed back to verified A; B kept for the candidate-era tab, then retired');
 await route(back(),'all new visits to A (rollback by routing), B kept for its own documents',['A']);
 // The card's moves and the competing description as they are right after the rollback, before anything else moves it.
 const movesAfterRollback=await movesRead();
 const overlapDescribed=await describedAs(draft), overlapComments=await commentCount(overlapComment);
 const deniedTabAfter=await deniedFromTab();
 const backVisit={at:now(),identity:generationOf((await call('GET',`/c/${slug}/home`,member.cookie)).text)};
 const descriptionAfterRollback=await descriptionNow();
 note(`after rollback: the competing writes' result ${descriptionAfterRollback===competedTo?'kept':'not kept'}`);
 // The old tab, still A's document, after rollback: its Server Action once more, its draft and its marker.
 const rolledChoice=await pressChoice(oldTab,firstChoice,admin.person);
 const oldDraftAfterRollback=await draftOf(oldTab);
 note(`old tab after rollback: Server Action ${JSON.stringify(rolledChoice.actions)}, choice read back ${rolledChoice.saved}; draft ${oldDraftAfterRollback===oldDraft?'kept':'lost'}`);
 // The candidate-era tab after rollback: its own files (`?dpl=<B>`), its Server Action and an in-app move, all on B.
 const bLazy=await lazyFiles(bTab,b.statics.filter(file=>!statics.A.has(file)),builds.B,token('pair-lazy-b'));
 const bModule=await runDeferred(bTab,b.statics,builds.B);
 const memberChoice=await choiceOf(member.person);
 const bChoiceTo=choices.find(choice=>choice!==memberChoice);
 const bChoice=await pressChoice(bTab,bChoiceTo,member.person);
 const bDraftKept=await draftOf(bTab);
 const bMove=await moveInside(bTab,bSeen,bMarker);
 note(`candidate-era tab after rollback: ${bLazy.filter(found=>found.status===200).length} of ${bLazy.length} of its own files, Server Action ${JSON.stringify(bChoice.actions)} choice ${bChoice.saved}, draft ${bDraftKept===bDraft?'kept':'lost'}, in-app move ${bMove.reads.length} RSC reads, marker ${bMove.kept===bMarker?'kept':'lost'}`);
 // The board tab after rollback: its hashed files and service worker are kept, its unsaved draft and marker stay, and the
 // refresh choice stays withdrawn (the Add-on is its own again). B still serves its open candidate-era tab; the time it
 // has been kept is recorded.
 const boardAssetsAfter=await boardFilesOf(boardTab,token('pair-board-assets'));
 const swAfter=await workerOf(boardTab);
 const boardTabKeptAfter=await boardTabKept();
 const boardOfferAfterRollback=await boardOfferShown(boardTab);
 const retainedObserved={elapsedMs:Math.round(now()-committed),served:bChoice.actions.some(action=>typeof action.status==='number'&&action.status<400)&&bMove.kept===bMarker,retired:bMove.kept!==bMarker||bChoice.actions.some(action=>action.status===421)};
 note(`board tab after rollback: marker ${boardTabKeptAfter.marker?'kept':'lost'}, draft ${boardTabKeptAfter.draft?'kept':'lost'}, files ${boardAssetsAfter.filter(found=>found.status===200).length}/${boardAssetsAfter.length}, service worker ${swAfter.registered?'registered':'lost'}, refresh choice ${boardOfferAfterRollback?'shown':'withdrawn'}; B served its open tab for ${retainedObserved.elapsedMs} ms`);
 await boardTab.close().catch(()=>null); await boardContext.close().catch(()=>null);
 // The Screen after rollback: the same Owner holds, and a second claim is refused again.
 const secondAgain=await screenAt(origin.replace(/^http/,'ws'),member.cookie,token('pair-screen-second'));
 await until(()=>secondAgain.control,10000);
 secondAgain.socket.send(JSON.stringify({take:true}));
 await until(()=>secondAgain.refused||secondAgain.control==='mine',15000);
 const leaseAfter=(await engineCall('display.status')).result?.lease?.holder??null;
 const screenAfter={holders:[['the Owner',ownerScreen],['the second claim',secondAgain]].filter(([,screen])=>screen.control==='mine').map(([who])=>who),second:secondAgain.refused?'refused':secondAgain.control==='mine'?'granted':null,lease:leaseAfter};
 // Whether the Owner's own socket stayed open from its take to here, before it gives control back (#3527).
 const ownerClosedThrough=ownerScreen.closed;
 const ownerName=await sql(`select coalesce(name,'') from public.people where id='${admin.person}'`).catch(()=>null);
 note(`Screen after rollback: the Owner ${ownerScreen.control}${ownerClosedThrough===null?' (its socket open)':` (its socket closed ${ownerClosedThrough})`}, a second claim ${screenAfter.second} (${secondAgain.refused??'-'} by ${secondAgain.refusedBy===ownerName?'the Owner':'another'}), lease ${leaseAfter}`);
 for(const screen of [secondScreen,secondAgain,pageScreen]) screen.socket?.terminate();
 ownerScreen.socket.send(JSON.stringify({giveBack:true}));
 await until(()=>ownerScreen.said.some(said=>said.given),10000);
 const ownerGaveBack=ownerScreen.said.some(said=>said.given);
 ownerScreen.socket.close();
 // A safe transfer after the give-back (#3505): the second Member takes control, the Engine lease names a person, and
 // the previous holder's claim is refused while the new holder has it.
 const transferScreen=await screenAt(origin.replace(/^http/,'ws'),member2.cookie,token('pair-screen-transfer'));
 await until(()=>transferScreen.control,10000);
 transferScreen.socket.send(JSON.stringify({take:true}));
 const transferTaken=Boolean(await until(()=>transferScreen.control==='mine',15000));
 const leaseTransfer=(await engineCall('display.status')).result?.lease?.holder??null;
 const previousClaim=await screenAt(origin.replace(/^http/,'ws'),admin.cookie,token('pair-screen-previous'));
 await until(()=>previousClaim.control,10000);
 previousClaim.socket.send(JSON.stringify({take:true}));
 await until(()=>previousClaim.refused||previousClaim.control==='mine',15000);
 const transferObserved={gaveBack:ownerGaveBack,taken:transferTaken,holder:leaseTransfer,secondRefused:previousClaim.refused==='held'&&previousClaim.refusedBy===member2Name};
 note(`Screen transfer after the give-back: taken ${transferTaken?'by the second Member':'not taken'}, lease ${leaseTransfer??'unread'}, the previous holder's claim ${previousClaim.refused?'refused by '+(previousClaim.refusedBy===member2Name?'the new holder':'another'):previousClaim.control==='mine'?'granted':'unread'}`);
 if(transferTaken) { transferScreen.socket.send(JSON.stringify({giveBack:true})); await until(()=>transferScreen.said.some(said=>said.given),10000); }
 transferScreen.socket.close(); previousClaim.socket.close();
 // B retired once the last document it drew is closed (never on a timer): a request naming it, or an identity no
 // build has, is refused, never answered by A.
 await bTab.close(); await newTab.close();
 // Any other tab whose document B drew (the home tab after its voluntary refresh) is closed too: B serves until the
 // last of them is gone.
 for(const tab of [...adminContext.pages(),...memberContext.pages()]) if(!tab.isClosed()&&generationOf(await tab.content().catch(()=>''))==='B') await tab.close();
 await route(alone(),'A alone, B retired after its last document closed',['A']);
 const unknownIdentity=`g${'0'.repeat(24)}`;
 const refusals=[];
 for(const [what,headers,path] of [['an RSC read naming the retired build B',{rsc:'1','x-deployment-id':builds.B},`/c/${slug}/home`],['a file naming the retired build B',{},`${b.statics.find(file=>!statics.A.has(file))??b.statics[0]}?dpl=${builds.B}`],['a page naming an unknown build',{'x-deployment-id':unknownIdentity},'/sign-in'],['a file naming an unknown build',{},`${a.statics[0]}?dpl=${unknownIdentity}`]]) {
  const answer=await fetch(`${origin}${path}`,{headers:{cookie:member.cookie,...headers},redirect:'manual'}).catch(()=>null);
  refusals.push({what,status:answer?.status??'failed'});
 }
 note(`fail closed: ${JSON.stringify(refusals)}`);
 // Wait for the held Turn's answer (holdSeconds after it started), then count every Agent event once.
 await sleep(Math.max(0,holdSeconds*1000+15000-(now()-warmStart)));
 const heldDelivered=await deliveredCount(heldTurn.conversation,heldWord);
 const baselineDelivered=await deliveredCount(baselineTurn.conversation,baselineWord);
 note(`Agent events in the Engine's sessions: baseline ${baselineDelivered}, held across the switch ${heldDelivered}`);
 await startHealthy(candidate);

 // ---- Adverse cases ----
 phase('adverse: candidate never ready, or the pin broken, before any traffic');
 const unreadyFrom=now();
 // A candidate whose server never starts: its health check stays starting (readiness delayed), then fails.
 const unready=(await docker('POST',`/containers/create?name=${candidateName}-unready`,{Image:candidateImage,Env:roleEnv('page'),Cmd:['sh','-c','sleep 600'],Healthcheck:aInspect.Config.Healthcheck,Labels:{'gtmworks.pair-proof':'unready candidate'},HostConfig:{NetworkMode:webNetworks[0]}})).Id;
 await docker('POST',`/containers/${unready}/start`);
 await sleep(10000);
 await attemptSwitch('an unready candidate','refused',unready,pairB,routedConf({page:`${candidateName}-unready`,builds:{[builds.A]:'web',[builds.B]:`${candidateName}-unready`}}));
 await docker('DELETE',`/containers/${unready}?force=true`);
 await attemptSwitch('a ready candidate whose pair breaks the pin','refused',candidate,{...pairB,addon:`sha256:${'0'.repeat(64)}`},switched());
 const unreadyTo=now();

 /** A write B itself acknowledges (#3523): a new Settings tab, drawn by B, saves the other choice by its Server Action,
  * answered by B (the gateway's log says who answered, judged at the end); read back after B is gone. `keep` leaves
  * the tab open, so it can press again once B has failed (#3526). */
 const ackOnB=async({keep=false}={})=>{
  const tab=await adminContext.newPage(); watch(tab,'tab drawn by B');
  await tab.goto(`/c/${slug}/settings?section=your-voice`,{waitUntil:'networkidle'});
  const drawnBy=generationOf(await tab.content());
  const current=await choiceOf(admin.person);
  const to=/** @type {string} */ (choices.find(choice=>choice!==current));
  const pressed=await pressChoice(tab,to,admin.person);
  if(!keep) await tab.close();
  return {drawnBy,to,before:current,pressed,status:pressed.actions.map(action=>action.status).join(',')||'none',tab};
 };
 // ---- A candidate that fails at each boundary of a switch (#3526) ----
 // Each of the four failures (scripts/pair-handoff-verdict.mjs failureKinds) at each of the five boundaries, with the
 // probes, a held Turn, its Conversation's live read and the board stream in flight. Each case starts from A alone and
 // a healthy B, and passes the same steps a switch passes: the gate validates the candidate the install names, a second
 // look just before the commit checks it is still that container at that address serving that build with the pinned
 // Add-on, the commit routes page parts to the validated address with A as the backup of every request, a watcher
 // checks the candidate every 100 ms, and on its first failure the install is routed back to A, confirmed by fresh
 // visits, the Plan board gate and the denied board, and the failed candidate retired. Every time is recorded on the
 // run's monotonic clock, so where each fault fell against the commit is read from them, never assumed.
 phase('failures: slow, unready, mismatched and dead candidates at each boundary of a switch, with work in flight');
 const failuresFrom=now();
 // A board stream of the failure matrix's own (#3652's follow-up): the run's stream is judged across its own window
 // (board stream on A), and its close there must not leave every case below without a stream in flight (run
 // 50488034424: it closed at 195 s, so none of the 20 cases could be judged). A case counts either stream open through it.
 const failureBoard=await liveOf(`${addonPath}/live?board=${board}&pair=${token('pair-board-stream')}`,member.cookie);
 // The mismatched candidate: a second build of A's own source (its identity is its own, neither A's nor B's), started
 // once as a page process and kept aside, which takes the candidate's name when that fault is made.
 const mismatchName=`${candidateName}-mismatch`, displacedName=`${candidateName}-displaced`;
 made.add(mismatchName); made.add(displacedName);
 const mismatch=await startCandidate(mismatchName,repeatImage,'page');
 assert.ok(await startHealthy(mismatch),'the mismatched candidate becomes healthy');
 await remember(mismatch,'mismatched candidate');
 // The gateway's own networks: a candidate is routed at its address on one of them, the one the gateway reaches it by.
 // Its address on another network (the Engine's, which the gateway is not on) is no way in from the gateway.
 const gatewayNetworks=Object.keys((await inspect(gateway))?.NetworkSettings?.Networks??{});
 /** The gateway's own addresses, from one of which a held write's connection to the candidate comes (#3527). */
 const gatewayAddress=await ipsOf(gateway);
 const addressOf=(/** @type {any} */ found)=>Object.entries(found?.NetworkSettings?.Networks??{}).filter(([network])=>gatewayNetworks.includes(network)).map(([,network])=>/** @type {any} */ (network).IPAddress).find(Boolean)??null;
 let mismatchWarmed=false;
 /** The candidate back as each case starts: its own name, unpaused, running and healthy, warmed, its address named. */
 const restore=async()=>{
  const named=await inspect(candidateName);
  if(named&&named.Id!==candidate) await docker('POST',`/containers/${named.Id}/rename?name=${mismatchName}`);
  if((await inspect(candidate))?.Name?.slice(1)!==candidateName) await docker('POST',`/containers/${candidate}/rename?name=${candidateName}`);
  if((await inspect(candidate))?.State?.Paused) await docker('POST',`/containers/${candidate}/unpause`);
  assert.ok(await startHealthy(candidate),'the candidate is healthy again before the next case');
  await warmPrivately(candidate);
  // The mismatched candidate takes the name in its cases, so Members reach it too: warmed once, before the first.
  if(!mismatchWarmed) { await warmPrivately(mismatch); mismatchWarmed=true; }
  await remember(candidate,'candidate');
  // Its start's load settles before the case begins, so the probes' cadence measures the case, not the start.
  await sleep(3000);
 };
 /** The gate (#3526), by the name the install gives the candidate: running and healthy, its own page served at its
  * address on the gateway's network, asked from inside the gateway as a routed request reaches it, naming B's build and
  * no other, and the running Add-on the pinned one. `expect`, the first validation's
  * container and address, makes it the second look just before the commit: the name must still name that container,
  * at that address. Its time is when it decided. */
 const validate=async(/** @type {{id:string|null,address:string|null}|null} */ expect=null)=>{
  const found=await inspect(candidateName);
  const address=addressOf(found);
  const refused=[];
  if(!found?.State?.Running) refused.push('not running');
  else if(found.State.Health?.Status!=='healthy') refused.push(`health ${found.State.Health?.Status??'none'}`);
  if(expect&&found?.Id!==expect.id) refused.push('the name names another container');
  if(expect&&address!==expect.address) refused.push('its address moved');
  if(!refused.length) {
   // BusyBox's wget in the gateway: the page's body on success, nothing on a refusal or after 2 s.
   const asked=address?await inside(gateway,['wget','-q','-T','2','-O','-',`http://${address}:3000/sign-in`],{timeout:10000}).catch(()=>null):null;
   if(!address) refused.push('no address on the gateway\'s network');
   else if(!asked||asked.code!==0) refused.push('no answer from the gateway within 2 s');
   else if(generationOf(asked.out)!=='B') refused.push(`served ${generationOf(asked.out)??'another build'}`);
  }
  if(await imageOf(addon)!==runningAddon) refused.push('the pair breaks the Add-on pin');
  return {at:now(),passed:!refused.length,refused,id:found?.Id??null,address};
 };
 /** One failure made, and the time it was in effect. */
 const inject=async(/** @type {string} */ kind)=>{
  if(kind==='dead') await docker('POST',`/containers/${candidate}/kill`);
  if(kind==='unready') await docker('POST',`/containers/${candidate}/kill?signal=SIGTERM`);
  if(kind==='slow') await docker('POST',`/containers/${candidate}/pause`);
  if(kind==='mismatched') { await docker('POST',`/containers/${candidate}/rename?name=${displacedName}`); await docker('POST',`/containers/${mismatch}/rename?name=${candidateName}`); }
  return now();
 };
 /** The watcher after a commit: every 50 ms, the name still names the validated container, it runs, and its address
  * answers a page naming B within 300 ms (a signed-out page, which it answers in tens of ms), the look and the page
  * asked at once. The first failure and why, or null when none came within `ms`. */
 const watchCandidate=async(/** @type {{id:string|null,address:string|null}} */ expect,/** @type {number} */ ms)=>{
  for(const end=now()+ms;now()<end;) {
   const looked=inspect(candidateName).then(found=>found?.Id!==expect.id?'its name names another container':!found?.State?.Running?'stopped':null);
   // Its answer read whole within 300 ms: a refused connection, or headers whose body then stalls, is a failure seen.
   const asked=(async()=>{ try { const answer=await fetch(`http://${expect.address}:3000/sign-in`,{signal:AbortSignal.timeout(300)}); return answer.status!==200?`answered ${answer.status}`:generationOf(await answer.text())!=='B'?'served another build':null; } catch { return 'gave no answer within 300 ms'; } })();
   // Both at once, the first failure either sees taken as it comes (#3651): Docker's answer to an inspect takes hundreds
   // of ms on a loaded machine, and the candidate's own answer was asked only after it, so a frozen candidate was seen
   // that much later and the reads it held waited for it.
   const why=await new Promise(resolve=>{ let left=2; for(const seen of [looked,asked]) seen.then(found=>{ if(found) resolve(found); else if(--left===0) resolve(null); }); });
   if(why) return {at:now(),why};
   await sleep(50);
  }
  return null;
 };
 /** The route back (#3526): all to A, confirmed by three fresh visits A serves; the Plan board gate asked through the
  * owner and the denied board read again. The failed candidate is retired in the order scripts/pair-route-back.mjs
  * gives (#3651): a frozen one is killed first, since it finishes nothing, so what it holds fails at once and a read goes
  * on to A; one still answering (a mismatched one, only displaced by name; an unready one draining) is told to stop
  * first, so it takes nothing more (a write its own era's tab sends after the failure is refused) and finishes the pages
  * it began, its own build's, while the install is routed to A. Killing a candidate that still answered cut its pages
  * half-way, for A to render again from the start: over a second for the visitor. */
 const recover=async(/** @type {string} */ why)=>{
  // When the kill of a frozen candidate was answered (#3672): what it held fails then and a read goes on to A.
  let killed=/** @type {number|null} */ (null);
  // When the candidate was told to stop (drain) and when it had stopped (#3652): the later press's answer timing is
  // read beside these on the run's clock.
  let drainedAt=/** @type {number|null} */ (null), stoppedAt=/** @type {number|null} */ (null);
  const routing=await routeBack({
   state:async()=>(await inspect(candidate))?.State??null,
   route:()=>route(alone(),`back to verified A: the candidate ${why}`,['A']),
   kill:()=>docker('POST',`/containers/${candidate}/kill`).catch(async()=>{ await docker('POST',`/containers/${candidate}/unpause`).catch(()=>null); await docker('POST',`/containers/${candidate}/kill`).catch(()=>null); }).finally(()=>{ killed=now(); }),
   drain:()=>docker('POST',`/containers/${candidate}/kill?signal=SIGTERM`).catch(()=>null).finally(()=>{ drainedAt=now(); }),
   stop:()=>docker('POST',`/containers/${candidate}/stop?t=10`).catch(()=>null).finally(()=>{ stoppedAt=now(); }),
  });
  const gateNow=await call('GET',`${addonPath}/api/me`,member.cookie,undefined,{timeout:10000}).catch(()=>({status:'failed',body:null}));
  const deniedNow=await deniedRead().catch(()=>'failed');
  return {routed:{from:routing.from,to:routing.to},killed,drainedAt,stoppedAt,confirmed:routing.confirmed,addon:{status:gateNow.status,role:gateNow.body?.role??null},denied:deniedNow};
 };
 /** A page a Member asks with no build named, as a fresh visit, marked so the gateway's log names who answered it. */
 const pageAsked=()=>{ const pair=token('pair-flight'); return call('GET',`/c/${slug}/home?pair=${pair}`,member.cookie,undefined,{timeout:30000}).then(answer=>({pair,status:answer.status,identity:generationOf(answer.text??'')}),error=>({pair,status:'failed',identity:null,error:String(error?.cause?.code??error?.message).slice(0,80)})); };
 /** The failover's witnesses (#3619, #3652): signed-out pages asked with no build named, each marked (`<pair>-<n>`) so
  * the gateway's own line of it says where nginx tried it, one every 20 ms from the moment the fault is asked until
  * `stopAfter` ms after it took effect (at most 15 s). A read sent once the fault was answered came after the probes had
  * already marked a dead candidate down (#3527: five cases); one of these reaches the gateway inside the fault's first
  * hundred ms, before any request has marked it. A signed-out page is answered in tens of ms, so its line ends inside the
  * case. Each is sent on a connection of its own, closed after it (#3652): a kept-alive connection stays with one nginx
  * worker, whose own count of failures the probes may have spent first, so a fresh one is accepted by any worker as a new
  * visitor's is. `done` gives the marker, how many were sent and their answers. */
 const freshRead=(/** @type {string} */ path)=>freshPage(path).then(page=>page.status);
 const witnessBurst=()=>{
  const pair=token('pair-witness');
  /** @type {Promise<number|string>[]} */ const asked=[];
  let stopAt=Infinity;
  const done=(async()=>{
   for(const end=now()+15000;now()<Math.min(end,stopAt);) { asked.push(freshRead(`/sign-in?pair=${pair}-${asked.length}`)); await sleep(20); }
   return {pair,sent:asked.length,answers:await Promise.all(asked)};
  })();
  return {done,stopAfter:(/** @type {number} */ ms)=>{ stopAt=Math.min(stopAt,now()+ms); }};
 };
 /** A comment sent through the Plan board gate with its request key (#3522), marked for the gateway's log. */
 const commentThroughGate=()=>{ const text=token('comment'), pair=token('pair-flight'); return timed('a comment through the Plan board gate',{comment:text}).send(()=>call('POST',`${addonPath}/api/cards/${card}/comments?pair=${pair}`,member.cookie,{body:text,request:keyFrom(text)},{timeout:30000})).then(answer=>({text,pair,status:answer.status}),()=>({text,pair,status:'failed'})); };
 /** A write the candidate is sent and holds (a page posted to, no build named), marked for the gateway's log. */
 const heldWrite=()=>{ const pair=token('pair-flight'); return call('POST',`/sign-in?pair=${pair}`,'',{held:pair},{timeout:30000}).then(answer=>({pair,status:answer.status}),()=>({pair,status:'failed'})); };
 /** How many times something was stored, read from the Add-on's own tables: null when the read failed. */
 const counted=async(/** @type {string} */ query)=>{ const read=await sql(query).catch(()=>null); return read!==null&&/^\d+$/.test(read)?Number(read):null; };
 const commentsOf=(/** @type {string} */ text)=>counted(`select count(*) from plan_board.comments where card_id='${card}' and body='${text}'`);
 /** The writes across a failure (#3526), each first sent whole with its answer cut off before the failure (a lost
  * acknowledgement), then sent again after the route back as the page sends it, never blindly: a comment with its
  * request key, a description naming the text it opened, a move to one place, an Agent's Turn with its send key. Also a
  * comment sent twice at once under one key, and one whose answer comes at a few bytes a second through the failure. */
 const writesAcross=async(/** @type {number} */ index)=>{
  const comment=token('comment'), description=token('draft'), position=100000+index*1000+Math.floor(random()*900), list=['Ideas','Doing','Done'][index%3];
  const opened=(await call('GET',`${addonPath}/api/cards/${card}`,member.cookie)).body?.description??'';
  const movesBefore=await movesRead();
  const turn={word:token('pair-event'),conversation:randomUUID(),sendKey:randomUUID(),at:now()};
  const turnBody={company,conversation:turn.conversation,sendKey:turn.sendKey,message:`Hold this Turn and answer with ${turn.word}.`,agent:profile.id};
  // Each timed from its first sending (#3652); its retry after the route back is an attempt of the same write.
  const across={comment:timed('a comment through the Plan board gate',{comment}),description:timed('a card description',{described:description}),move:timed('a card move',{moved:{list:lists[list],position}})};
  const lost=await Promise.all([
   across.comment.send(()=>handWritten('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:comment,request:keyFrom(comment)},{dropAfter:1500,lose:true})),
   across.description.send(()=>handWritten('PATCH',`${addonPath}/api/cards/${card}`,member.cookie,{description,opened},{dropAfter:1500,lose:true})),
   across.move.send(()=>handWritten('PATCH',`${addonPath}/api/cards/${card}`,member.cookie,{list:lists[list],position},{dropAfter:1500,lose:true})),
   handWritten('POST',`/api/conversations?pair=${token('pair-turn')}`,admin.cookie,turnBody,{dropAfter:3000,lose:true})]).catch(error=>[String(error?.message).slice(0,80)]);
  // A first attempt counts as one whose answer was lost only when the client read none of it (`read` 0).
  const answerLost=(/** @type {number} */ index)=>Boolean(lost[index]&&typeof lost[index]==='object'&&lost[index].lost===true&&lost[index].read===0);
  // Each first attempt's own effect, read before the failure: a retry is credited as one after a lost answer only when
  // the first was seen stored (or its Turn seen open on the owner); otherwise it proves nothing of the kind.
  const descriptionsOf=()=>counted(`select count(*) from plan_board.activity where card_id='${card}' and kind='card.described' and after->>'description'='${description}'`);
  const movesOf=()=>counted(`select count(*) from plan_board.activity where card_id='${card}' and kind='card.moved' and after->>'list'='${lists[list]}' and (after->>'position')::numeric=${position}`);
  // Seen stored (or open) only for a first attempt whose answer the client never read; otherwise not observed (null).
  const landed={comment:answerLost(0)?await commentsOf(comment):null,description:answerLost(1)?await descriptionsOf():null,move:answerLost(2)?await movesOf():null,turn:answerLost(3)?(await openNow())?.has(turn.conversation)??null:null};
  const lateText=token('comment');
  const late=timed('a comment through the Plan board gate, answered at a few bytes a second',{comment:lateText}).send(()=>call('POST',`${addonPath}/api/cards/${card}/comments?pair=${token('slow-120')}`,member.cookie,{body:lateText,request:keyFrom(lateText)},{timeout:90000})).then(answer=>({status:answer.status,at:now()}),()=>({status:'failed',at:now()}));
  return {lost,landed,again:async()=>{
   const twice=token('comment');
   const answers={
    comment:(await across.comment.send(()=>call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:comment,request:keyFrom(comment)}))).status,
    twice:await (async()=>{ const both=timed('a comment sent twice at once under one key',{comment:twice}); return (await Promise.all([0,1].map(()=>both.send(()=>call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:twice,request:keyFrom(twice)}))))).map(answer=>answer.status); })(),
    description:await across.description.send(()=>call('PATCH',`${addonPath}/api/cards/${card}`,member.cookie,{description,opened})).then(answer=>`${answer.status}${answer.status===409?(answer.body?.description===description?' (already saved)':' (other text)'):''}`),
    move:(await across.move.send(()=>call('PATCH',`${addonPath}/api/cards/${card}`,member.cookie,{list:lists[list],position}))).status,
    turn:await call('POST',`/api/conversations?pair=${token('pair-turn')}`,admin.cookie,turnBody,{timeout:60000}).then(answer=>`${answer.status}${answer.body?.again?' again':''}`),
    late:await late};
   // The move whose answer was lost and which was sent again is one move: the rows that appeared from before its first
   // sending to after its second are its own (#3527).
   const movesAfter=await movesRead();
   intendedMoves.push({label:`a move whose answer was lost, sent again (case ${index})`,actor:member.person,card,list:lists[list],position,status:answers.move,recorded:movesBefore&&movesAfter?movesAfter.filter(row=>!movesBefore.some(old=>old.id===row.id)):null});
   const effects=[
    {key:'a comment whose answer was lost, sent again with its key',count:landed.comment===1?await commentsOf(comment):null},
    {key:'a comment sent twice at once under one key',count:await commentsOf(twice)},
    {key:'a comment answered late, through the failure',count:answers.late.status===201?await commentsOf(lateText):null},
    {key:'a description whose answer was lost, sent again naming the text it opened',count:landed.description===1?await descriptionsOf():null},
    {key:'a move whose answer was lost, sent again to the same place',count:landed.move===1?await movesOf():null}];
   return {answers,effects,turn};
  }};
 };
 /** The candidate's sockets watched from its own network namespace (#3527, `socketWatcher`), from before a commit to after
  * the case: its samples read from its log once the case is over, and the watcher removed. */
 const watcherName=`${candidateName}-sockets`; made.add(watcherName);
 const engineImage=(await inspect(engine))?.Config?.Image;
 const socketWatch=async()=>{
  await docker('DELETE',`/containers/${watcherName}?force=true`).catch(()=>null);
  const id=(await docker('POST',`/containers/create?name=${watcherName}`,{Image:engineImage,Tty:true,Entrypoint:['/opt/hermes/.venv/bin/python','-c',socketWatcher],Cmd:[],Labels:{'gtmworks.pair-proof':'socket watcher'},HostConfig:{NetworkMode:`container:${candidate}`}})).Id;
  await docker('POST',`/containers/${id}/start`);
  await sleep(500);
  // `since` (wall ms) reads only the samples from that second on, so a read during a case stays quick (#3694).
  return {read:async(/** @type {number|undefined} */ since)=>String(await docker('GET',`/containers/${id}/logs?stdout=true&stderr=true${since?`&since=${Math.floor(since/1000)}`:''}`,undefined,{raw:true}).catch(()=>'')).split(/\r?\n/).map(line=>{ try { return JSON.parse(line); } catch { return null; } }).filter(found=>found&&typeof found.at==='number'),
   remove:()=>docker('DELETE',`/containers/${id}?force=true`).catch(()=>null)};
 };
 const failureRecords=[];
 // The work in flight across the cases: a held Turn (and another halfway), its Conversation's live read, the board
 // stream (open since the baseline) and a queued job.
 // A Turn held every six cases, so each case has one working through it, each followed by its Conversation's live read.
 const failureTurns=[];
 const liveAbort=new AbortController();
 const holdTurn=async()=>{ const word=token('pair-event'), at=now(); const turn={...await conversationTurn(admin.cookie,word),word,at,livePair:token('pair-conversation-live')}; failureTurns.push({...turn,live:liveReadOf(turn)}); };
 const liveReadOf=(/** @type {{conversation:string,livePair:string}} */ turn)=>fetch(`${origin}/api/conversation-live?company=${company}&conversation=${turn.conversation}&pair=${turn.livePair}`,{headers:{cookie:admin.cookie,origin},signal:liveAbort.signal}).then(async answer=>{
  const openedAt=now();
  let text='', error=null; try { for await (const chunk of answer.body) text+=Buffer.from(chunk).toString('utf8'); } catch(caughtError) { error=liveAbort.signal.aborted?null:String(caughtError?.message).slice(0,80); }
  const lines=text.split('\n').filter(Boolean).map(line=>{ try { const said=JSON.parse(line); return {kind:'beat' in said?'beat':'shelf' in said?'shelf':'end' in said?`end:${said.end}`:Object.keys(said)[0]??'empty',key:typeof said.key==='string'?said.key:null}; } catch { return {kind:'unreadable',key:null}; } });
  return {status:answer.status,lines,error,openedAt,endedAt:now(),cutByRun:liveAbort.signal.aborted};
 },()=>({status:'failed',lines:[],error:'failed',openedAt:null,endedAt:now(),cutByRun:false}));
 await holdTurn();
 /** @type {{file:string,label:string}[]} */
 const jobFiles=[];
 for(const [index,label] of failureCases.entries()) {
  const [kind,boundary]=label.split(' candidate, ');
  if(index&&index%6===0) await holdTurn();
  await restore();
  const openAtStart=await openNow();
  const record={label,kind,boundary,from:now(),fault:null,validated:null,revalidated:null,commit:null,recovery:null,detected:null,flight:{},writes:null,ack:null,stray:null};
  const flight={};
  // The failure, with a page asked just before it; then the work asked just after it: a page, a comment through the
  // Plan board gate and, once the commit has started, a job queued for the worker. During the commit the work after
  // the failure is asked once the reload is done, so it meets the routing to the failed candidate.
  // Its wall time is taken as it lands (#3694): one worked out from the monotonic clock at the case's end drifted past a
  // held write's second half sent after it (run 50261487970), so the candidate's socket samples could not place it.
  // The failover's witnesses begin as the fault is asked (#3652), before it takes effect; `begun` is that moment.
  /** @type {ReturnType<typeof witnessBurst>|null} */ let witnesses=null;
  const fault=async()=>{
   flight.before=pageAsked();
   const begun=now(), begunWall=Date.now();
   if(witnessedCases.includes(label)&&!witnesses) { witnesses=witnessBurst(); flight.witness=witnesses.done; }
   const at=await inject(kind); record.fault={at,wall:Date.now(),begun,begunWall}; };
  // Once the routing to the candidate is in effect, a candidate that stops answering is witnessed failing over by the
  // marked reads sent from the fault on (#3619, #3652): one's own gateway line must try the candidate, then A. They go on
  // for 400 ms after the routing is in effect (during a commit, its reload's end), then stop.
  const afterFault=async()=>{
   witnesses?.stopAfter(400);
   flight.after=pageAsked(); flight.comment=commentThroughGate();
   if(['during commit','immediately after commit','after an acknowledged write'].includes(boundary)) { const file=randomUUID(); jobFiles.push({file,label}); await asSuperuser(`insert into public.plan_board_file_writes(company_id,file,bytes,type) values ('${company}','${file}',convert_to('pair job ${file}','UTF8'),'text/plain')`); }
  };
  // Whether a held write's first part reached the candidate (#3694): its own sockets, read for a second and a half. Each
  // read takes the watcher's last seconds only, and the last begins after the deadline, so a slow read never decides on
  // samples older than the write (run 50261487970 dropped a write the candidate had taken).
  const firstPartOnCandidate=async(/** @type {number} */ since,/** @type {number} */ firstPart)=>{
   if(!watching) return {reached:false,peer:null};
   for(const end=now()+1500;;) {
    await sleep(100);
    const last=now()>=end;
    const peer=reachedCandidate({samples:await watching.read(since-2000),gateway:gatewayAddress,since,firstPart});
    if(peer||last) return {reached:Boolean(peer),peer};
   }
  };
  // Against a slow candidate past the commit, the failure lands while a write is in flight on it: a page posted to with
  // no build named, through the normal page route, its body streamed to the candidate. Half of it is sent, then the
  // candidate is paused, then the rest; it must end where it was sent, never sent to A.
  const faultNow=async()=>{
   if(kind==='slow'&&['immediately after commit','after an acknowledged write'].includes(boundary)) {
    // Just after a commit's reload nginx's old workers may still take a new connection on the old routing (run 564d698:
    // the held write went to A), so the write is begun only once a fresh request is seen served by B (#3527), at most
    // two seconds; the fault still lands after the commit.
    for(const end=now()+2000;now()<end;) { if(generationOf((await call('GET',`/sign-in?pair=${token('pair-routed')}`,'',undefined,{timeout:1000}).catch(()=>({text:''}))).text??'')==='B') break; await sleep(20); }
    // That guard does not promise the write's own connection a new worker (run 6 of 73ce4fc, #3694): once its first part
    // is sent, the candidate's own sockets say whether it reached the candidate, and a write that did not is dropped
    // before its rest and sent again on a new connection, at most three times (scripts/pair-held-write.mjs). The last
    // is kept wherever it went, so the fault still lands, and the case is recorded not arranged. Its first part (6 kB)
    // is larger than any probe's request, so a probe's connection is never taken for it.
    // One injection, whichever path lands it first (#3710): a kept write's connection that closes while its own fault is
    // still pausing the candidate finds no fault recorded yet, and the fallback below would pause it a second time.
    const landFault=faultOnce(fault);
    /** @type {()=>void} */ let faulted=()=>{};
    const faultDone=new Promise(resolve=>{ faulted=()=>resolve(undefined); });
    const held=await arrangeHeld(async()=>{
     const pair=token('stream-held'), heldBody={held:pair,pad:'x'.repeat(12000)};
     const length=Buffer.byteLength(JSON.stringify(heldBody)), firstPart=Math.floor(length/2), since=Date.now();
     /** @type {(found:{reached:boolean,peer:string|null})=>void} */ let decided=()=>{};
     const decision=new Promise(resolve=>{ decided=resolve; });
     /** @type {(keep:boolean)=>void} */ let choose=()=>{};
     const choice=new Promise(resolve=>{ choose=resolve; });
     const answer=handWritten('POST',`/sign-in?pair=${pair}`,'',heldBody,{between:async()=>{
      decided(await firstPartOnCandidate(since,firstPart));
      if(!await choice) return false;
      await landFault(); faulted(); return true; }})
      .then(line=>({pair,status:Number(String(line).split(' ')[1])||String(line).slice(0,40)}),()=>({pair,status:'failed'}));
     // A connection that failed before its first part was sent reached nothing.
     answer.then(()=>decided({reached:false,peer:null}));
     const {reached,peer}=await decision;
     return {pair,reached,peer,length,firstPart,answer,go:()=>choose(true),drop:()=>choose(false)};
    });
    // What of its body is sent after the fault: the second half (handWritten), and the whole request it is part of.
    flight.heldBytes={total:held.length,after:held.length-held.firstPart};
    flight.held=held.answer.then(answered=>({...answered,arranged:held.arranged,tries:held.tries,abandoned:held.abandoned,peer:held.peer}));
    // The fault lands between the kept write's halves; a write whose connection failed first leaves it to land here.
    await Promise.race([faultDone,held.answer.then(async()=>{ if(!record.fault) { await landFault(); faulted(); } })]);
    // The delayed-until-after control (#3527): a write of the same kind first sent once the candidate is paused, whose
    // connection the watcher must see only after the fault.
    const controlPair=token('stream-control'), controlBody={held:controlPair,pad:'y'.repeat(9000)};
    flight.controlBytes=Buffer.byteLength(JSON.stringify(controlBody));
    flight.control=handWritten('POST',`/sign-in?pair=${controlPair}`,'',controlBody).then(line=>({pair:controlPair,status:Number(String(line).split(' ')[1])||String(line).slice(0,40)}),()=>({pair:controlPair,status:'failed'}));
    // And the same kind of write by the normal buffered route, its body read whole by the gateway first, sent once the
    // candidate is paused: the positive control of the live fixture that lets such a write go on to A.
    flight.buffered=heldWrite();
   } else await fault();
   await afterFault();
  };
  if(boundary==='before routing') await faultNow();
  record.validated=await validate();
  let ack=null, writes=null, watching=null;
  if(record.validated.passed) {
   if(boundary==='between validation and commit') await faultNow();
   const expect={id:record.validated.id,address:record.validated.address};
   record.revalidated=await validate(expect);
   if(record.revalidated.passed) {
    const conf=routedConf({page:/** @type {string} */ (expect.address),builds:{[builds.A]:'web',[builds.B]:/** @type {string} */ (expect.address)}});
    // The held write's case watches the candidate's sockets from before the commit (#3527).
    if(heldCases.includes(label)) watching=await socketWatch();
    record.commit=await route(conf,`page parts to the candidate at its validated address (${label})`,null,{settle:false,...boundary==='during commit'?{during:{serves:'B',run:fault},after:afterFault}:boundary==='immediately after commit'?{after:faultNow}:{}});
    if(boundary==='after an acknowledged write') {
     // Seen serving before anything is written through it, then a write it acknowledges, then the writes whose
     // answers are lost, then the failure; the candidate-era tab presses again just after it.
     record.early=await watchCandidate(expect,1000);
     ack=await ackOnB({keep:true});
     writes=await writesAcross(index);
     await faultNow();
     const strayTo=/** @type {string} */ (choices.find(choice=>choice!==ack.to&&choice!==ack.before));
     flight.stray=pressChoice(ack.tab,strayTo,admin.person,8000,0).then(async pressed=>({...pressed,aimed:strayTo,storedNow:await choiceOf(admin.person)}));
    }
    const failed=await watchCandidate(expect,15000);
    record.detected=failed;
    record.recovery={...await recover(failed?.why??'was never seen failing'),detected:failed?.at??null};
   }
  }
  record.flight=Object.fromEntries(await Promise.all(Object.entries(flight).map(async([what,pending])=>[what,await pending])));
  if(watching) {
   // Only the samples around the fault are kept: three seconds each side, on the wall clock the watcher writes.
   const faultWall=record.fault?record.fault.wall??Math.round(record.fault.at+Date.now()-now()):null;
   record.socketSamples=faultWall===null?null:(await watching.read()).filter(sample=>Math.abs(sample.at-faultWall)<=3000);
   record.faultWall=faultWall;
   await watching.remove();
  }
  if(ack) { record.ack={drawnBy:ack.drawnBy,before:ack.before,to:ack.to,pressed:ack.pressed,choiceAfter:await choiceOf(admin.person)}; await ack.tab.close().catch(()=>null); }
  if(writes) record.writes={lost:writes.lost,landed:writes.landed,...await writes.again()};
  record.denied=await deniedRead().catch(()=>'failed');
  record.addon={running:await imageOf(addon),pinned:runningAddon};
  // Two seconds more of probes after the route back or the refusal, inside the case's window.
  await sleep(2000);
  record.to=now();
  // The work held through the whole case: the Turns the owner says are open both as the case starts and as it ends (a
  // Turn only queued is not open), and the board stream, open since the baseline.
  const openAtEnd=await openNow();
  record.held={turns:openAtStart&&openAtEnd?failureTurns.filter(turn=>openAtStart.has(turn.conversation)&&openAtEnd.has(turn.conversation)).length:null,boardStream:[boardLive,failureBoard].some(live=>live.status===101&&(live.closedAt===null||live.closedAt>record.to))};
  failureRecords.push(record);
  note(`${label}: fault ${record.fault?`at ${Math.round(record.fault.at-record.from)} ms`:'not made'}; gate ${record.validated.passed?'passed':`refused (${record.validated.refused.join(', ')})`}${record.revalidated?`, look before the commit ${record.revalidated.passed?'passed':`refused (${record.revalidated.refused.join(', ')})`}`:''}; ${record.commit?`committed ${Math.round(record.commit.from-record.from)}–${Math.round(record.commit.reloaded-record.from)} ms, ${record.detected?`failure seen (${record.detected.why}) ${Math.round(record.detected.at-(record.fault?.at??0))} ms after the fault`:'no failure seen'}, routed back${record.recovery?.confirmed?' and confirmed':' (not confirmed)'}`:'nothing routed'}`);
 }
 await restore();
 const failuresTo=now();

 // ---- Broken fixtures of a failing candidate: no per-request failover, and a write sent to it sent again to A ----
 phase('broken fixtures: no per-request failover, and a write the candidate was sent resent to A');
 const noFailover=await validate();
 const noFailoverFrom=now();
 const noFailoverCommit=await route(routedConf({page:/** @type {string} */ (noFailover.address),builds:{[builds.A]:'web',[builds.B]:/** @type {string} */ (noFailover.address)},failover:false}),'broken: page parts to the candidate with no backup');
 await sleep(1000);
 // The failover's witnesses sent around the kill as in a case (#3652): with no backup, those tried on the dead candidate
 // are left unanswered, which the routing check must catch.
 const noFailoverWitnesses=witnessBurst();
 const noFailoverBegun=now(), noFailoverBegunWall=Date.now();
 await docker('POST',`/containers/${candidate}/kill`);
 const noFailoverKilled=now();
 noFailoverWitnesses.stopAfter(400);
 await sleep(3000);
 const noFailoverBack=await route(alone(),'all to A');
 const noFailoverTo=now();
 const noFailoverWitnessed=await noFailoverWitnesses.done;
 await restore();
 const resendTo=await validate();
 await route(routedConf({page:/** @type {string} */ (resendTo.address),builds:{[builds.A]:'web',[builds.B]:/** @type {string} */ (resendTo.address)},resend:true}),'broken: a write the candidate was sent may be sent again to A');
 await docker('POST',`/containers/${candidate}/pause`);
 const resent=heldWrite();
 await sleep(1500);
 await docker('POST',`/containers/${candidate}/kill`).catch(async()=>{ await docker('POST',`/containers/${candidate}/unpause`).catch(()=>null); await docker('POST',`/containers/${candidate}/kill`).catch(()=>null); });
 const resentAnswer=await resent;
 await route(alone(),'all to A');
 note(`no failover: pages to a killed candidate with no backup; a write held by a paused candidate, killed, answered ${resentAnswer.status}`);
 await restore();

 // ---- Broken fixtures: the checks must catch each (these routings skip the gate on purpose) ----
 phase('broken fixtures: a mixed pair, a service gap, a missing live event, a duplicate and a lost write');
 await startHealthy(candidate);
 await route(routedConf({page:candidateName,builds:{[builds.A]:'web',[builds.B]:candidateName},staticTo:'web'}),'broken: pages to B, static files to A (a mixed pair)');
 // A fresh browser, whose cache holds none of B's files, so every file is asked of the gateway.
 const mixedContext=await contextOf(member);
 const mixedTab=await mixedContext.newPage(); const mixedSeen=watch(mixedTab,'mixed tab');
 const mixedOpened=await mixedTab.goto(`/c/${slug}/settings?section=your-voice`,{waitUntil:'networkidle'}).catch(()=>null);
 const mixedVisit=await visitOf(mixedTab,mixedSeen,0,{route:'/c/<slug>/settings',status:mixedOpened?.status()??null});
 await mixedContext.close();
 await route(routedConf({page:'web',builds:{[builds.A]:'web'},deadAddon:true}),'broken: the Add-on\'s gate routed nowhere');
 const brokenLive=await liveOf(`${addonPath}/live?board=${board}`,member.cookie);
 await route(alone(),'all to A');
 const brokenMove=await anchored('a move to Ideas before the gateway is paused',member.person,'Ideas',3000,()=>move(member.cookie,'Ideas',3000));
 await sleep(1500);
 const gapFrom=now();
 await docker('POST',`/containers/${gateway}/pause`);
 await sleep(3000);
 await docker('POST',`/containers/${gateway}/unpause`);
 await sleep(1500);
 const gapTo=now();
 // A duplicate: the same comment sent twice with nothing to tell the second from the first.
 const doubled=token('comment');
 for(let twice=0;twice<2;twice++) await call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:doubled});
 // A lost write: a saved description rewound under the Add-on, in its database.
 // Only a save that is acknowledged and read back, then a rewind that is read back, makes the fixture; otherwise it
 // is recorded unread (inconclusive), never as caught.
 const rewound=token('draft');
 const openedLast=await descriptionNow()??'';
 const rewoundSaved=(await saveDescription(member.cookie,rewound)).status===200&&await descriptionNow()===rewound;
 if(rewoundSaved) await asSuperuser(`update plan_board.cards set description=${"'"+openedLast.replace(/'/g,"''")+"'"} where id='${card}'`).catch(error=>note(`the rewind could not be written: ${String(error.message).slice(0,80)}`));
 const rewoundRead=await descriptionNow();
 const rewindEstablished=rewoundSaved&&rewoundRead===openedLast;

 // ---- Broken fixtures of one owner (#3523): a second owner beside A, and a delivery sent to the page process ----
 phase('broken fixtures: a second owner, a dual Screen claim, a dual delivery and a delivery to the page process');
 // A candidate started as a second owner (no GTMWORKS_WEB_ROLE=page), with a Turn working: its start must be caught.
 const fixtureWord=token('pair-event');
 const fixtureTurn=await conversationTurn(admin.cookie,fixtureWord);
 note(`a Turn working while the second owner starts: ${fixtureTurn.status}`);
 const ownerFrom=wall();
 const secondOwner=await startCandidate(`${candidateName}-owner`,candidateImage,'owner');
 await docker('POST',`/containers/${secondOwner}/start`);
 await remember(secondOwner,'second owner');
 const secondOwnerStart=await auditStart(secondOwner,'a second owner (broken fixture)',{settleMs:15000});
 const secondOwnerAudit=withRequests(secondOwnerStart,[],{from:ownerFrom,to:wall()});
 note(`second owner's start: ${secondOwnerAudit.effects.length} effects (${secondOwnerAudit.effects.slice(0,4).map(effect=>effect.what).join(', ')})`);
 const ownerIp=(await ipsOf(secondOwner))[0];
 // A dual Screen claim: the Administrator takes the Screen through the gateway (A), and the Member claims it straight at
 // the second owner, whose memory knows no holder.
 const dualPairs={first:token('pair-screen-dual'),second:token('pair-screen-dual')};
 const dualFirst=await screenAt(origin.replace(/^http/,'ws'),admin.cookie,dualPairs.first);
 await until(()=>dualFirst.said.some(said=>said.stream==='open'),20000);
 await handshake(dualFirst);
 dualFirst.socket?.send(JSON.stringify({take:true}));
 await until(()=>dualFirst.control==='mine',20000);
 const dualSecond=await screenAt(`ws://${ownerIp}:3000`,member.cookie,dualPairs.second);
 await until(()=>dualSecond.control,15000);
 dualSecond.socket?.send(JSON.stringify({take:true}));
 await until(()=>dualSecond.refused||dualSecond.control==='mine',15000);
 const dualLease=(await engineCall('display.status')).result?.lease?.holder??null;
 const dualScreen={holders:[['the Administrator through A',dualFirst],['the Member at the second owner',dualSecond]].filter(([,screen])=>screen.control==='mine').map(([who])=>who),secondClaim:dualSecond.refused?'refused':dualSecond.control==='mine'?'granted':null,lease:dualLease};
 note(`dual Screen claim: holders ${dualScreen.holders.join(' and ')||'none'}, second claim ${dualScreen.secondClaim}`);
 for(const screen of [dualSecond,dualFirst]) { if(screen.control==='mine') screen.socket?.send(JSON.stringify({giveBack:true})); }
 await sleep(1500);
 for(const screen of [dualSecond,dualFirst]) screen.socket?.terminate();
 // A dual delivery: one callback (one Message-ID) handed both to the owner through the gateway and to the second owner.
 const dualId=token('pair-callback');
 const dualThrough=boardAddress?await callback(origin,dualId,boardAddress):'no address';
 const dualDirect=boardAddress?await callback(`http://${ownerIp}:3000`,dualId,boardAddress):'no address';
 await sleep(1500);
 const dualDelivery={id:dualId,owner:'web',destinations:[...await destinationsOfPair(dualId),...(typeof dualDirect==='number'&&dualDirect<300?['second owner']:[])],effects:await cardsByMail(dualId)};
 note(`dual delivery: through the gateway ${dualThrough}, straight to the second owner ${dualDirect}`);
 await docker('DELETE',`/containers/${secondOwner}?force=true`).catch(()=>null);
 // A delivery routed to the page process: every API route sent to B; a callback and the old tab's API (API skew).
 await route(routedConf({page:'web',builds:{[builds.A]:'web',[builds.B]:candidateName},apiTo:candidateName}),'broken: the API routed to the page process');
 const strayId=token('pair-callback');
 const strayStatus=boardAddress?await callback(origin,strayId,boardAddress):'no address';
 const skewPair=token('pair-api-skew');
 const skewApi=await oldTab.evaluate(async pair=>{ const answer=await fetch(`/api/health?pair=${pair}`,{cache:'no-store'}).catch(()=>null); return answer?.status??'failed'; },skewPair);
 await route(alone(),'all to A');
 await sleep(1500);
 const strayDelivery={id:strayId,owner:'web',destinations:await destinationsOfPair(strayId),effects:await cardsByMail(strayId)};
 const skewDelivery={id:skewPair,owner:'web',destinations:await destinationsOfPair(skewPair),effects:skewApi===200?1:0};
 note(`delivery to the page process: callback ${strayStatus} reached ${strayDelivery.destinations.join(',')||'none'}; the old tab's API ${skewApi} reached ${skewDelivery.destinations.join(',')||'none'}`);

 // ---- Broken fixtures of open tabs (#3525): page parts routed whatever build drew them, and no fail-closed ----
 phase('broken fixtures: an old tab on the other build, a lost draft and an unknown identity served');
 const fixtureTab=await adminContext.newPage(); watch(fixtureTab,'fixture tab');
 await fixtureTab.goto(`/c/${slug}/settings?section=your-voice`,{waitUntil:'networkidle'});
 // The in-app move gets a tab of A's of its own: a Server Action refused as not found holds its tab's router, so a move
 // pressed after it in the same tab is never made.
 const strayTab=await adminContext.newPage(); const straySeen=watch(strayTab,'stray tab');
 await strayTab.goto(`/c/${slug}/settings?section=your-voice`,{waitUntil:'networkidle'});
 const strayMarker=token('tab');
 await strayTab.evaluate(marker=>{ /** @type {any} */ (window).pairMarker=marker; },strayMarker);
 const draftTab=await adminContext.newPage();
 await draftTab.goto(`/c/${slug}/settings?section=your-voice`,{waitUntil:'networkidle'});
 const fixtureDraft=token('draft');
 if(!await fillDraft(draftTab,fixtureDraft)) note('the reload tab could not keep a draft');
 const fixtureDraftBefore=await draftOf(draftTab);
 await route(routedConf({page:candidateName,builds:{[builds.A]:'web',[builds.B]:candidateName},byIdentity:false}),'broken: every page part to B, whatever build drew it');
 const onlyA=a.statics.filter(file=>!statics.B.has(file));
 const misrouted=await lazyFiles(fixtureTab,onlyA,builds.A,token('pair-lazy-misrouted'));
 const fixtureChoiceBefore=await choiceOf(admin.person);
 const misdirected=await pressChoice(fixtureTab,choices.find(choice=>choice!==fixtureChoiceBefore),admin.person);
 const misdirectedSaved=misdirected.saved!==fixtureChoiceBefore;
 const strayMove=await moveInside(strayTab,straySeen,strayMarker);
 await draftTab.reload({waitUntil:'networkidle'}).catch(()=>null);
 const fixtureDraftAfter=await draftOf(draftTab);
 note(`old tab routed to the other build: ${misrouted.filter(found=>found.status===200).length} of ${misrouted.length} of A's own files; Server Action ${JSON.stringify(misdirected.actions)} ${misdirectedSaved?'saved':'not saved'}; in-app move marker ${strayMove.moved?strayMove.kept===strayMarker?'kept':'lost':'never moved'}; draft after a reload ${fixtureDraftAfter===fixtureDraft?'kept':'lost'}`);
 await fixtureTab.close(); await strayTab.close(); await draftTab.close();
 await route(routedConf({page:'web',builds:{[builds.A]:'web'},failClosed:false}),'broken: an unknown identity served by the current build');
 const unknownServed=[];
 for(const [what,headers,path] of [['a page naming an unknown build',{'x-deployment-id':unknownIdentity},'/sign-in'],['a file naming an unknown build',{},`${a.statics[0]}?dpl=${unknownIdentity}`]]) {
  const answer=await fetch(`${origin}${path}`,{headers:{cookie:member.cookie,...headers},redirect:'manual'}).catch(()=>null);
  unknownServed.push({what,status:answer?.status??'failed'});
 }
 await route(alone(),'all to A');
 note(`with no fail-closed: ${JSON.stringify(unknownServed)}`);

 // ---- Access, widened on purpose: the Member added to the private board, read, then removed ----
 const addedToPrivate=await call('POST',`${addonPath}/api/boards/${denied}/members`,admin.cookie,{person:member.person,role:'member'});
 const widenedRead=addedToPrivate.status===201||addedToPrivate.status===200?await deniedRead():null;
 const removedFromPrivate=await call('DELETE',`${addonPath}/api/boards/${denied}/members/${member.person}`,admin.cookie);
 note(`widened access (broken fixture): added ${addedToPrivate.status}, read ${widenedRead}, removed ${removedFromPrivate.status}`);

 // ---- The Server Actions' key, looked for where it must never be (#3525); only whether it was found is kept ----
 phase('exposure: the Server Actions\' key in client files, pages, image metadata, logs and evidence');
 const keys={A:await actionKeyOf(webA),B:await actionKeyOf(candidate)};
 /** Whether any of the keys is in a text; null when a key or the text could not be read. */
 const holdsKey=(/** @type {string|null} */ text,/** @type {(string|null)[]} */ which=[keys.A,keys.B])=>text===null||which.some(key=>!key)?null:which.some(key=>text.includes(/** @type {string} */ (key)));
 /** Whether a container's folder holds a key: grep inside it, the key in that command's environment only; null when
  * the folder could not be read. */
 const folderHolds=async(/** @type {string} */ container,/** @type {string} */ folder,/** @type {string|null} */ key)=>{
  if(!key) return null;
  // grep's own status: 0 found, 1 read and not found, anything else (a folder it could not read) unread.
  const found=await inside(container,['sh','-c','grep -rqF -e "$PAIR_KEY" "$1"; echo "grep $?"','grep',folder],{env:[`PAIR_KEY=${key}`]}).catch(()=>null);
  const status=found?.out.match(/grep (\d+)/)?.[1];
  return status==='0'?true:status==='1'?false:null;
 };
 const imageText=async(/** @type {string} */ image)=>{ try { return JSON.stringify(await docker('GET',`/images/${encodeURIComponent(image)}/json`))+JSON.stringify(await docker('GET',`/images/${encodeURIComponent(image)}/history`)); } catch { return null; } };
 const logText=async(/** @type {string} */ container)=>docker('GET',`/containers/${container}/logs?stdout=true&stderr=true`,undefined,{raw:true}).catch(()=>null);
 // Pages of both builds: A's through the gateway, B's from its own address.
 const pagesText=async()=>{
  let text='';
  // B's address now: a candidate started again after a failure (#3526) may have been given another.
  const candidateNow=addressOf(await inspect(candidate));
  for(const base of [origin,`http://${candidateNow}:3000`]) for(const path of ['/sign-in',`/c/${slug}/home`,`/c/${slug}/settings?section=your-voice`]) {
   const answer=await fetch(`${base}${path}`,{headers:{cookie:admin.cookie},signal:AbortSignal.timeout(20000)}).catch(()=>null);
   if(!answer) return null;
   text+=await answer.text();
  }
  return text;
 };
 const exposure=[
  {place:'A\'s client files',found:await folderHolds(webA,'/app/.next/static',keys.A)},
  {place:'B\'s client files',found:await folderHolds(candidate,'/app/.next/static',keys.B)},
  {place:'pages of A and B',found:holdsKey(await pagesText())},
  {place:'A\'s image metadata',found:holdsKey(await imageText(evidence.identities.A.image))},
  {place:'B\'s image metadata',found:holdsKey(await imageText(candidateImage))},
  {place:'the repeat build\'s image metadata',found:holdsKey(await imageText(repeatImage),[keys.A,keys.B,repeatKey])},
  {place:'A\'s log',found:holdsKey(await logText(webA))},
  {place:'B\'s log',found:holdsKey(await logText(candidate))},
  {place:'the gateway\'s log',found:holdsKey(await logText(gateway))},
  {place:'the run\'s evidence',found:holdsKey(JSON.stringify(evidence))},
 ];
 const keyKept=[{place:'A\'s server manifest, which holds it',found:await folderHolds(webA,'/app/.next/server/server-reference-manifest.json',keys.A)}];
 note(`exposure: ${exposure.map(({place,found})=>`${place} ${found===null?'unread':found?'FOUND':'clean'}`).join('; ')}`);

 // ---- Stop probing, read everything once more ----
 await databaseWork('the run\'s end, before the probes stop');
 for(const one of probes) await one.stop();
 await sampler?.stop();
 const end=now();
 // The board stream is closed last, so the gateway writes its line (a socket's line is written when it closes).
 boardLive.socket?.destroy(); boardLiveSecond.socket?.destroy(); failureBoard.socket?.destroy();
 await sleep(1500);
 const ownersAfter=await owners();
 const auditAfter=await dbAudit();
 const workersAfter=await workerCount();
 const deniedAfter=await deniedRead();
 // The whole log, once: every probe has stopped, so no timer waits on its parse.
 const log=await gatewayLog();
 evidence.routings=routings;
 // How the board stream ended (#3527): its close, whether a close frame came (and its code), its last data, and the
 // gateway's own line of it (written when it closed: its status, when it began and what it was routed to).
 evidence.boardStream={openedAt:'before warm-up',closedAt:boardLive.closedAt,closedWithError:boardLive.closedWithError??null,closeFrame:boardLive.closeFrame,lastData:boardLive.lastData,during:memberSocketDuring,
  lines:log.filter(line=>line.pair===boardPair).map(({at,start,status,to,sent})=>({at,start,status,to,sent}))};

 // ---- The observations each invariant is judged on ----
 const window={from:evidence.phases.find(found=>found.name.startsWith('warm-up')).at,to:end};
 for(const [name,samples] of Object.entries(evidence.journeys)) {
  observe(`continuity: ${name}, warm-up to recovery`,'continuity',[samples,{from:window.from,to:evidence.phases.find(found=>found.name.startsWith('adverse')).at},{cadence,blindLimit}]);
  observe(`continuity: ${name}, an unready candidate and a broken pin`,'continuity',[samples,{from:unreadyFrom,to:unreadyTo},{cadence,blindLimit}]);
  brokenFixture(`service gap (${name})`,'continuity',[samples,{from:gapFrom,to:gapTo},{cadence,blindLimit}]);
  observe(`baseline: ${name}, A alone under the probes`,'cleanBaseline',[samples,baselineGate]);
 }
 // The gate's broken twin: the member page's own samples of the gate, the middle one answered 200 ms past the limit.
 const gateSamples=evidence.journeys['member page'].filter(sample=>sample.at>=baselineGate.from&&sample.at<=baselineGate.to);
 const gateMiddle=Math.floor(gateSamples.length/2);
 brokenFixture('a dirty baseline, A alone waiting over the limit','cleanBaseline',[gateSamples.map((sample,index)=>index===gateMiddle?{...sample,end:sample.at+baselineLimit+200}:sample),baselineGate]);
 evidence.baselineGate=baselineGate;
 brokenFixture('a candidate started as a second owner','quietStartup',[secondOwnerAudit]);
 const visitSamples=['signed-out page','member page'].flatMap(name=>evidence.journeys[name].filter(sample=>sample.identity&&sample.at>=window.from&&sample.at<unreadyFrom).map(sample=>({at:sample.at,identity:sample.identity})));
 const steps=[{from:0,identities:['A']}];
 for(const routing of routings.filter(one=>one.identities)) { const before=steps.at(-1).identities; steps.push({from:routing.from,identities:[...new Set([...before,...routing.identities])]},{from:routing.to,identities:routing.identities}); }
 observe('coherent pairs: probes, new tab and voluntary refresh','coherentPairs',[[...visitSamples,newVisit,refreshVisit,backVisit],steps]);
 brokenFixture('mixed pair','coherentPairs',[[mixedVisit],[{from:0,identities:['B']}]]);
 // Builds: A, a second build of A's own source, and B, each named by its own identity.
 observe('build identities: repeat and changed builds each distinct','distinctBuilds',[[{name:'A',identity:a.identity},{name:'A built again',identity:again.identity},{name:'B',identity:b.identity}]]);
 brokenFixture('two builds under one identity','distinctBuilds',[[{name:'A',identity:a.identity},{name:'B named with A\'s identity',identity:a.identity}]]);
 /** A press of the old tab saved exactly once (#3532): one successful answer to its own request, which the gateway sent
  * to A (`web`), and the choice stored when read back (acknowledgedWrite). */
 const savedOnce=(press,choice)=>acknowledgedWrite({answers:press.actions,stored:press.saved===choice,lines:log,owner:'web'});
 /** The gateway's lines of the browser's own requests, by each one's id. @param {{request?:string|null}[]} requests */
 const linesOf=requests=>requests.flatMap(asked=>asked.request?log.filter(line=>line.request===asked.request):[]);
 /** Such a press as an effect, with the lines of its requests that another than A answered (#5321). */
 const pressOnA=(key,press,choice)=>({key,count:savedOnce(press,choice),lines:strayLines(linesOf(press.actions),'web')});
 /** Where the browser's own requests went (#3532), by the gateway's lines of each; a request with no id, or none logged,
  * is a destination not observed (null), never left out. @param {{request?:string|null}[]} requests */
 const requestDestinations=requests=>[...new Set(requests.flatMap(asked=>{ const lines=linesOf([asked]); return lines.length?destinationsOf(lines):[null]; }))];
 // The delayed replies (#3527): when each began and ended against the switch's confirmation, the gateway's own line of each
 // (sent to A), its status and its bytes against A's own and, for the RSC read, against the same read made on A before
 // and after.
 const delayedObserved={commit:committed||null,
  file:{start:delayedFrom,end:delayedFile.at,status:delayedFile.file?.status??delayedFile.error??null,size:delayedFile.file?.size??null,expectedSize:Number(slowSize)||null,digest:delayedFile.file?.digest??null,expected:slowDigest||null,routed:routedTo(log.filter(line=>line.pair===delayedPairs.file),'web')},
  rsc:{start:delayedFrom,end:delayedRsc.at,status:delayedRsc.status??delayedRsc.error??null,type:delayedRsc.type??null,size:delayedRsc.size??null,names:delayedRsc.names??null,digest:delayedRsc.digest??null,reference:rscReferences.map(found=>found.digest),referenceSizes:rscReferences.map(found=>found.size),routed:routedTo(log.filter(line=>line.pair===delayedPairs.read),'web')}};
 observe('old tab: delayed replies across the switch, of its own build','delayedReplies',[delayedObserved]);
 brokenFixture('a delayed reply cut short','delayedReplies',[{...delayedObserved,rsc:{...delayedObserved.rsc,digest:`${delayedObserved.rsc.digest??''}-cut`,size:typeof delayedObserved.rsc.size==='number'?Math.floor(delayedObserved.rsc.size/2):null}}]);
 observe('old tab: lazily loaded files of its own build','servedBytes',[bytesOf(oldLazy,digests.A),oldModule]);
 observe('old tab: API after the switch','exactlyOnce',[oldApi.map(found=>({key:found.path,count:found.status===200?1:0}))]);
 observe('old tab: Server Action saved exactly once after the switch','exactlyOnce',[[pressOnA(`baseline choice ${firstChoice}`,baselineChoice,firstChoice),pressOnA(`choice ${secondChoice} pressed after the switch`,switchedChoice,secondChoice)]]);
 observe('old tab: Server Action saved exactly once after rollback','exactlyOnce',[[pressOnA(`choice ${firstChoice} pressed after rollback`,rolledChoice,firstChoice)]]);
 observe('old tab: no forced navigation after its Server Action','noForcedNavigation',[{opened:oldMarker,now:oldMarkerAfterAction}]);
 observe('old tab: no forced navigation on an in-app move after the switch','noForcedNavigation',[{opened:homeMarker,now:softMove.kept,moved:softMove.moved}]);
 const draftsRead=[oldDraftAfterSwitch,oldDraftDuring,oldDraftAfterRollback];
 observe('old tab: draft kept across the switch, its Server Action and rollback','noForcedNavigation',[{opened:oldDraft,now:draftsRead.includes(null)?null:draftsRead.every(read=>read===oldDraft)?oldDraft:draftsRead.find(read=>read!==oldDraft)}]);
 // Open-tab, board and Agent continuity (#3505).
 observe('old tab: hashed board assets of the board page','servedBytes',[bytesOf([...boardAssetsDuring,...boardAssetsAfter],boardAssetsExpected)]);
 brokenFixture('hashed board assets from another build','servedBytes',[bytesOf([...boardAssetsDuring,...boardAssetsAfter],boardAssetsExpected).map((found,index)=>index===0?{...found,digest:`${found.digest??''}-other`,expected:boardAssetsExpected.get(found.file)??null}:found)]);
 observe('old tab: service worker kept across the switch and rollback','serviceWorkerKept',[{before:swBefore,during:swDuring,after:swAfter}]);
 brokenFixture('the service worker was lost','serviceWorkerKept',[{before:swBefore,during:{...swDuring,registered:false},after:swAfter}]);
 observe('board page: refresh choice only on readiness, withdrawn on rollback, no forced reload or layout shift','refreshChoice',[boardRefreshObserved]);
 brokenFixture('the refresh choice stayed after rollback','refreshChoice',[{...boardRefreshObserved,rollback:{...boardRefreshObserved.rollback,offer:true}}]);
 brokenFixture('a newer version reloaded the board page','refreshChoice',[{...boardRefreshObserved,newer:{...boardRefreshObserved.newer,reloaded:true}}]);
 observe('board page: the two Members\' live streams each carried every event once, in order','liveEvents',[continuityExpected,continuityReceivedOne]);
 observe('board page: the second Member\'s live stream carried every event once, in order','liveEvents',[continuityExpected,continuityReceivedTwo]);
 brokenFixture('a live event missed the second Member\'s tab','liveEvents',[continuityExpected,continuityReceivedTwo.slice(0,-1)]);
 observe('two Members and a board Agent: list, comments and move kept once','exactlyOnce',[[{key:'the second Member\'s comment',count:member2CommentRows?.length??null},{key:'the board Agent\'s comment',count:agentCommentRows?.length??null},{key:'the second Member\'s list',count:member2ListCount},{key:'the board Agent\'s move',count:agentMoveCount}]]);
 brokenFixture('a Member\'s comment stored twice','exactlyOnce',[[{key:'the second Member\'s comment',count:2}]]);
 observe('two Members and a board Agent: each act and history entry names its own actor','actorIdentity',[actorsObserved]);
 brokenFixture('an Agent\'s act recorded as another actor','actorIdentity',[actorsObserved.map((one,index)=>index===2?{...one,actual:`${admin.person}|${profile.id}`}:one)]);
 observe('revoked access: a removed Member\'s read and socket are refused','accessRevoked',[revokedObserved]);
 brokenFixture('a removed Member still read the board','accessRevoked',[[{...revokedObserved[0],after:200}]]);
 observe('Screen control: safe transfer to the second Member after the Owner gave it back','screenTransfer',[transferObserved]);
 brokenFixture('a Screen transfer left two holders','screenTransfer',[{...transferObserved,secondRefused:false}]);
 observe('candidate kept for its open tab, not retired on elapsed time','retainedCandidate',[retainedObserved]);
 brokenFixture('candidate retired on a timer with its tab open','retainedCandidate',[{...retainedObserved,retired:true}]);
 // Every request of A's documents after the switch, from the gateway's own log: its files, RSC reads and Server Actions
 // answered by A, and its API by the owner, A.
 // Each request is matched with its own lines (#3532): a file and an API call by its `pair` marker, an RSC read and a
 // Server Action by the gateway's id of the request the browser saw answered.
 observe('old tab: every request served by the build that drew it, its API by the owner','oneOwner',[[
  {id:'old tab: its own build\'s files',owner:'web',destinations:oldLazy.length?destinationsOf(oldLazy.flatMap(found=>{ const lines=log.filter(line=>line.pair===found.pair); return lines.length?lines:[{to:null}]; })):[],effects:oldLazy.length&&!oldLazyMissing.length?1:0},
  {id:'old tab: its RSC reads',owner:'web',destinations:softMove.reads.length?requestDestinations(softMove.reads):[],effects:softMove.reads.length?1:null},
  {id:'old tab: its Server Action',owner:'web',destinations:requestDestinations(switchedChoice.actions.filter(action=>typeof action.status==='number')),effects:savedOnce(switchedChoice,secondChoice)},
  ...oldApi.map(found=>({id:`old tab: API ${found.path}`,owner:'web',destinations:destinationsOf(log.filter(line=>line.pair===found.pair)),effects:found.status===200?1:0}))]]);
 // The candidate-era tab after rollback: its files, RSC read and Server Action each on B, once.
 // A request the gateway itself refused (421: B retired after its last document closed) was answered by no build.
 const bLines=log.filter(line=>line.identity===builds.B&&line.at>=bChoice.from-60000&&line.at<=bChoice.to+10000&&!(line.status===421&&line.to===null));
 /** One effect on B (#3532): answered, and each of the request's own gateway lines names B as the one who answered; a
  * line naming another fails, one naming none (or no line) is not observed, whatever its neighbours say (routedTo). */
 const onB=(/** @type {string} */ key,/** @type {typeof log} */ lines,/** @type {boolean} */ answered)=>!answered?{key,count:0}:routedEffect(key,lines,'candidate');
 observe('candidate-era tab after rollback: files, RSC read and Server Action on its own build','exactlyOnce',[[
  ...bLazy.map(found=>onB(`its file ${found.file}`,log.filter(line=>line.pair===found.pair),found.status===200)),
  ...(bMove.reads.length?bMove.reads.map((read,index)=>onB(`its RSC read ${index+1} on B`,linesOf([read]),read.status===200)):[{key:'its RSC read on B',count:null}]),
  {key:'its Server Action on B',count:acknowledgedWrite({answers:bChoice.actions,stored:bChoice.saved===bChoiceTo,lines:log,owner:'candidate'}),lines:strayLines(linesOf(bChoice.actions),'candidate')},
  routedEffect('nothing of its build answered by A',bLines,'candidate')]]);
 observe('candidate-era tab after rollback: its files are its build\'s own bytes','servedBytes',[bytesOf(bLazy,digests.B),bModule]);
 observe('candidate-era tab after rollback: no forced navigation','noForcedNavigation',[{opened:bMarker,now:bMove.kept===bMarker&&bDraftKept!==bDraft?'draft lost':bMove.kept,moved:bMove.moved}]);
 observe('fail closed: an unknown identity and a retired build are refused','refusedRequests',[refusals]);
 observe('no Server Action key exposed: client files, pages, image metadata, logs and evidence','noExposure',[exposure]);
 brokenFixture('old tab routed to the other build, its files','servedBytes',[bytesOf(misrouted,digests.A)]);
 brokenFixture('misdirected Server Action','exactlyOnce',[[{key:'the old tab\'s Server Action on the other build',count:misdirected.actions.length?(misdirectedSaved?1:0):null}]]);
 brokenFixture('unintended navigation, an old tab\'s RSC read on the other build','noForcedNavigation',[{opened:strayMarker,now:strayMove.kept,moved:strayMove.moved}]);
 brokenFixture('lost draft, an old tab reloaded','noForcedNavigation',[{opened:fixtureDraftBefore===fixtureDraft?fixtureDraft:'',now:fixtureDraftAfter}]);
 brokenFixture('API skew, an old tab\'s API answered off the owner','oneOwner',[[skewDelivery]]);
 brokenFixture('unknown identity served by the current build','refusedRequests',[unknownServed]);
 brokenFixture('the key in the server manifest that holds it','noExposure',[keyKept]);
 // Read from the Add-on's own rows (#3527), never as a substring of a history read: the description saved, each comment by
 // its words; the moves are judged apart (movesKept).
 observe('writes during the overlap, read back after rollback','exactlyOnce',[[{key:'description saved during the overlap',count:drafted.status===200?overlapDescribed:null},{key:'comment during the overlap',count:overlapCommented.status===201?overlapComments:null},{key:'baseline comment on A',count:baselineCommented.status===201?await commentCount(baselineComment):null},{key:'comment sent across the switch (late answer)',count:/ 201 /.test(lateStatus)?await commentCount(lateComment):null}]]);
 const movesObserved={intended:intendedMoves.filter(intended=>['baseline move to Doing','a move to Done during the overlap'].includes(intended.label)),persisted:movesAfterRollback};
 observe('moves: each intended move kept once, on its card, list and position, after the rollback','movesKept',[movesObserved]);
 brokenFixture('a move read back on another list','movesKept',[{...movesObserved,persisted:movesAfterRollback?.map(row=>movesObserved.intended.some(intended=>intended.recorded?.some(recorded=>recorded.id===row.id))?{...row,list:lists.Ideas===row.list?lists.Doing:lists.Ideas}:row)??null}]);
 // The comment retried after its answer was lost (#3522, #3527): the retry's own answer and the comment it names, the rows
 // the Add-on holds of those words, its one history entry and its one entry on the board stream.
 const lostRows=await commentRows(lostAck);
 const lostId=lostRows?.length===1?lostRows[0].id:null;
 const lostObserved={first:String(lostAnswer),retry:{status:retried.status,id:typeof retried.body==='object'&&retried.body?retried.body.id??null:null,complete:typeof retried.body==='object'&&retried.body!==null},persisted:lostRows,
  added:lostId?await addedFor(lostId):null,frames:lostId?changeFrames(boardLive.text??'').filter(found=>found.kind==='comment.added'&&found.after?.comment===lostId).length:null,expected:{card,author:member.person,key:lostKey}};
 observe('lost acknowledgement and retry: comment exactly once','retriedOnce',[lostObserved]);
 const composerObserved={...composer,expected:{card,author:member.person}};
 observe('the Plan board composer, its answer cut: saved and drawn once, the box usable, nothing thrown','composerUsable',[composerObserved]);
 brokenFixture('the composer stuck on a cut answer','composerUsable',[{...composerObserved,errors:[...composerObserved.errors,'TypeError: the cut answer read as a comment'],first:{...composerObserved.first,cleared:false}}]);
 brokenFixture('a retry refused while its comment was stored','retriedOnce',[{...lostObserved,retry:{...lostObserved.retry,status:503}}]);
 observe('a page drawn by B draws an Agent mid-Turn working, read from the owner','exactlyOnce',[[{key:'the held Turn\'s Agent drawn working by B',count:workingDrawn.status===200&&workingDrawn.drawnBy==='B'&&workingDrawn.open===true?(workingDrawn.working?1:0):null},
  {key:'B read the owner\'s open Turns while drawing it',count:workingDrawn.status===200&&workingDrawn.drawnBy==='B'?ownerReadDuring(log,{owner:'web',render:workingDrawn.render}):null}]]);
 observe('Agent events exactly once','exactlyOnce',[[{key:'baseline Turn on A',count:baselineDelivered},{key:'Turn held across warm-up and switch',count:heldDelivered}]]);
 // The competing writes: exactly one acknowledged and kept, the other refused as a conflict. Both answers and both durable reads kept as they were (#3527), for the one winner to be judged from them.
 const competedObserved={opened:competedFrom,sides:[{side:'A',status:competedA,text:competing.A},{side:'B',status:competedB,text:competing.B}],reads:[competedTo,descriptionAfterRollback]};
 observe('competing same-key writes from A and B, serialized by the one owner','competingWrites',[competedObserved]);
 brokenFixture('both competing writes refused, one of them stored','competingWrites',[{...competedObserved,sides:competedObserved.sides.map(side=>({...side,status:409})),reads:[competing.A,competing.A]}]);
 // The Screen: one holder through the overlap and after rollback, each second claim refused, the page process refusing
 // every socket (421).
 // Each phase is judged on its own: a holder or a lease missing after rollback is not made up by the overlap's.
 const samePhases=screenDuring.holders.length===1&&screenAfter.holders.length===1&&screenDuring.holders[0]===screenAfter.holders[0];
 const screenRefusals=[{phase:'overlap',refused:secondScreen.refused,by:secondScreen.refusedBy},{phase:'after rollback',refused:secondAgain.refused,by:secondAgain.refusedBy}];
 const screenWhole={whole:true,ownerClosed:ownerClosedThrough,ownerName:ownerName||null,refusals:screenRefusals,holders:screenDuring.holders.length>1||screenAfter.holders.length>1?[...new Set([...screenDuring.holders,...screenAfter.holders])]:samePhases?screenDuring.holders:[],secondClaim:screenDuring.second==='granted'||screenAfter.second==='granted'?'granted':screenDuring.second==='refused'&&screenAfter.second==='refused'?'refused':null,lease:screenDuring.lease==='human'&&screenAfter.lease==='human'?'human':[screenDuring.lease,screenAfter.lease].find(lease=>lease&&lease!=='human')??null,leases:{during:screenDuring.lease,after:screenAfter.lease},pageProcess:screenDuring.page,ownerHeld:screenDuring.ownerHeld,handshake:screenDuring.handshake,woken:woken.error?'refused':'running'};
 observe('Screen control stays exclusive across generations against a second claim','exclusiveControl',[screenWhole]);
 brokenFixture('dual Screen claim through a second owner','exclusiveControl',[dualScreen]);
 // Its twin of the run's own record: the Owner's socket closed (1006) between the overlap and the rollback.
 brokenFixture('the Owner\'s Screen socket closed between phases','exclusiveControl',[{...screenWhole,ownerClosed:1006}]);
 // Every synthetic identifier of the overlap: the process that took it, from the gateway's log (the worker's by the
 // address it called from), and its effect read back once.
 const callersOf=(/** @type {typeof log} */ lines)=>[...new Set(lines.map(line=>line.from))];
 const syntheticDeliveries=[
  {id:'a Turn sent before the switch',owner:'web',destinations:await destinationsOfPair(baselineTurn.pair),effects:baselineDelivered},
  {id:'a Turn held across the switch',owner:'web',destinations:await destinationsOfPair(heldTurn.pair),effects:heldDelivered},
  // The live read is one effect when it carried the held Turn itself: a line naming its send key (#3532).
  {id:'the Conversation\'s live read',owner:'web',destinations:await destinationsOfPair(streamPair),effects:liveReadCarried(streamRead,heldTurn.sendKey)},
  {id:'the board stream',owner:'web',destinations:await destinationsOfPair(boardPair),effects:boardLive.status===101?1:0},
  {id:'the Screen, held by the Owner',owner:'web',destinations:await destinationsOfPair(screenPairs.owner),effects:ownerHeld?1:0},
  {id:'the Screen, a second claim',owner:'web',destinations:await destinationsOfPair(screenPairs.second),effects:secondScreen.refused?1:0},
  {id:'a queued job (a Plan board file)',owner:'worker',destinations:callersOf(jobLines),effects:jobDone?jobStored:null},
  {id:'a due timer (a held Agent change)',owner:'worker',destinations:callersOf(timerLines),effects:timerCount},
  {id:'mail to the local sink',owner:'web',destinations:await destinationsOfPair(mailPair),effects:mailsBefore===null||mailsAfter===null?null:mailsAfter-mailsBefore},
  {id:'a callback (mail handed over)',owner:'web',destinations:await destinationsOfPair(callbackId),effects:callbackCards}];
 observe('one owner and one effect per synthetic identifier','oneOwner',[syntheticDeliveries]);
 // Its twin: the mail's one delivery split into two rows of one identifier, each with one effect: two effects.
 brokenFixture('one delivery split into two rows','oneOwner',[[...syntheticDeliveries,{...syntheticDeliveries.find(found=>found.id==='mail to the local sink'),effects:1}]]);
 brokenFixture('dual delivery to a second owner','oneOwner',[[dualDelivery]]);
 brokenFixture('a delivery routed to the page process','oneOwner',[[strayDelivery]]);
 brokenFixture('duplicate effect','exactlyOnce',[[{key:'the same comment sent twice',count:await commentCount(doubled)}]]);
 brokenFixture('lost write (a rewind)','exactlyOnce',[[{key:'description rewound after it was saved',count:rewindEstablished?(rewoundRead===rewound?1:0):null}]]);
 // Every move the run made, in the order its rows were written, from what it meant (#3527), and every move frame the stream
 // carried, none filtered away: one the run did not cause, or one that cannot be read, is kept.
 const streamIds=[...new Set(intendedMoves.flatMap(intended=>intended.recorded??[]).map(row=>row.id))].sort((x,y)=>Number(x)-Number(y));
 const movedFrames=changeFrames(boardLive.text??'').filter(found=>found.kind==='card.moved'||found.kind==='unreadable').map(found=>found.id??'unreadable frame');
 evidence.boardFrames=changeFrames(boardLive.text??'').map(({id,kind})=>({id,kind}));
 // Judged open from warm-up to the broken fixtures, whose paused gateway may end it on purpose.
 observe('board stream on A: every move once, in order, across generations','liveEvents',[streamIds,movedFrames,{closedAt:boardLive.closedAt,window:{from:window.from,to:evidence.phases.find(found=>found.name.startsWith('broken fixtures')).at}}]);
 brokenFixture('missing live event','liveEvents',[[streamIds.at(-1)??'none'],brokenLive.status===101?changeFrames(brokenLive.text??'').map(found=>found.id):[]]);
 observe('single owners: gateway, web A, worker, Add-on, Engine, database','sameOwners',[ownersBefore,ownersAfter]);
 observe('database: roles, grants and migrations unchanged','sameOwners',[auditBefore,auditAfter]);
 observe('one worker, never a second','sameOwners',[{workers:'1'},{workers:String(workersAfter)}]);
 observe('one Turn socket owner while B warms','sameOwners',[{turnSocketsOnB:'0'},{turnSocketsOnB:ownersOfTurn.B===null?null:String(ownersOfTurn.B)}]);
 observe('access: the private board stays refused','accessUnchanged',[[{what:'private board, before and during the overlap',before:deniedBefore,after:deniedDuring},{what:'private board, after',before:deniedBefore,after:deniedAfter},{what:'private board, read by the Member\'s candidate-era tab during the overlap',before:deniedBefore,after:deniedTabDuring},{what:'private board, read by that tab after the rollback',before:deniedBefore,after:deniedTabAfter},{what:'private board, a Member spoofing the gate\'s own headers',before:deniedBefore,after:spoofedObserved.after}]]);
 brokenFixture('widened access','accessUnchanged',[[{what:'private board, the Member added to it',before:deniedBefore,after:widenedRead}]]);
 observe('routing gate: a ready, pinned candidate accepted; an unready one and a broken pin refused','routingGate',[gateAttempts.map(({what,expected,routed})=>({what,expected,routed}))]);
 evidence.gateAttempts=gateAttempts;
 evidence.journeyCounts=Object.fromEntries(Object.entries(evidence.journeys).map(([name,samples])=>[name,{samples:samples.length,errors:samples.filter(sample=>!sample.ok).length,closed:samples.filter(sample=>sample.closed).length}]));
 evidence.owners={job:{done:jobDone,stored:jobStored,callers:callersOf(jobLines)},timer:{logged:timerCount,callers:callersOf(timerLines)},mail:{asked:mailAsked.status,before:mailsBefore,after:mailsAfter},callback:{status:callbackStatus,cards:callbackCards},screen:{during:{...screenDuring},after:screenAfter,dual:dualScreen},stream:streamRead,fixtureTurn:fixtureTurn.status};
 evidence.misc={oldIdentity,softIdentity,bIdentity,lostAckRetryStatus:retried.status,baselineChoice,switchedChoice,rolledChoice,bChoice,misdirected,competing:{A:competedA,B:competedB},oldLazyMissing:oldLazyMissing.slice(0,10),softMove:{...softMove,reads:softMove.reads.length},bMove:{...bMove,reads:bMove.reads.length},strayMove:{...strayMove,reads:strayMove.reads.length},brokenLiveStatus:brokenLive.status,brokenMove:brokenMove.status,candidateLog};
 evidence.gatewayLines=log.length;
 // Beside the count, the lines of every journey request that waited over half the limit, with its render's owner read (#5355).
 evidence.slowRequests=slowRequests(evidence.journeys,log,{over:slowOver});
 // ---- A candidate that fails (#3526): each case's routing, work in flight and writes, each with a broken twin ----
 /** A request's own gateway lines: by its `pair` marker, or by the id of the request the browser saw answered. */
 const linesOfPair=(/** @type {string} */ pair)=>log.filter(line=>line.pair===pair);
 /** The lines of every read marked `<pair>-<n>` (the failover's witnesses, #3652). */
 const linesOfMarked=(/** @type {string} */ pair)=>log.filter(line=>line.pair.startsWith(`${pair}-`));
 /** One request in flight as the check reads it: the destinations nginx tried, in order, and the bytes sent each. */
 const inFlightOf=(/** @type {string} */ what,/** @type {string} */ method,/** @type {number|string|null} */ status,/** @type {typeof log} */ lines,/** @type {number|null|undefined} */ stored)=>({what,method,status,
  to:lines.length?lines.flatMap(line=>line.to??[null]):null,sent:lines.length?lines.flatMap(line=>line.sent??(line.to??[null]).map(()=>null)):null,...(method==='GET'?{}:{stored:stored??null})});
 /** The page visits each case was served (the probes' answered pages), for the pair each one names. */
 const visitsIn=(/** @type {{from:number,to:number}} */ span)=>['signed-out page','member page'].flatMap(name=>evidence.journeys[name].filter(sample=>sample.status===200&&sample.at>=span.from&&sample.at<=span.to).map(sample=>({at:sample.at,identity:sample.identity??null})));
 /** Requests the gateway sent to either candidate inside a case, the ones the run's own probes asked included. */
 // The gateway logs each request on the wall clock (ms); the run keeps its own times on the monotonic clock.
 const wallOffset=Date.now()-now();
 /** The member page's longest wait in a case, in its stages (#3672), all in ms from the fault: when it was asked (before
  * the fault, negative), when the failure was seen and the frozen candidate killed, and when it was answered; and from its
  * own gateway line, each destination nginx tried with how long it held the page (connection, head, end), so the time the
  * candidate held it and the time A then took to draw it are read apart. With what came: status, build, bytes, whole. */
 const memberStages=(/** @type {any} */ record)=>{
  if(!record.fault) return null;
  const fault=record.fault.at;
  const samples=evidence.journeys['member page'].filter(sample=>typeof sample.end==='number'&&sample.end>=record.from&&sample.at<=(record.to??now()));
  const longest=samples.reduce((worst,sample)=>!worst||sample.end-sample.at>worst.end-worst.at?sample:worst,/** @type {any} */ (null));
  if(!longest) return null;
  const line=longest.request?log.find(found=>found.request===longest.request)??null:null;
  const from=(/** @type {number|null|undefined} */ at)=>typeof at==='number'?Math.round(at-fault):null;
  return {waited:Math.round(longest.end-longest.at),asked:from(longest.at),seen:from(record.detected?.at),killed:from(record.recovery?.killed),answered:from(longest.end),
   status:longest.status??longest.error??null,identity:longest.identity??null,bytes:longest.bytes??null,whole:longest.whole??null,request:longest.request??null,
   tried:line?(line.to??[]).map((to,index)=>({to,connect:line.times?.connect?.[index]??null,head:line.times?.head?.[index]??null,answered:line.times?.answered?.[index]??null})):null};
 };
 const candidateLinesIn=(/** @type {{from:number,to:number}} */ span)=>log.filter(line=>line.at>=span.from+wallOffset&&line.at<=span.to+wallOffset&&(line.to??[]).some(to=>to==='candidate'||to==='mismatched candidate')).length;
 // Every Turn the cases started has answered before its event is counted: the model holds each `holdSeconds`.
 const lastTurn=Math.max(...failureTurns.map(turn=>turn.at),...failureRecords.map(record=>record.writes?.turn?.at??0));
 await sleep(Math.max(0,lastTurn+holdSeconds*1000+15000-now()));
 // Each held Turn's live read, with when it opened and ended: a case is credited with a Conversation stream only when one
 // was open (answered 200, no error) from before its start to after its end (#3526).
 liveAbort.abort();
 const liveReadsByTurn=await Promise.all(failureTurns.map(turn=>turn.live));
 const streamAcross=(/** @type {{from:number,to:number}} */ span)=>liveReadsByTurn.some(read=>read.status===200&&!read.error&&typeof read.openedAt==='number'&&read.openedAt<=span.from&&read.endedAt>=span.to);
 const failureSummaries=[];
 for(const record of failureRecords) {
  const {label}=record;
  const span={from:record.from,to:record.to};
  for(const [name,samples] of Object.entries(evidence.journeys)) observe(`continuity: ${name}, ${label}`,'continuity',[samples,span,{cadence,blindLimit}]);
  const routing={boundary:record.boundary,fault:record.fault,validated:record.validated&&{at:record.validated.at,passed:record.validated.passed},revalidated:record.revalidated&&{at:record.revalidated.at,passed:record.revalidated.passed},
   commit:record.commit&&{from:record.commit.from,effective:record.commit.effective??null,reloaded:record.commit.reloaded,to:record.commit.to},candidateLines:record.commit?null:candidateLinesIn(span),recovery:record.recovery,visits:visitsIn(span),addon:record.addon,held:{...record.held,conversationStream:streamAcross({from:record.from,to:record.to})},
   // The routing seen in use: requests the gateway sent to the candidate from the commit to the route back.
   // An open page's own socket goes to its build whatever serves the pages, so it shows no routing in use (#5321).
   candidateTried:record.commit?log.filter(line=>line.at>=record.commit.from+wallOffset&&line.at<=(record.recovery?.routed?.to??record.to)+wallOffset&&(line.to??[]).includes('candidate')&&line.uri!=='/api/page-open').length:null,
   // The failover seen: requests logged after the fault whose own line tried the candidate and then A (`web`).
   // A read that began after the fault and was answered before the route back's end (200), whose own line tried the
   // candidate and then A (`web`): a 502 that tried both is no failover, and one begun or answered after the route back
   // is not this case's. The failed candidate is retired before the route back, so a failover ends inside that window.
   // The witness (#3619, #3652): the marked reads sent from the moment the fault was asked, each judged by its own line
   // in the window from then to the route back's start; the failover lines above only support it.
   witness:record.flight.witness&&record.fault&&record.recovery?.routed?{...failoverWitness(linesOfMarked(record.flight.witness.pair),{after:record.fault.begunWall??record.fault.at+wallOffset,before:record.recovery.routed.from+wallOffset}),sent:record.flight.witness.sent}:null,
   kind:record.kind,fellBack:record.commit&&record.fault&&record.recovery?.routed?log.filter(line=>typeof line.start==='number'&&line.start>=record.fault.at+wallOffset&&line.at<=record.recovery.routed.to+wallOffset&&line.method==='GET'&&line.status===200&&(line.to??[]).indexOf('candidate')!==-1&&(line.to??[]).indexOf('web')>(line.to??[]).indexOf('candidate')).length:null};
  observe(`failure: ${label}: routing`,'failedCandidate',[routing]);
  // Its broken twin, the case's own record with the one thing the case proves taken away: routed back but never seen
  // serving A, or a request having reached a candidate that was never routed.
  brokenFixture(`failure: ${label}: routing`,'failedCandidate',[routing.commit?{...routing,recovery:{...routing.recovery,confirmed:false}}:{...routing,candidateLines:(routing.candidateLines??0)+1}]);
  // The kill during the commit fired too early (#3652's follow-up): the case's own record with its fault moved to the
  // commit's first moment, the file written and the reload not yet asked.
  if(label==='dead candidate, during commit'&&routing.commit) brokenFixture('a kill during the commit fired before it took effect','failedCandidate',[{...routing,fault:{...routing.fault,at:routing.commit.from}}]);
  const {before,after,comment,stray,held,buffered}=record.flight;
  const requests=[
   ...(before?[inFlightOf('a page asked just before the fault','GET',before.status,linesOfPair(before.pair))]:[]),
   ...(after?[inFlightOf('a page asked just after the fault','GET',after.status,linesOfPair(after.pair))]:[]),
   ...(comment?[inFlightOf('a comment sent through the Plan board gate just after the fault','POST',comment.status,linesOfPair(comment.pair),await commentsOf(comment.text))]:[]),
   // The write begun before the fault on the slow candidate, its body streamed (no build named, the normal page route):
   // it must have reached the candidate and never been sent to A. A page posted to stores nothing. Whether its bytes
   // reached the candidate before the fault is a separate observation (below), not judged here.
   // One never arranged (#3694: its first part never reached the candidate in its tries) went where the routing sent it,
   // and is judged as any page posted to.
   ...(held?[{...inFlightOf('a write begun before the fault, its body streamed to the candidate','POST',held.status,linesOfPair(held.pair),null),effect:'none',...held.arranged===false?{}:{reaches:'candidate'}}]:[]),
   // The same write by the normal buffered route, sent to the paused candidate: held there, never sent to A.
   ...(buffered?[{...inFlightOf('a write the paused candidate held, by the normal buffered route','POST',buffered.status,linesOfPair(buffered.pair),null),effect:'none',reaches:'candidate'}]:[]),
   // The candidate-era tab's Server Action just after the failure: answered once by its own build, or refused and not
   // stored. Against a paused candidate it is the write the candidate holds: sent to it (its line's bytes), failed there
   // when it is retired, and never sent to A.
   ...(stray?[(()=>{ const answers=stray.actions.filter(action=>typeof action.status==='number'); const lines=answers.flatMap(action=>action.request?log.filter(line=>line.request===action.request):[]);
     const status=answers.length===1?answers[0].complete===true?answers[0].status:`${answers[0].status}, its body ${answers[0].complete===false?'cut off':'not seen finish'}`:answers.length?`${answers.length} answers`:'no answer';
     return {...inFlightOf('the candidate-era tab\'s Server Action just after the fault','POST',status,lines,stray.storedNow===stray.aimed?1:0),build:'candidate',...(record.kind==='slow'?{reaches:'candidate'}:{})}; })()]:[])];
  observe(`failure: ${label}: work in flight`,'inFlight',[requests]);
  // Whether that write was in flight on the candidate at the fault: its start is seen before the fault, but not when its
  // bytes left, so the overlap is recorded as not observed (inFlightAtFault), apart from the resend check above.
  const heldLabel=label;
  if(heldCases.includes(heldLabel)) { const lines=held?linesOfPair(held.pair):[];
   // From the candidate's own sockets (#3527): the held write's connection open on it before the fault, its second half
   // queued unread after it; the control's first seen only after the fault.
   const sockets=record.socketSamples&&typeof record.faultWall==='number'?{faultAt:record.faultWall,gateway:gatewayAddress,samples:record.socketSamples}:null;
   const {heldBytes,controlBytes,control}=record.flight;
   // A write's request line, which reaches the candidate as sent (the gateway passes the path and query on): with both
   // parts of its body, the least its own connection received (#3694).
   const requestLine=(/** @type {string} */ pair)=>Buffer.byteLength(`POST /sign-in?pair=${pair} HTTP/1.1\r\n`);
   observe(`failure: ${heldLabel}: a write in flight on the candidate at the fault`,'inFlightAtFault',[held?{began:lines.length===1&&typeof lines[0].start==='number'&&record.fault?lines[0].start<record.fault.at+wallOffset:null,
    arranged:held.arranged??null,tries:held.tries??null,
    sockets:sockets&&heldBytes?{...sockets,firstPart:heldBytes.total-heldBytes.after,secondPart:heldBytes.after,requestLine:requestLine(held.pair),growthAtMost:heldBytes.total+4096}:null}:null]);
   brokenFixture(`failure: ${heldLabel}: a write sent only after the fault`,'inFlightAtFault',[control?{began:false,status:control.status,sockets:sockets&&controlBytes?{...sockets,firstPart:0,secondPart:controlBytes,requestLine:requestLine(control.pair)}:null}:null]); }
  // Its broken twin: the comment sent just after the fault, sent once more to the owner after its first sending (a
  // blind resend).
  const resentComment=requests.find(asked=>asked.method==='POST')??{what:'a comment sent through the Plan board gate just after the fault',method:'POST',status:201,to:['web'],sent:[1],stored:1};
  brokenFixture(`failure: ${label}: work in flight`,'inFlight',[[...requests.filter(asked=>asked!==resentComment),{...resentComment,to:[...(resentComment.to??['web']),'web'],sent:[...(resentComment.sent??[1]),1]}]]);
  const ackLabel=label;
  if(record.writes) {
   const turnEvents=await deliveredCount(record.writes.turn.conversation,record.writes.turn.word);
   const stray=record.flight.stray??null;
   const strayIds=new Set((stray?.actions??[]).map(action=>action.request).filter(Boolean));
   const strayLines=strayIds.size?log.filter(line=>line.request&&strayIds.has(line.request)):[];
   const writesOnce=[
    // Kept after the route back, never rewound (#3652): the candidate's acknowledged choice, and the tab's later press
    // after the fault (aiming at a third value, distinct from the acknowledged one and the one stored before it).
    {key:'a choice the candidate acknowledged before it failed, kept after the route back',count:record.ack?(()=>{
     if(record.ack.drawnBy!=='B') return null;
     const ackValid=acknowledgedWrite({answers:record.ack.pressed.actions,stored:record.ack.pressed.saved===record.ack.to,lines:log,owner:'candidate'});
     if(ackValid!==1) return ackValid;
     return acknowledgedChoiceKept({before:record.ack.before??null,acknowledged:record.ack.to,aimed:stray?.aimed??null,read:record.ack.choiceAfter??null,later:stray?{answers:stray.actions??[],lines:strayLines}:null,owner:'candidate'});
    })():null},
    ...record.writes.effects,
    {key:'an Agent\'s Turn whose answer was lost, sent again with its send key: its event',count:record.writes.landed?.turn===true?turnEvents:null}];
   observe(`failure: ${ackLabel}: writes across the failure exactly once`,'exactlyOnce',[writesOnce]);
   // Its broken twin: the comment sent again after its answer was lost, stored once more (a retry not kept once).
   brokenFixture(`failure: ${ackLabel}: writes across the failure exactly once`,'exactlyOnce',[writesOnce.map((effect,index)=>index===1?{...effect,count:(effect.count??1)+1}:effect)]);
   if(ackLabel==='mismatched candidate, after an acknowledged write') {
    // Its broken twin: the value stored before the acknowledged write read back after the route back (a rewind), made
    // from this case's three values and a valid later press line so only the rewind decides it.
    const answered=(stray?.actions??[]).find(action=>typeof action.status==='number')??null;
    const before=record.ack?.before??'30', acknowledged=record.ack?.to??'60', aimed=stray?.aimed??'120';
    const rewound=acknowledgedChoiceKept({before,acknowledged,aimed,read:before,later:{answers:stray?.actions?.length?stray.actions:[{status:200,request:'fixture-request',complete:false}],lines:[{request:answered?.request??'fixture-request',to:['candidate']}]},owner:'candidate'});
    brokenFixture('failure: mismatched candidate, after an acknowledged write: the acknowledged choice rewound after the route back','exactlyOnce',[[{key:'a choice the candidate acknowledged before it failed, kept after the route back',count:rewound}]]);
   }
   record.writes.turnEvents=turnEvents;
  }
  failureSummaries.push({label,member:memberStages(record),faultAt:record.fault?Math.round(record.fault.at-record.from):null,landed:faultBoundary(routing),commit:record.commit?[Math.round(record.commit.from-record.from),Math.round(record.commit.reloaded-record.from)]:null,
   refused:[...(record.validated?.refused??[]),...(record.revalidated?.refused??[])],detected:record.detected?{why:record.detected.why,afterFault:Math.round(record.detected.at-(record.fault?.at??0))}:null,
   routedBack:record.recovery?.routed?[Math.round(record.recovery.routed.from-record.from),Math.round(record.recovery.routed.to-record.from)]:null,confirmed:record.recovery?.confirmed??null,gate:record.recovery?.addon??null,denied:record.denied,
   ack:record.ack?{drawnBy:record.ack.drawnBy,saved:record.ack.pressed.saved===record.ack.to,before:record.ack.before??null,acknowledged:record.ack.to,later:record.flight.stray?.aimed??null,readBack:record.ack.choiceAfter??null,choiceAfter:record.ack.choiceAfter===record.ack.to?'its own':'other',answers:record.ack.pressed.actions.map(action=>({status:action.status??null,error:action.error??null,identity:action.identity??null,notFound:action.notFound??null,to:action.request?log.filter(line=>line.request===action.request).map(line=>line.to):null}))}:null,
   stray:record.flight.stray?(()=>{
    const stray=record.flight.stray, actions=stray.actions??[], answered=actions.find(action=>typeof action.status==='number')??null;
    return {aimed:stray.aimed??null,pressedAt:stray.pressedAt??null,answeredAt:answered?.at??null,settledAt:stray.settledAt??null,drainedAt:record.recovery?.drainedAt??null,stoppedAt:record.recovery?.stoppedAt??null,
     actions:actions.map(action=>({status:action.status??null,error:action.error??null,request:action.request??null,notFound:action.notFound??null,at:action.at??null,complete:action.complete??null,whole:action.whole??null,bytes:action.bytes??null,recorded:action.recorded??null})),
     reads:(stray.reads??[]).filter(entry=>actions.some(action=>action.request&&entry.request===action.request))};
   })():null,
   held:record.held,flight:Object.fromEntries(Object.entries(record.flight).map(([what,found])=>[what,found?.status??(found?.actions?found.actions.map(action=>action.status):null)])),writes:record.writes?{lost:record.writes.lost,landed:record.writes.landed,answers:record.writes.answers,effects:record.writes.effects,turnEvents:record.writes.turnEvents}:null});
 }
 evidence.failures={from:failuresFrom,to:failuresTo,cases:failureSummaries};
 // The work every case had in flight: the held Turns and their events, the first one's live read (it ends with its
 // Turn, never before), and the queued job, each reaching its one owner once.
 const liveReads=liveReadsByTurn;
 const jobsDone=await Promise.all(jobFiles.map(async({file,label})=>({file,label,left:await counted(`select count(*) from public.plan_board_file_writes where file='${file}'`),stored:await counted(`select count(*) from storage.objects where bucket_id='plan-board' and name='${company}/${file}'`),callers:callersOf(log.filter(line=>line.uri.includes(file)&&line.method!=='GET'))})));
 observe('failures: the Turns, streams and a queued job in flight across every case, each with its one owner','oneOwner',[[
  ...await Promise.all(failureTurns.map(async(turn,index)=>({id:`a Turn held across the cases (${index+1})`,owner:'web',destinations:await destinationsOfPair(turn.pair),effects:await deliveredCount(turn.conversation,turn.word)}))),
  // Each live read is one effect when it carried its own Turn and ended with it, or was still open when the run closed
  // it; an error, or an end of nothing or of an unreachable Turn, is none.
  ...await Promise.all(failureTurns.map(async(turn,index)=>{ const read=liveReads[index]; const ended=read.lines.at(-1)?.kind??'none';
   return {id:`the live read of the Turn held across the cases (${index+1})`,owner:'web',destinations:await destinationsOfPair(turn.livePair),effects:read.error||['end:none','end:unreachable','unreadable'].includes(ended)?0:liveReadCarried(read,turn.sendKey)}; })),
  ...jobsDone.map(job=>({id:`a job queued as the candidate failed (${job.label})`,owner:'worker',destinations:job.callers,effects:job.left===0?job.stored:null}))]]);
 evidence.failures.liveReads=liveReads.map(read=>({status:read.status,lines:read.lines.length,ended:read.lines.at(-1)?.kind??'none',error:read.error,cutByRun:read.cutByRun}));
 evidence.failures.jobs=jobsDone.map(({label,left,stored,callers})=>({label,left,stored,callers}));
 observe('failures: the Plan board gate and the denied board through every case','accessUnchanged',[failureRecords.map(record=>({what:`private board, after the ${record.label} case`,before:deniedBefore,after:record.denied}))]);
 brokenFixture('no per-request failover, a dead candidate leaves pages unanswered','continuity',[evidence.journeys['signed-out page'],{from:noFailoverFrom,to:noFailoverTo},{cadence,blindLimit}]);
 // The same routing as a dead candidate's case just after its commit, judged by the routing check (#3652): its marked
 // reads around the kill, tried on the candidate with no backup, must make it fail.
 brokenFixture('no per-request failover, the marked reads tried on the dead candidate alone','failedCandidate',[{boundary:'immediately after commit',kind:'dead',
  fault:{at:noFailoverKilled,begun:noFailoverBegun},commit:{from:noFailoverCommit.from,reloaded:noFailoverCommit.reloaded,to:noFailoverCommit.to},
  recovery:{detected:null,routed:{from:noFailoverBack.from,to:noFailoverBack.to},confirmed:noFailoverBack.confirmed,addon:null,denied:null},visits:[],
  witness:{...failoverWitness(linesOfMarked(noFailoverWitnessed.pair),{after:noFailoverBegunWall,before:noFailoverBack.from+wallOffset}),sent:noFailoverWitnessed.sent}}]);
 brokenFixture('a write resent to A after the candidate failed','inFlight',[[inFlightOf('a write the paused candidate held, killed, with writes allowed again','POST',resentAnswer.status,linesOfPair(resentAnswer.pair),0)]]);
 // ---- The probes at the cadence asked (#3652) ----
 // Every window a journey's continuity is judged in, each named; the probe must have sampled each at the cadence.
 const cadenceWindows=[{name:'the baseline gate',...baselineGate},{name:'warm-up to recovery',from:window.from,to:evidence.phases.find(found=>found.name.startsWith('adverse')).at},{name:'an unready candidate and a broken pin',from:unreadyFrom,to:unreadyTo},...failureRecords.map(record=>({name:record.label,from:record.from,to:record.to}))];
 for(const [name,samples] of Object.entries(evidence.journeys)) observe(`cadence: ${name}, every window`,'probedAtCadence',[samples,cadenceWindows,{cadence}]);
 // Its broken twin: the member page's own samples of the first window, thinned to one every three times the cadence, as
 // a probe that fell behind would have sent them. It is made from the samples alone, never from how fast the page
 // answered: a page that answers inside the cadence keeps a one-at-a-time probe on time, so that is no broken probe here.
 const thinned=(/** @type {any[]} */ samples)=>samples.reduce((/** @type {any[]} */ kept,sample)=>{ const last=kept.at(-1); if(!last||sample.at-last.at>=3*cadence) kept.push(sample); return kept; },[]);
 brokenFixture('the member page probed at a third of the cadence','probedAtCadence',[thinned(evidence.journeys['member page'].filter(sample=>sample.at>=cadenceWindows[0].from&&sample.at<=cadenceWindows[0].to)),[cadenceWindows[0]],{cadence}]);

 // ---- Trigger to save (#3652) ----
 // Each write's rows as the Add-on's own tables keep them, read once now: how many, and when the first was written (its
 // own `made_at` or `at`, ms on the wall clock the run's machine shares with the database). Read failed: null.
 const savedRows=await (async()=>{
  /** @type {Map<string,{count:number,first:number}>} */ const found=new Map();
  let read=true;
  const quoted=(/** @type {string} */ field)=>[...new Set(writeLedger.map(write=>write.row[field]).filter(Boolean))].map(text=>`'${text}'`).join(',');
  const ask=async(/** @type {string} */ kind,/** @type {string} */ query)=>{ const out=await sql(query).catch(()=>null); if(out===null) { read=false; return; }
   for(const line of out.split('\n').filter(Boolean)) { const [key,count,first]=line.split('|'); found.set(`${kind}:${key}`,{count:Number(count),first:Number(first)}); } };
  const ms=(/** @type {string} */ column)=>`round((extract(epoch from min(${column}))*1000)::numeric,1)`;
  if(quoted('comment')) await ask('comment',`select body||'|'||count(*)||'|'||${ms('made_at')} from plan_board.comments where card_id='${card}' and body in (${quoted('comment')}) group by body`);
  if(quoted('described')) await ask('described',`select (after->>'description')||'|'||count(*)||'|'||${ms('at')} from plan_board.activity where card_id='${card}' and kind='card.described' and after->>'description' in (${quoted('described')}) group by after->>'description'`);
  if(writeLedger.some(write=>write.row.moved)) await ask('moved',`select (after->>'list')||':'||((after->>'position')::numeric)::float8||'|'||count(*)||'|'||${ms('at')} from plan_board.activity where card_id='${card}' and kind='card.moved' group by after->>'list',((after->>'position')::numeric)::float8`);
  return {found,read};
 })();
 const rowOf=(/** @type {any} */ write)=>savedRows.found.get(write.row.comment?`comment:${write.row.comment}`:write.row.described?`described:${write.row.described}`:`moved:${write.row.moved.list}:${write.row.moved.position}`);
 evidence.writes=writeLedger.map(write=>{ const row=rowOf(write);
  return {journey:write.journey,phase:write.phase,triggered:write.triggered,answered:write.answered,statuses:write.statuses,row:write.row,rows:row?row.count:savedRows.read?0:null,saved:row?Math.round((row.first-write.wall)*10)/10:null}; });
 observe('trigger to save: every write saved once, after its trigger','savedAfterTrigger',[evidence.writes]);
 // Its broken twin: the run's last comment timed by its first comment's row, a write matched to another's (as #3527's
 // held write was once matched to another connection); with fewer than two comments saved, nothing to tell.
 const savedComments=writeLedger.filter(write=>write.row.comment&&rowOf(write)?.count===1);
 const [firstComment,lastComment]=[savedComments[0],savedComments.at(-1)];
 brokenFixture('a write timed by another write\'s row','savedAfterTrigger',[savedComments.length>=2?[evidence.writes[writeLedger.indexOf(firstComment)],{...evidence.writes[writeLedger.indexOf(lastComment)],saved:Math.round((/** @type {any} */ (rowOf(firstComment)).first-lastComment.wall)*10)/10}]:[]]);
 observe('identities: revision, both apps\' images and builds, the pinned Add-on, Engine, worker and gateway','identitiesRecorded',[evidence.identities]);
 observe('the run reached its end','ranToEnd',[true]);
} catch(error) {
 evidence.errors.push({at:now(),error:redacted(String(/** @type {Error} */ (error)?.stack??error)).slice(0,2000)});
 console.error(error);
} finally {
 for(const one of probes) await one.stop().catch(()=>null);
 await sampler?.stop().catch(()=>null);
 // Leave the install as it was given: A serving everything with its own routing, no candidate, model or sink.
 writeFileSync(nginxConf,servedConf);
 if(gateway) await inside(gateway,['nginx','-s','reload']).catch(()=>null);
 if(gateway) await docker('POST',`/containers/${gateway}/unpause`).catch(()=>null);
 for(const name of made) await docker('DELETE',`/containers/${name}?force=true`).catch(()=>null);
 await browser.close();
 // The driver's clock read again at the end: the placement is judged with both readings (scripts/pair-placement.mjs).
 if(driver) { if(evidence.placement?.clock) evidence.placement.clock.end=await driver.measureClock().catch(()=>null); driver.close(); }
 observe('placement: the browser and probes on another host than the install','separatePlacement',[evidence.placement??{install:null,driver:null,clock:null}]);
 // The journeys' samples stay whole in the file; the console gets their counts.
 save();
 console.log(JSON.stringify({overall:evidence.overall,errors:evidence.errors.length,verdicts:Object.fromEntries(Object.entries(evidence.verdicts).map(([name,judged])=>[name,`${judged.verdict}: ${judged.reason}`]))},null,1));
}
process.exit(evidence.errors.length?1:0);
