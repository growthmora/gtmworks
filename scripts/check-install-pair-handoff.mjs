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
//   APP_ORIGIN, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ENGINE_KEY, PAIR_CANDIDATE_IMAGE,
//   PAIR_EVIDENCE (pair-handoff-evidence.json), PAIR_PROBE_MS (100), PAIR_SEED (3502), PAIR_HOLD_SECONDS (75),
//   PAIR_BLIND_LIMIT_MS (1000)
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright';
import { compareBuilds, identityFrom } from './pair-build-identity.mjs';
import { judgeAgain, overall } from './pair-handoff-verdict.mjs';

const origin=process.env.APP_ORIGIN||'http://127.0.0.1:3000';
const anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, service=process.env.SUPABASE_SERVICE_ROLE_KEY, engineKey=process.env.ENGINE_KEY;
const candidateImage=process.env.PAIR_CANDIDATE_IMAGE;
const evidencePath=process.env.PAIR_EVIDENCE||'pair-handoff-evidence.json';
const cadence=Number(process.env.PAIR_PROBE_MS||100);
const seed=Number(process.env.PAIR_SEED||3502);
assert.ok(anon&&service&&engineKey&&candidateImage,'the two keys, ENGINE_KEY and PAIR_CANDIDATE_IMAGE are set');
const project='gtmworks-install', engineName='gtmworks-engine-first', candidateName='gtmworks-pair-candidate', modelName='gtmworks-pair-model';
const nginxConf='scripts/install-nginx.conf';
// The fake model holds each Turn's answer this long, so a Turn is still working through warm-up and the switch.
const holdSeconds=Number(process.env.PAIR_HOLD_SECONDS||75);
const blindLimit=Number(process.env.PAIR_BLIND_LIMIT_MS||1000);

// One seeded stream of numbers (mulberry32) for every choice the run makes, so a replay with the same seed makes the same.
const random=(state=>()=>{ state|=0; state=state+0x6d2b79f5|0; let t=Math.imul(state^state>>>15,1|state); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; })(seed);
const token=(/** @type {string} */ prefix)=>`${prefix}-${seed}-${Math.floor(random()*1e9).toString(36)}`;
const started=performance.now();
const now=()=>Math.round((performance.now()-started)*10)/10;
const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));

/** @type {any} */
const evidence={issue:3502,seed,cadenceMs:cadence,blindLimitMs:blindLimit,holdSeconds,origin,phases:[],identities:{},journeys:{},observations:{},notes:[],errors:[]};
const phase=(/** @type {string} */ name)=>{ evidence.phases.push({name,at:now()}); console.log(`[${(now()/1000).toFixed(1)}s] ${name}`); };
const note=(/** @type {string} */ text)=>{ evidence.notes.push({at:now(),text}); console.log(`[${(now()/1000).toFixed(1)}s]   ${text}`); };
/** One invariant's observations and the check that judges them. */
const observe=(/** @type {string} */ name,/** @type {string} */ check,/** @type {any[]} */ args)=>{ evidence.observations[name]={check,args}; };
/** A deliberately broken fixture: the same check, which must judge it a failure (scripts/pair-handoff-verdict.mjs caught). */
const brokenFixture=(/** @type {string} */ name,/** @type {string} */ check,/** @type {any[]} */ args)=>{ evidence.observations[`broken fixture: ${name}`]={check,args,expect:'fail'}; };
const save=()=>{ evidence.verdicts=judgeAgain(evidence); evidence.overall=overall(evidence.verdicts); writeFileSync(evidencePath,`${JSON.stringify(evidence,null,1)}\n`); };

// ---- Docker, through the Engine API on the machine's socket --------------------------------------------------------
/** @returns {Promise<any>} */
function docker(method,path,body,{raw=false,timeout=120000}={}) {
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
/** A container's TCP connections, read from its own /proc/net/tcp and tcp6: established and opening ones, with each end. */
async function connectionsOf(container) {
 const read=await inside(container,['sh','-c','cat /proc/net/tcp; cat /proc/net/tcp6 2>/dev/null; true'],{timeout:10000});
 if(read.code!==0) return null;
 const ipv4=(/** @type {string} */ hex)=>hex.match(/../g).reverse().map(part=>parseInt(part,16)).join('.');
 const address=(/** @type {string} */ value)=>{
  const [ip,port]=value.split(':');
  const plain=ip.length===8?ipv4(ip):ip.startsWith('0000000000000000FFFF0000')?ipv4(ip.slice(24)):ip;
  return {ip:plain,port:parseInt(port,16)};
 };
 return read.out.split('\n').map(line=>line.trim().split(/\s+/)).filter(parts=>/^\d+:$/.test(parts[0]??'')&&['01','02'].includes(parts[3]))
  .map(parts=>({local:address(parts[1]),remote:address(parts[2]),state:parts[3]==='01'?'established':'opening'}));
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
async function call(method,path,cookie,body,{timeout=20000}={}) {
 const answer=await fetch(`${origin}${path}`,{method,redirect:'manual',signal:AbortSignal.timeout(timeout),headers:{...(cookie?{cookie}:{}),origin,...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const text=await answer.text();
 let parsed=text; try { parsed=text?JSON.parse(text):null; } catch { /* a page */ }
 return {status:answer.status,body:parsed,text,headers:answer.headers};
}

/** A request written by hand on its own connection through the gateway, for what fetch cannot do: its body sent in two
 * halves with `between` run in the gap (a late answer), or the connection dropped `dropAfter` ms after it was sent, its
 * answer never read (a lost acknowledgement). Resolves with the answer's status line, or `dropped`. */
function handWritten(method,path,cookie,body,{between=null,dropAfter=null}={}) {
 const url=new URL(origin);
 const payload=Buffer.from(JSON.stringify(body));
 return new Promise((resolve,reject)=>{
  const socket=connect(Number(url.port||80),url.hostname==='localhost'?'127.0.0.1':url.hostname);
  let answer='';
  socket.on('data',chunk=>{ answer+=chunk.toString('latin1'); });
  socket.on('error',reject);
  socket.on('close',()=>resolve(dropAfter!==null?'dropped':answer.split('\r\n')[0]));
  socket.on('connect',async()=>{
   socket.write(`${method} ${path} HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${origin}\r\nCookie: ${cookie}\r\nContent-Type: application/json\r\nContent-Length: ${payload.length}\r\nConnection: close\r\n\r\n`);
   const half=Math.floor(payload.length/2);
   socket.write(payload.subarray(0,half));
   if(between) await between();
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
/** The generation a page or RSC answer names by its build id (`"b":"<id>"`), `mixed` when it names both, null when none. */
const generationOf=(/** @type {string} */ text)=>{
 const a=Boolean(builds.A&&text.includes(builds.A)), b=Boolean(builds.B&&text.includes(builds.B));
 return a&&b?'mixed':a?'A':b?'B':null;
};
/** The generation a static file belongs to: the one build that has it, or null when both have it. */
const staticOf=(/** @type {string} */ path)=>{ const a=statics.A.has(path), b=statics.B.has(path); return a&&!b?'A':b&&!a?'B':null; };
/** A running container's build identity (scripts/pair-build-identity.mjs), read from its own `.next` folder. */
async function buildOf(container) {
 const read=async(/** @type {string[]} */ cmd)=>(await inside(container,cmd,{timeout:30000})).out;
 const files=(await read(['find','/app/.next/static','-type','f'])).split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>line.replace('/app/.next/static/',''));
 return identityFrom(await read(['cat','/app/.next/BUILD_ID']),await read(['cat','/app/.next/server/server-reference-manifest.json']),files);
}

// ---- Probes ---------------------------------------------------------------------------------------------------------
/** A journey probed one request at a time every `cadence` ms until stopped, each sample on the run's monotonic clock. */
function probe(name,ask) {
 const samples=[]; evidence.journeys[name]=samples;
 let running=true;
 const loop=(async()=>{
  while(running) {
   const at=now();
   try { samples.push({at,...await ask(),end:now()}); }
   catch(error) { const message=String(/** @type {Error} */ (error)?.cause?.code??/** @type {Error} */ (error)?.message??error); samples.push({at,end:now(),ok:false,error:message.slice(0,120),closed:/RESET|SOCKET|closed|terminated/i.test(message)}); }
   const wait=cadence-(now()-at);
   if(wait>0) await sleep(wait);
  }
 })();
 return {samples,stop:async()=>{ running=false; await loop; }};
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

// ---- The gateway's routing ------------------------------------------------------------------------------------------
const servedConf=readFileSync(nginxConf,'utf8');
/** The gateway's file with the page parts routed to `to` and the owner's parts left on A's web container. Page parts:
 * every location the web server serves that opens no Engine socket and holds no stream (`location /`, the Add-on's
 * gate). Owner parts stay: the Screen and board streams, the Conversation's live read, the Hermes dashboard. A
 * `mixed` routing (a broken fixture) sends only /_next/static to `staticTo`. */
function routedConf(to,{staticTo=null,deadAddon=false,failover=false}={}) {
 // With failover, a page part goes to B with A as its backup: a request B refuses or drops before answering is sent to
 // A, as nginx retries an idempotent request on the next server (its default proxy_next_upstream error and timeout).
 let conf=failover?`upstream pair_page { server ${to}:3000 max_fails=1 fail_timeout=30s; server web:3000 backup; }\n${servedConf}`:servedConf;
 conf=conf.replace('location / { set $web web:3000; proxy_pass http://$web; }',failover?'location / { proxy_pass http://pair_page; }':`location / { set $web ${to}:3000; proxy_pass http://$web; }`);
 conf=conf.replace(/location ~ \^\/c\/\[a-z0-9-\]\+\/\(hermes\|plan\/addon\)\(\/\|\$\) \{\n        set \$web web:3000;/,
  `location ~ ^/c/[a-z0-9-]+/plan/addon(/|$) {\n        set $web ${deadAddon?'127.0.0.1:9':`${to}:3000`};`);
 // The Hermes dashboard keeps its own block on A, with the same headers.
 const hermes=servedConf.match(/    location ~ \^\/c\/\[a-z0-9-\]\+\/\(hermes\|plan\/addon\)\(\/\|\$\) \{[\s\S]*?\n    \}\n/)?.[0];
 if(hermes) conf=conf.replace('    # The Conversation\'s live read',`${hermes.replace('(hermes|plan/addon)','hermes')}    # The Conversation's live read`);
 if(staticTo) conf=conf.replace('    location / {',`    location /_next/static/ { set $web ${staticTo}:3000; proxy_pass http://$web; }\n    location / {`);
 return conf;
}
let gateway='';
/** Each routing's own window: from its write to its reload's end, a request may meet either side. */
const routings=[];
/** Write the gateway's file in place (the container holds it by a bind mount of this file) and reload nginx, which keeps
 * every open connection on its old workers. Returns when the reload is done, on the monotonic clock. */
async function route(conf,why,identities=null) {
 const from=now();
 writeFileSync(nginxConf,conf);
 const tested=await inside(gateway,['nginx','-t']);
 assert.equal(tested.code,0,`the gateway accepts the routing for ${why}: ${tested.out.slice(0,300)}`);
 const reloaded=await inside(gateway,['nginx','-s','reload']);
 assert.equal(reloaded.code,0,`the gateway reloads for ${why}`);
 // A reload is asynchronous: the new workers take new connections once the old ones are told to stop. At least 300 ms,
 // and for a routing to one generation, until three fresh visits in a row are served by it (at most 10 s), so the
 // window in which either side may answer ends only once the gateway has switched.
 await sleep(300);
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
 const at=now(); routings.push({from,to:at,why,identities,confirmed}); note(`gateway routed: ${why}${confirmed===false?' (not confirmed within 10 s)':''}`); return at;
}

// ---- Run ------------------------------------------------------------------------------------------------------------
const browser=await chromium.launch();
/** @type {any[]} */ const probes=[];
let candidate=null, model=null;
// Recorded first and set true only after the last observation, so a run an error cuts short is never judged go.
observe('the run reached its end','ranToEnd',[false]);
try {
 phase('setup: the people, the Plan board and the Engine model (first setup, once)');
 gateway=await serviceOf('gateway');
 const webA=await serviceOf('web'), worker=await serviceOf('worker'), addon=await serviceOf('plan-board'), db=await serviceOf('db');
 const engine=(await inspect(engineName))?.Id??null;
 assert.ok(gateway&&webA&&worker&&addon&&db&&engine,'the install runs its gateway, web, worker, Plan board Add-on, database and first Engine');
 const owners=async()=>({gateway:await ownerOf(gateway),web:await ownerOf(webA),worker:await ownerOf(worker),addon:await ownerOf(addon),engine:await ownerOf(engine),db:await ownerOf(db)});
 const ownersBefore=await owners();
 const workerCount=async()=>(await docker('GET','/containers/json')).filter(found=>String(found.Command).includes('worker/index.mjs')).length;
 const asSuperuser=async(/** @type {string} */ query)=>{ const done=await inside(db,['psql','-X','-h','/var/run/postgresql','-U','supabase_admin','-d','postgres','-At','-c',query]); assert.equal(done.code,0,`database write: ${done.out.slice(0,200)}`); return done.out.trim(); };
 const sql=async(/** @type {string} */ query)=>{ const done=await inside(db,['psql','-X','-U','postgres','-d','postgres','-At','-c',query]); assert.equal(done.code,0,`database read: ${done.out.slice(0,200)}`); return done.out.trim(); };
 const dbAudit=async()=>({roles:await sql("select md5(string_agg(rolname||':'||rolsuper||rolcanlogin||rolcreaterole||coalesce(rolpassword,''),',' order by rolname)) from pg_authid"),
  migrations:await sql('select count(*)||\':\'||max(name) from gtmworks_install.schema_migrations'),
  addonMigrations:await sql("select coalesce((select count(*)::text from plan_board.migrations),'none')").catch(()=>'unread'),
  grants:await sql("select md5(string_agg(grantee||privilege_type||table_schema||table_name,',' order by grantee,table_schema,table_name,privilege_type)) from information_schema.role_table_grants")});
 const auditBefore=await dbAudit();
 evidence.identities.A={image:await imageOf(webA)};
 evidence.identities.addon={image:await imageOf(addon)};
 const a=await buildOf(webA);
 builds.A=a.buildId; statics.A=new Set(a.statics);
 evidence.identities.A={...evidence.identities.A,build:a.buildId,actions:a.actions.length,actionKeyHash:a.actionKeyHash,statics:a.statics.length};
 const runningAddon=evidence.identities.addon.image;

 const admin=await sessionOf('proxy-owner@example.com','proxy-owner-password');
 const [{company,companies:{slug}}]=await json(`/rest/v1/members?select=company:company_id,companies(slug)&person_id=eq.${admin.person}&role=eq.owner&removed_at=is.null&limit=1`,{headers:asService});
 const memberEmail=`pair-member-${randomBytes(4).toString('hex')}@example.com`, memberSecret=`pair-member-${randomBytes(6).toString('hex')}`;
 const madeMember=await json('/auth/v1/admin/users',{method:'POST',headers:asService,body:JSON.stringify({email:memberEmail,password:memberSecret,email_confirm:true})});
 await json('/rest/v1/people',{method:'POST',headers:{...asService,Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({id:madeMember.id,name:'Pair member'})});
 await json('/rest/v1/members',{method:'POST',headers:asService,body:JSON.stringify({company_id:company,person_id:madeMember.id,role:'contributor'})});
 const member=await sessionOf(memberEmail,memberSecret);
 const addonPath=`/c/${slug}/plan/addon`;
 const made=async(what,answer,status=201)=>{ assert.equal(answer.status,status,`${what}: HTTP ${answer.status} ${answer.text.slice(0,200)}`); return answer.body; };
 const board=(await made('the pair board',await call('POST',`${addonPath}/api/boards`,admin.cookie,{name:'Pair proof board'}))).id;
 const lists={};
 for(const name of ['Ideas','Doing','Done']) lists[name]=(await made(`list ${name}`,await call('POST',`${addonPath}/api/boards/${board}/lists`,admin.cookie,{name}))).id;
 const card=(await made('the handoff card',await call('POST',`${addonPath}/api/lists/${lists.Ideas}/cards`,admin.cookie,{name:'Handoff card',at:'end'}))).id;
 // The Member is known to the Add-on once they open it through the gate, and is then added to the board, as a person's
 // own Administrator adds them.
 assert.equal((await call('GET',`${addonPath}/api/me`,member.cookie)).status,200,'the Member opens the Plan board');
 await made('the Member on the board',await call('POST',`${addonPath}/api/boards/${board}/members`,admin.cookie,{person:member.person,role:'member'}));
 const denied=(await made('the private board',await call('POST',`${addonPath}/api/boards`,admin.cookie,{name:'Pair private board',visibility:'private'}))).id;
 const deniedRead=async()=>(await call('GET',`${addonPath}/api/boards/${denied}`,member.cookie)).status;
 const deniedBefore=await deniedRead();
 note(`fixtures: Company ${slug}, Member contributor, board ${board.slice(0,8)} with three lists and one card, private board ${denied.slice(0,8)} the Member is refused (HTTP ${deniedBefore})`);

 // The fake model, on every network the Engine is on, and the Company's profile pointed at it.
 const engineNetworks=Object.keys((await inspect(engine)).NetworkSettings.Networks);
 await docker('DELETE',`/containers/${modelName}?force=true`).catch(()=>null);
 const nodeImage=(await inspect(webA)).Config.Image;
 model=(await docker('POST',`/containers/create?name=${modelName}`,{Image:nodeImage,User:'node',Entrypoint:['node','-e',modelServer],Cmd:[],Env:[`HOLD=${holdSeconds}`],HostConfig:{NetworkMode:engineNetworks[0]}})).Id;
 for(const network of engineNetworks.slice(1)) await docker('POST',`/networks/${network}/connect`,{Container:model});
 await docker('POST',`/containers/${model}/start`);
 const profile=(await json(`/rest/v1/hermes_agents?select=id,profile,is_default&company_id=eq.${company}`,{headers:{apikey:anon,Authorization:`Bearer ${admin.session.access_token}`}})).find(found=>found.is_default);
 assert.ok(profile,'the Company has its main Agent');
 const pointed=await inside(webA,['node','-e',`fetch('http://${engineName}:9119/api/config?profile=${profile.profile}',{method:'PUT',headers:{Authorization:'Bearer '+process.env.ENGINE_KEY,'Content-Type':'application/json'},body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:'http://${modelName}:8080/v1',api_key:'fake-model-key',context_length:128000}}})}).then(r=>{console.log(r.status);process.exit(r.ok?0:1)},()=>process.exit(1))`],{env:[`ENGINE_KEY=${engineKey}`]});
 assert.equal(pointed.code,0,`the Company's profile points at the run's model: ${pointed.out.slice(0,120)}`);

 /** A Turn started by a person's send through the gateway, which holds it on whichever web process took the send. */
 const conversationTurn=async(cookie,word,{sendKey=randomUUID(),conversation=randomUUID()}={})=>{
  const answer=await call('POST','/api/conversations',cookie,{company,conversation,sendKey,message:`Hold this Turn and answer with ${word}.`,agent:profile.id},{timeout:60000});
  return {status:answer.status,conversation,sendKey,state:answer.body&&typeof answer.body==='object'?Object.keys(answer.body).join(','):String(answer.text).slice(0,80)};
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

 // ---- Probes, continuous from here to the end: warm-up, switch, recovery, adverse cases ----
 phase('baseline: A alone, no update');
 const visitProbe=(cookie,path)=>async()=>{ const answer=await call('GET',path,cookie,undefined,{timeout:10000}); return {ok:answer.status===200&&generationOf(answer.text)!==null,status:answer.status,identity:generationOf(answer.text)}; };
 probes.push(probe('signed-out page',visitProbe('','/sign-in')));
 probes.push(probe('member page',visitProbe(member.cookie,`/c/${slug}/home`)));
 probes.push(probe('Add-on API',async()=>{ const answer=await call('GET',`${addonPath}/api/me`,member.cookie,undefined,{timeout:10000}); return {ok:answer.status===200&&answer.body?.role==='contributor',status:answer.status}; }));
 probes.push(probe('health',async()=>{ const answer=await call('GET','/api/health','',undefined,{timeout:10000}); return {ok:answer.status===200,status:answer.status}; }));

 // A live board stream through the gate, opened on A before anything changes and kept open to the end: every move the
 // run makes must reach it once and in order, whichever generation took the move.
 const liveOf=(path,cookie)=>new Promise(resolve=>{
  const url=new URL(path,origin);
  const asked=httpRequest(url,{headers:{Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':randomBytes(16).toString('base64'),origin:url.origin,cookie}});
  asked.setTimeout(15000,()=>{ asked.destroy(); resolve({status:'timed out'}); });
  asked.on('upgrade',(_answer,socket,early)=>{ asked.setTimeout(0); const live={status:101,socket,text:early.toString('latin1'),closedAt:null}; socket.on('data',data=>{ live.text+=data.toString('latin1'); }); socket.on('close',()=>{ live.closedAt=now(); }); socket.on('error',()=>{}); resolve(live); });
  asked.on('response',answer=>{ answer.resume(); resolve({status:answer.statusCode}); });
  asked.on('error',error=>resolve({status:error.message}));
  asked.end();
 });
 const boardLive=await liveOf(`${addonPath}/live?board=${board}`,member.cookie);
 assert.equal(boardLive.status,101,`the Member's board stream opens: ${boardLive.status}`);
 /** The activity ids of the changes a board stream carried, in the order it carried them. */
 const framesOf=live=>[...String(live.text??'').matchAll(/"kind":"change","id":"?([^,"}]+)/g)].map(found=>found[1]);
 /** A card move to another list; the board stream must carry its activity entry once. */
 const move=async(cookie,to,position)=>{
  const answer=await call('PATCH',`${addonPath}/api/cards/${card}`,cookie,{list:lists[to],position});
  return {status:answer.status,to};
 };
 const activityOf=async()=>{ const read=await call('GET',`${addonPath}/api/boards/${board}/activity`,admin.cookie); return Array.isArray(read.body)?read.body:null; };

 // The old tabs: the Administrator on Settings' account choices (a Server Action and a lazily loaded stylesheet), and on the
 // Company home (an in-app move). Each sets a marker a reload would lose.
 const contextOf=async(who)=>{ const context=await browser.newContext({baseURL:origin}); await context.addCookies([{name:cookieName,value:who.cookie.slice(cookieName.length+1),url:origin}]); return context; };
 const adminContext=await contextOf(admin);
 const responses=new Map();
 const watch=(page,label)=>{ const seen=[]; responses.set(label,seen); page.on('response',response=>{ const path=new URL(response.url()).pathname; if(path.startsWith('/_next/static/')) seen.push({at:now(),path,status:response.status(),identity:staticOf(path)}); }); page.on('framenavigated',frame=>{ if(frame===page.mainFrame()) seen.push({at:now(),navigated:frame.url()}); }); return seen; };
 const themeOf=async()=>(await json(`/rest/v1/people?select=theme&id=eq.${admin.person}`,{headers:asService}))[0]?.theme??null;
 const oldTab=await adminContext.newPage(); watch(oldTab,'old tab');
 await oldTab.goto(`/c/${slug}/settings?section=account`,{waitUntil:'networkidle'});
 const oldMarker=token('tab');
 await oldTab.evaluate(marker=>{ /** @type {any} */ (window).pairMarker=marker; },oldMarker);
 const oldIdentity=generationOf(await oldTab.content());
 const oldTheme=await themeOf();
 note(`old tab opened on Settings at generation ${oldIdentity}`);
 const homeTab=await adminContext.newPage(); watch(homeTab,'home tab');
 await homeTab.goto(`/c/${slug}/home`,{waitUntil:'networkidle'});
 const homeMarker=token('tab');
 await homeTab.evaluate(marker=>{ /** @type {any} */ (window).pairMarker=marker; },homeMarker);
 const markerOf=async page=>page.evaluate(()=>/** @type {any} */ (window).pairMarker??'').catch(()=>null);
 /** A theme pressed in the old tab: the Server Action of the build that drew the tab, answered by whoever the gateway routes to. */
 const pressTheme=async(page,theme)=>{
  const actions=[];
  const listen=response=>{ if(response.request().method()==='POST'&&response.request().headers()['next-action']) actions.push({status:response.status(),action:response.request().headers()['next-action'].slice(0,8),notFound:response.headers()['x-nextjs-action-not-found']??null}); };
  page.on('response',listen);
  await page.locator(`#ac-th-${theme}`).click({timeout:10000}).catch(error=>actions.push({error:String(error.message).slice(0,120)}));
  await sleep(2500);
  page.off('response',listen);
  return {actions,saved:await themeOf()};
 };

 // Baseline journeys on A: the controls each later journey is compared with.
 const themes=['light','dark','device'];
 const firstTheme=themes.find(theme=>theme!==oldTheme), secondTheme=themes.find(theme=>theme!==firstTheme&&theme!==oldTheme);
 const baselineTheme=await pressTheme(oldTab,firstTheme);
 note(`baseline Server Action from the old tab: ${JSON.stringify(baselineTheme.actions)}; theme read back ${baselineTheme.saved}`);
 const baselineMove=await move(member.cookie,'Doing',1000);
 const baselineComment=token('comment');
 const baselineCommented=await call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:baselineComment});
 note(`baseline move ${baselineMove.status}, comment ${baselineCommented.status}`);
 // A lost acknowledgement and a retry, on A alone: the comment's answer is cut off before it is read, and the person
 // sends the same comment again, as a page with no answer would.
 const lostAck=token('comment');
 // The whole request is sent and the connection is dropped 1.5 s later, its answer unread: the Add-on has committed it.
 const lostAnswer=await handWritten('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:lostAck},{dropAfter:1500});
 const retried=await call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:lostAck});
 note(`a comment whose answer was lost (${lostAnswer}), sent again: ${retried.status}`);
 // The baseline Agent event: one Turn answered on A with no switch, its answer counted in the Engine's own session.
 const baselineWord=token('pair-event');
 const baselineTurn=await conversationTurn(admin.cookie,baselineWord);
 note(`baseline Turn ${baselineTurn.status} ${baselineTurn.state}`);
 await sleep(4000);

 // ---- Warm-up: the candidate B beside A, private, with no traffic ----
 phase('warm-up: candidate B started privately (the recurring switch begins)');
 const heldWord=token('pair-event');
 const heldTurn=await conversationTurn(admin.cookie,heldWord);
 note(`held Turn started on A before B exists: ${heldTurn.status} ${heldTurn.state}`);
 const connectionsBefore={web:await connectionsOf(webA)};
 const book=await addressBook();
 const engineAddresses=[...book].filter(([,name])=>name===engineName).map(([ip])=>ip);
 const toEngine=list=>list?list.filter(found=>engineAddresses.includes(found.remote.ip)):null;
 note(`A holds ${toEngine(connectionsBefore.web)?.length??'(unread)'} connections to the Engine before B starts`);
 const aInspect=await inspect(webA);
 const webNetworks=Object.keys(aInspect.NetworkSettings.Networks);
 await docker('DELETE',`/containers/${candidateName}?force=true`).catch(()=>null);
 const warmStart=now();
 candidate=(await docker('POST',`/containers/create?name=${candidateName}`,{Image:candidateImage,Env:aInspect.Config.Env,Cmd:aInspect.Config.Cmd,Entrypoint:aInspect.Config.Entrypoint,Healthcheck:aInspect.Config.Healthcheck,Labels:{'gtmworks.pair-proof':'candidate'},HostConfig:{NetworkMode:webNetworks[0]}})).Id;
 for(const network of webNetworks.slice(1)) await docker('POST',`/networks/${network}/connect`,{Container:candidate});
 await docker('POST',`/containers/${candidate}/start`);
 // The candidate's connections, sampled every 250 ms while it warms with no traffic routed to it, until 20 s after it
 // is ready (the start-up sweep of Turns tries again 15 s after its first try).
 const candidateSeen=[]; let samplesTaken=0, ready=null;
 const book2=await addressBook();
 const candidateIp=Object.values((await inspect(candidate)).NetworkSettings.Networks).map(network=>network.IPAddress);
 const gatewayIps=[...book2].filter(([,name])=>name==='gateway').map(([ip])=>ip);
 while(now()-warmStart<120000) {
  const list=await connectionsOf(candidate).catch(()=>null);
  if(list) {
   samplesTaken++;
   for(const found of list) {
    const inbound=found.local.port===3000;
    const peer=book2.get(found.remote.ip)??found.remote.ip;
    if(inbound&&gatewayIps.includes(found.remote.ip)) continue;
    if(candidateIp.includes(found.remote.ip)||found.remote.ip==='127.0.0.1'||found.remote.ip==='::1') continue;
    const key=`${inbound?'in':'out'} ${peer}:${inbound?found.local.port:found.remote.port}`;
    if(!candidateSeen.some(seen=>seen.key===key)) candidateSeen.push({key,remote:`${peer}:${inbound?'in':found.remote.port}`,purpose:peer===engineName?'Engine socket':peer==='plan-board'?'Add-on':peer==='db'?'database':peer==='gateway'?'database API through the gateway':'other',firstAt:now()});
   }
  }
  if(!ready) {
   const health=(await inspect(candidate))?.State?.Health?.Status;
   if(health==='healthy') { ready=now(); note(`candidate healthy ${Math.round(ready-warmStart)} ms after start`); }
  }
  if(ready&&now()-ready>20000) break;
  await sleep(250);
 }
 assert.ok(ready,'the candidate became healthy within two minutes');
 const b=await buildOf(candidate);
 builds.B=b.buildId; statics.B=new Set(b.statics);
 const compared=compareBuilds(a,b);
 evidence.identities.B={image:await imageOf(candidate),build:b.buildId,actions:b.actions.length,actionKeyHash:b.actionKeyHash,statics:b.statics.length,compared,sharedActions:compared.actions.shared,aStaticsMissingInB:compared.statics.onlyA};
 // What runs in the candidate: its processes' command lines, so no worker, job or timer loop of its own goes unseen.
 const candidateProcesses=(await inside(candidate,['sh','-c','for f in /proc/[0-9]*/cmdline; do tr "\\0" " " < "$f"; echo; done 2>/dev/null'])).out.split('\n').map(line=>line.trim()).filter(Boolean);
 evidence.identities.candidateProcesses=candidateProcesses;
 note(`candidate's processes: ${candidateProcesses.join(' | ').slice(0,200)}`);
 const candidateLog=(await docker('GET',`/containers/${candidate}/logs?stdout=true&stderr=true&tail=40`,undefined,{raw:true})).replace(/[^\x20-\x7e\n]/g,'').split('\n').map(line=>line.trim()).filter(line=>line&&!/key|token|secret|password/i.test(line)).map(line=>line.slice(0,160));
 evidence.identities.B.log=candidateLog;
 note(`candidate B: build ${b.buildId}, ${evidence.identities.B.sharedActions} of ${a.actions.length} Server Action ids shared with A, ${evidence.identities.B.aStaticsMissingInB} of A's static files missing in B`);
 note(`candidate's own connections while warming with no traffic: ${candidateSeen.map(seen=>`${seen.remote} (${seen.purpose})`).join(', ')||'none'}`);
 observe('candidate warms with no side effects','noCandidateEffects',[candidateSeen,samplesTaken]);
 // The private, authenticated proof of B's own usability, inside its container: a signed-in page names B's build.
 const privateVisit=await inside(candidate,['node','-e',`fetch('http://127.0.0.1:3000/c/${slug}/home',{headers:{cookie:process.env.PAIR_COOKIE}}).then(async r=>{const t=await r.text(); console.log(r.status+' '+(t.includes(${JSON.stringify(b.buildId)})?'B':'?'));})`],{env:[`PAIR_COOKIE=${admin.cookie}`]});
 note(`candidate's private signed-in visit: ${privateVisit.out.trim()}`);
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
 /** One attempt to route page parts to a candidate through the gate; `beforeCommit` runs once the gate is passed and
  * before the gateway's commit (a failure around the commit). Returns whether it routed. */
 const attemptSwitch=async(what,expected,container,pair,conf,{identities=null,beforeCommit=null}={})=>{
  const refused=await gate(container,pair);
  if(!refused.length&&beforeCommit) await beforeCommit();
  const routed=!refused.length;
  if(routed) await route(conf,what,identities); else note(`gateway refused: ${what} (${refused.join(', ')})`);
  gateAttempts.push({what,expected,routed,refused});
  return routed;
 };
 /** A description saved as a person's page saves it: the text it opened named with the new one. */
 const saveDescription=async(cookie,description)=>{
  const opened=(await call('GET',`${addonPath}/api/cards/${card}`,cookie)).body?.description??'';
  return call('PATCH',`${addonPath}/api/cards/${card}`,cookie,{description,opened});
 };
 const descriptionNow=async()=>(await call('GET',`${addonPath}/api/cards/${card}`,member.cookie)).body?.description??null;
 /** A page still being answered when the candidate is killed: its result, or how it failed. */
 const pageInFlight=()=>call('GET',`/c/${slug}/home`,member.cookie,undefined,{timeout:20000}).then(answer=>({status:answer.status}),error=>({status:'failed',error:String(error?.cause?.code??error?.message).slice(0,80)}));
 const startHealthy=async(container)=>{ await docker('POST',`/containers/${container}/start`); for(let left=240;left>0;left--) { if((await inspect(container))?.State?.Health?.Status==='healthy') return true; await sleep(500); } return false; };
 const pairB={build:b.buildId,addon:runningAddon};
 /** How many times a text is in a read answer (a card's history). */
 const countIn=(text,haystack)=>JSON.stringify(haystack??'').split(text).length-1;

 // ---- The switch: page parts to B, owner parts stay on A ----
 phase('switch: page parts routed to B; owner parts (streams, Turns, Screen, dashboard) stay on A');
 // A late answer: a comment whose request is half sent on A's routing and finished after the switch's commit.
 const lateComment=token('comment');
 let committed=0;
 const lateStatus=await handWritten('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:lateComment},{between:async()=>{ await attemptSwitch('page parts to B','accepted',candidate,pairB,routedConf(candidateName),{identities:['B']}); committed=now(); }});
 note(`a comment half sent before the switch and finished after it (the switch committed at ${committed} ms): ${lateStatus}`);
 // New visits after the commit: a new tab, then the old tab's own requests.
 const memberContext=await contextOf(member);
 const newTab=await memberContext.newPage(); const newSeen=watch(newTab,'new tab');
 await newTab.goto(`/c/${slug}/home`,{waitUntil:'networkidle'});
 const newVisit={at:now(),identity:generationOf(await newTab.content()),assets:newSeen.filter(seen=>seen.path).map(seen=>({identity:seen.identity,status:seen.status}))};
 // The old tab's lazily loaded files: every static file of A's build it has not loaded yet, fetched from inside it.
 const oldLazy=await oldTab.evaluate(async files=>{ const out=[]; for(const file of files) { try { const answer=await fetch(file,{cache:'no-store'}); out.push({file,status:answer.status}); } catch(error) { out.push({file,status:String(error)}); } } return out; },a.statics);
 const oldLazyMissing=oldLazy.filter(found=>found.status!==200);
 note(`old tab's static files of A after the switch: ${oldLazy.length-oldLazyMissing.length} answered, ${oldLazyMissing.length} missing (${oldLazyMissing.slice(0,5).map(found=>found.file.split('/').pop()).join(', ')})`);
 // The old tab's API through the gateway: a route and the Add-on.
 const oldApi=await oldTab.evaluate(async path=>{ const out=[]; for(const one of ['/api/health',`${path}/api/me`]) { const answer=await fetch(one,{cache:'no-store'}); out.push({path:one.replace(/\/c\/[^/]+/,'/c/<slug>'),status:answer.status}); } return out; },addonPath);
 note(`old tab's API after the switch: ${JSON.stringify(oldApi)}`);
 // The old tab's Server Action after the switch: the same press as the baseline's, the other theme.
 const switchedTheme=await pressTheme(oldTab,secondTheme);
 note(`old tab's Server Action after the switch: ${JSON.stringify(switchedTheme.actions)}; theme read back ${switchedTheme.saved}`);
 const oldMarkerAfterAction=await markerOf(oldTab);
 // The Member's writes through B: a description saved (a draft), a comment, a move, each read back.
 const draft=token('draft');
 const drafted=await saveDescription(member.cookie,draft);
 const overlapComment=token('comment');
 const overlapCommented=await call('POST',`${addonPath}/api/cards/${card}/comments`,member.cookie,{body:overlapComment});
 const overlapMove=await move(member.cookie,'Done',2000);
 // Competing writes to one key from both generations at once: the same card's description, opened from the same text,
 // saved through A (inside its own process) and through B (the gateway). The one owner, the Add-on, must serialize them.
 const competing={A:token('same-key-a'),B:token('same-key-b')};
 const competedFrom=(await call('GET',`${addonPath}/api/cards/${card}`,member.cookie)).body?.description??'';
 const [competedA,competedB]=await Promise.all([
  inside(webA,['node','-e',`fetch('http://127.0.0.1:3000${addonPath}/api/cards/${card}',{method:'PATCH',headers:{cookie:process.env.PAIR_COOKIE,'content-type':'application/json'},body:process.env.PAIR_BODY}).then(r=>console.log(r.status))`],{env:[`PAIR_COOKIE=${member.cookie}`,`PAIR_BODY=${JSON.stringify({description:competing.A,opened:competedFrom})}`]}).then(ran=>Number(ran.out.trim())||ran.out.trim()),
  call('PATCH',`${addonPath}/api/cards/${card}`,member.cookie,{description:competing.B,opened:competedFrom}).then(answer=>answer.status),
 ]);
 const competedTo=await descriptionNow();
 note(`competing writes to one description: through A ${competedA}, through B ${competedB}; kept ${competedTo===competing.A?'A\'s':competedTo===competing.B?'B\'s':'neither'}`);
 note(`Member's writes through B: description ${drafted.status}, comment ${overlapCommented.status}, move ${overlapMove.status}`);
 // The old home tab, drawn by A before the switch, moves inside the app (a link, not a reload): its RSC answer is now B's.
 const softIdentity=generationOf(await homeTab.content());
 const link=homeTab.locator(`a[href^="/c/${slug}/"]:not([href="/c/${slug}/home"])`).first();
 const linkTo=await link.getAttribute('href').catch(()=>null);
 await link.click({timeout:10000}).catch(error=>note(`the in-app link could not be pressed: ${String(error.message).slice(0,80)}`));
 await sleep(4000);
 const softMarkerAfter=await markerOf(homeTab);
 // The move counts only when the tab reached the link's page; a press that never landed proves nothing.
 const softMoved=Boolean(linkTo)&&new URL(homeTab.url()).pathname===new URL(linkTo,origin).pathname;
 note(`a tab of A (${softIdentity}) moving inside the app to ${linkTo?.replace(slug,'<slug>')} after the switch: marker ${softMarkerAfter===homeMarker?'kept':'lost (the page was reloaded)'}`);
 // A voluntary refresh of the old tab: B's pair, coherent.
 const refreshSeen=responses.get('old tab'); const refreshFrom=refreshSeen.length;
 await oldTab.reload({waitUntil:'networkidle'});
 const refreshVisit={at:now(),identity:generationOf(await oldTab.content()),assets:refreshSeen.slice(refreshFrom).filter(seen=>seen.path).map(seen=>({identity:seen.identity,status:seen.status}))};
 note(`voluntary refresh of the old tab: ${refreshVisit.identity}, ${refreshVisit.assets.filter(asset=>asset.status!==200).length} of ${refreshVisit.assets.length} files failed`);
 // While both generations serve: what each process holds in memory, and the clients the gateway still keeps on A.
 const statsOf=async(container)=>{ const stats=await docker('GET',`/containers/${container}/stats?stream=false`).catch(()=>null); return {memoryBytes:stats?.memory_stats?.usage??null,limitBytes:stats?.memory_stats?.limit??null}; };
 evidence.capacity={A:await statsOf(webA),B:await statsOf(candidate),retainedOnA:(await connectionsOf(gateway).catch(()=>null))?.filter(found=>book.get(found.remote.ip)==='web').length??null};
 note(`overlap headroom: A ${evidence.capacity.A.memoryBytes} bytes, B ${evidence.capacity.B.memoryBytes} bytes of ${evidence.capacity.A.limitBytes}; ${evidence.capacity.retainedOnA} gateway connections still on A`);
 const memberSocketDuring={status:boardLive.status,closed:boardLive.closedAt};
 const deniedDuring=await deniedRead();

 // ---- Recovery: back to A by routing, and every acknowledged write read again ----
 phase('recovery: routed back to verified A');
 await route(servedConf,'all to A (rollback by routing)',['A']);
 const backVisit={at:now(),identity:generationOf((await call('GET',`/c/${slug}/home`,member.cookie)).text)};
 const descriptionAfterRollback=await descriptionNow();
 const history1=(await call('GET',`${addonPath}/api/cards/${card}/history`,member.cookie)).body;
 note(`after rollback: the competing writes' result ${descriptionAfterRollback===competedTo?'kept':'not kept'}`);
 // Wait for the held Turn's answer (holdSeconds after it started), then count every Agent event once.
 await sleep(Math.max(0,holdSeconds*1000+15000-(now()-warmStart)));
 const heldDelivered=await deliveredCount(heldTurn.conversation,heldWord);
 const baselineDelivered=await deliveredCount(baselineTurn.conversation,baselineWord);
 note(`Agent events in the Engine's sessions: baseline ${baselineDelivered}, held across the switch ${heldDelivered}`);
 const activity1=await activityOf();
 const moveIds=(activity1??[]).filter(entry=>entry.kind==='card.moved').map(entry=>String(entry.id));

 // ---- Adverse cases ----
 phase('adverse: candidate never ready, or the pin broken, before any traffic');
 const unreadyFrom=now();
 // A candidate whose server never starts: its health check stays starting (readiness delayed), then fails.
 const unready=(await docker('POST',`/containers/create?name=${candidateName}-unready`,{Image:candidateImage,Env:aInspect.Config.Env,Cmd:['sh','-c','sleep 600'],Healthcheck:aInspect.Config.Healthcheck,HostConfig:{NetworkMode:webNetworks[0]}})).Id;
 await docker('POST',`/containers/${unready}/start`);
 await sleep(10000);
 await attemptSwitch('an unready candidate','refused',unready,pairB,routedConf(`${candidateName}-unready`));
 await docker('DELETE',`/containers/${unready}?force=true`);
 await attemptSwitch('a ready candidate whose pair breaks the pin','refused',candidate,{...pairB,addon:`sha256:${'0'.repeat(64)}`},routedConf(candidateName));
 const unreadyTo=now();

 phase('adverse: failure right after B acknowledged a write, work in flight');
 await attemptSwitch('page parts to B (second switch)','accepted',candidate,pairB,routedConf(candidateName));
 const failDescription=token('draft');
 const acknowledged=await saveDescription(member.cookie,failDescription);
 const inFlight=pageInFlight();
 const killedAt=now();
 await docker('POST',`/containers/${candidate}/kill`);
 const rolledAt=await route(servedConf,'all to A after B failed');
 const inFlightResult=await inFlight;
 const afterFail=await descriptionNow();
 note(`B acknowledged ${acknowledged.status}, killed at ${killedAt} ms, routed back ${Math.round(rolledAt-killedAt)} ms later; in-flight page ${JSON.stringify(inFlightResult)}; acknowledged description ${afterFail===failDescription?'kept once':'LOST'}`);

 phase('adverse: failure right after B acknowledged a write, with per-request failover to A');
 await startHealthy(candidate);
 await attemptSwitch('page parts to B with A as backup (third switch)','accepted',candidate,pairB,routedConf(candidateName,{failover:true}));
 const failoverDescription=token('draft');
 const failoverAck=await saveDescription(member.cookie,failoverDescription);
 const failoverInFlight=pageInFlight();
 const failoverKilledAt=now();
 await docker('POST',`/containers/${candidate}/kill`);
 await sleep(3000);
 const failoverRolledAt=await route(servedConf,'all to A after B failed (failover)');
 const failoverInFlightResult=await failoverInFlight;
 const afterFailover=await descriptionNow();
 note(`with failover: B acknowledged ${failoverAck.status}, killed at ${failoverKilledAt} ms, routed back ${Math.round(failoverRolledAt-failoverKilledAt)} ms later; in-flight page ${JSON.stringify(failoverInFlightResult)}; acknowledged description ${afterFailover===failoverDescription?'kept once':'LOST'}`);

 phase('adverse: B fails around the commit');
 await startHealthy(candidate);
 const aroundFrom=now();
 // The gate passes, then B dies before the gateway's commit: the commit routes to a dead B until it is routed back.
 await attemptSwitch('page parts to a B that died between the gate and the commit','accepted',candidate,pairB,routedConf(candidateName),{beforeCommit:()=>docker('POST',`/containers/${candidate}/kill`)});
 await sleep(2000);
 await route(servedConf,'all to A after the commit met a dead B');
 const aroundTo=now();

 // ---- Broken fixtures: the checks must catch each (these routings skip the gate on purpose) ----
 phase('broken fixtures: a mixed pair, a service gap, a missing live event, a duplicate and a lost write');
 await startHealthy(candidate);
 await route(routedConf(candidateName,{staticTo:'web'}),'broken: pages to B, static files to A (a mixed pair)');
 const mixedTab=await memberContext.newPage(); const mixedSeen=watch(mixedTab,'mixed tab');
 await mixedTab.goto(`/c/${slug}/settings?section=account`,{waitUntil:'networkidle'}).catch(()=>null);
 const mixedVisit={at:now(),identity:generationOf(await mixedTab.content()),assets:mixedSeen.filter(seen=>seen.path).map(seen=>({identity:seen.identity,status:seen.status}))};
 await route(routedConf(candidateName,{deadAddon:true}),'broken: the Add-on\'s gate routed nowhere');
 const brokenLive=await liveOf(`${addonPath}/live?board=${board}`,member.cookie);
 await route(servedConf,'all to A');
 const brokenMove=await move(member.cookie,'Ideas',3000);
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

 // ---- Stop probing, read everything once more ----
 for(const one of probes) await one.stop();
 const end=now();
 const ownersAfter=await owners();
 const auditAfter=await dbAudit();
 const workersAfter=await workerCount();
 const deniedAfter=await deniedRead();
 const history2=(await call('GET',`${addonPath}/api/cards/${card}/history`,member.cookie)).body;
 const activity2=await activityOf();
 evidence.routings=routings;
 evidence.boardStream={openedAt:'before warm-up',closedAt:boardLive.closedAt,during:memberSocketDuring};

 // ---- The observations each invariant is judged on ----
 const window={from:evidence.phases.find(found=>found.name.startsWith('warm-up')).at,to:end};
 for(const [name,samples] of Object.entries(evidence.journeys)) {
  observe(`continuity: ${name}, warm-up to recovery`,'continuity',[samples,{from:window.from,to:evidence.phases.find(found=>found.name.startsWith('adverse')).at},{cadence,blindLimit}]);
  observe(`continuity: ${name}, an unready candidate and a broken pin`,'continuity',[samples,{from:unreadyFrom,to:unreadyTo},{cadence,blindLimit}]);
  observe(`continuity: ${name}, failure after an acknowledged write`,'continuity',[samples,{from:killedAt-2000,to:killedAt+8000},{cadence,blindLimit}]);
  observe(`continuity: ${name}, failure around the commit`,'continuity',[samples,{from:aroundFrom,to:aroundTo},{cadence,blindLimit}]);
  observe(`continuity: ${name}, failure after an acknowledged write, with failover`,'continuity',[samples,{from:failoverKilledAt-2000,to:failoverKilledAt+8000},{cadence,blindLimit}]);
  brokenFixture(`service gap (${name})`,'continuity',[samples,{from:gapFrom,to:gapTo},{cadence,blindLimit}]);
 }
 const visitSamples=['signed-out page','member page'].flatMap(name=>evidence.journeys[name].filter(sample=>sample.identity&&sample.at>=window.from&&sample.at<unreadyFrom).map(sample=>({at:sample.at,identity:sample.identity})));
 const steps=[{from:0,identities:['A']}];
 for(const routing of routings.filter(one=>one.identities)) { const before=steps.at(-1).identities; steps.push({from:routing.from,identities:[...new Set([...before,...routing.identities])]},{from:routing.to,identities:routing.identities}); }
 observe('coherent pairs: probes, new tab and voluntary refresh','coherentPairs',[[...visitSamples,newVisit,refreshVisit,backVisit],steps]);
 brokenFixture('mixed pair','coherentPairs',[[mixedVisit],[{from:0,identities:['B']}]]);
 observe('old tab: lazily loaded files of its own build','exactlyOnce',[oldLazy.map(found=>({key:found.file,count:found.status===200?1:0}))]);
 observe('old tab: API after the switch','exactlyOnce',[oldApi.map(found=>({key:found.path,count:found.status===200?1:0}))]);
 observe('old tab: Server Action saved exactly once after the switch','exactlyOnce',[[{key:`baseline theme ${firstTheme}`,count:baselineTheme.saved===firstTheme?1:0},{key:`theme ${secondTheme} pressed after the switch`,count:switchedTheme.saved===secondTheme?1:0}]]);
 observe('old tab: no forced navigation after its Server Action','noForcedNavigation',[{opened:oldMarker,now:oldMarkerAfterAction}]);
 observe('old tab: no forced navigation on an in-app move after the switch','noForcedNavigation',[{opened:homeMarker,now:softMarkerAfter,moved:softMoved}]);
 observe('writes during the overlap, read back after rollback','exactlyOnce',[[{key:'description saved through B',count:drafted.status===200?countIn(draft,history1)?1:0:null},{key:'comment through B',count:overlapCommented.status===201?countIn(overlapComment,history1):null},{key:'baseline comment on A',count:countIn(baselineComment,history2)},{key:'comment sent across the switch (late answer)',count:/ 201 /.test(lateStatus)?countIn(lateComment,history2):null},{key:'move through B',count:overlapMove.status===200?moveIds.length>=2?1:0:null}]]);
 observe('lost acknowledgement and retry: comment exactly once','exactlyOnce',[[{key:'comment sent again after its answer was lost',count:countIn(lostAck,history2)}]]);
 observe('Agent events exactly once','exactlyOnce',[[{key:'baseline Turn on A',count:baselineDelivered},{key:'Turn held across warm-up and switch',count:heldDelivered}]]);
 observe('acknowledged write before B failed, after rollback','exactlyOnce',[[{key:'description B acknowledged before it failed',count:acknowledged.status===200?(afterFail===failDescription?1:0):null}]]);
 observe('in-flight work when B failed','exactlyOnce',[[{key:'page in flight on B',count:inFlightResult.status===200?1:0}]]);
 observe('acknowledged write before B failed, with failover','exactlyOnce',[[{key:'description B acknowledged before it failed',count:failoverAck.status===200?(afterFailover===failoverDescription?1:0):null}]]);
 observe('in-flight work when B failed, with failover','exactlyOnce',[[{key:'page in flight on B',count:failoverInFlightResult.status===200?1:0}]]);
 // Each side of the competing writes, acknowledged, is the text kept; refused (409, the text changed since it was opened)
 // it is not an effect; both acknowledged means one was overwritten unseen, a lost write.
 const competedCount=(status,text)=>status===409?null:status===200?(competedTo===text&&descriptionAfterRollback===text?1:0):0;
 observe('competing same-key writes from A and B, serialized by the one owner','exactlyOnce',[[{key:'one of the two kept',count:[competing.A,competing.B].filter(text=>competedTo===text).length},...[['A',competedA,competing.A],['B',competedB,competing.B]].filter(([,status])=>status!==409).map(([side,status,text])=>({key:`write through ${side}, acknowledged ${status}`,count:competedCount(status,text)}))]]);
 observe('Screen control stays exclusive across generations against a second claim','unexercised',['the isolated install runs no Screen (no display in its Work sandbox) a Member can take; its control is held in one web process\'s memory (ADR 0060), so a claim routed to another process is unproven']);
 observe('one callback destination','unexercised',['no outside callback (an app sign-in\'s return) was made, since the proof makes no external delivery; the routed gateway sends /api/apps/callback with the page parts to B, which relays it to the one Engine: not observed']);
 observe('one job, timer and mail owner','unexercised',['no queued job, timer or mail was made, since the proof makes no external delivery; the sole worker and the Add-on are judged by the owners\' check, and the candidate\'s processes are recorded']);
 brokenFixture('duplicate effect','exactlyOnce',[[{key:'the same comment sent twice',count:countIn(doubled,history2)}]]);
 brokenFixture('lost write (a rewind)','exactlyOnce',[[{key:'description rewound after it was saved',count:rewindEstablished?(rewoundRead===rewound?1:0):null}]]);
 const streamIds=(activity2??[]).filter(entry=>entry.kind==='card.moved').map(entry=>String(entry.id)).reverse();
 // Judged open from warm-up to the broken fixtures, whose paused gateway may end it on purpose.
 observe('board stream on A: every move once, in order, across generations','liveEvents',[streamIds,framesOf(boardLive).filter(id=>streamIds.includes(id)),{closedAt:boardLive.closedAt,window:{from:window.from,to:evidence.phases.find(found=>found.name.startsWith('broken fixtures')).at}}]);
 brokenFixture('missing live event','liveEvents',[[streamIds.at(-1)??'none'],brokenLive.status===101?framesOf(brokenLive):[]]);
 observe('single owners: gateway, web A, worker, Add-on, Engine, database','sameOwners',[ownersBefore,ownersAfter]);
 observe('database: roles, grants and migrations unchanged','sameOwners',[auditBefore,auditAfter]);
 observe('one worker, never a second','sameOwners',[{workers:'1'},{workers:String(workersAfter)}]);
 observe('one Turn socket owner while B warms','sameOwners',[{turnSocketsOnB:'0'},{turnSocketsOnB:ownersOfTurn.B===null?null:String(ownersOfTurn.B)}]);
 observe('access: the private board stays refused','accessUnchanged',[[{what:'private board, before and during the overlap',before:deniedBefore,after:deniedDuring},{what:'private board, after',before:deniedBefore,after:deniedAfter}]]);
 observe('routing gate: a ready, pinned candidate accepted; an unready one and a broken pin refused','routingGate',[gateAttempts.map(({what,expected,routed})=>({what,expected,routed}))]);
 evidence.gateAttempts=gateAttempts;
 evidence.journeyCounts=Object.fromEntries(Object.entries(evidence.journeys).map(([name,samples])=>[name,{samples:samples.length,errors:samples.filter(sample=>!sample.ok).length,closed:samples.filter(sample=>sample.closed).length}]));
 evidence.misc={oldIdentity,softIdentity,lostAckRetryStatus:retried.status,baselineTheme,switchedTheme,inFlightResult,competing:{A:competedA,B:competedB},oldLazyMissing:oldLazyMissing.slice(0,10),linkTo:linkTo?.replace(slug,'<slug>'),privateVisit:privateVisit.out.trim(),brokenLiveStatus:brokenLive.status,brokenMove:brokenMove.status,candidateLog};
 observe('the run reached its end','ranToEnd',[true]);
} catch(error) {
 evidence.errors.push({at:now(),error:String(/** @type {Error} */ (error)?.stack??error).slice(0,2000)});
 console.error(error);
} finally {
 for(const one of probes) await one.stop().catch(()=>null);
 // Leave the install as it was given: A serving everything, no candidate, no model.
 writeFileSync(nginxConf,servedConf);
 if(gateway) await inside(gateway,['nginx','-s','reload']).catch(()=>null);
 if(gateway) await docker('POST',`/containers/${gateway}/unpause`).catch(()=>null);
 for(const name of [candidateName,`${candidateName}-unready`,modelName]) await docker('DELETE',`/containers/${name}?force=true`).catch(()=>null);
 await browser.close();
 // The journeys' samples stay whole in the file; the console gets their counts.
 save();
 console.log(JSON.stringify({overall:evidence.overall,errors:evidence.errors.length,verdicts:Object.fromEntries(Object.entries(evidence.verdicts).map(([name,judged])=>[name,`${judged.verdict}: ${judged.reason}`]))},null,1));
}
process.exit(evidence.errors.length?1:0);
