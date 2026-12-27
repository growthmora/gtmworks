// The pair handoff proof's browser and probes on a host of their own (#3755). On the standard four-CPU runner the proof's
// own work took 1–1.4 of the four CPUs in the seconds Members waited over the limit (docs/measurements/pair-handoff-
// load.md), on the same host as the install it measures. This process runs on another host, the driver, with the two
// things that load: a Chromium (Playwright's browser server) and the probes (scripts/pair-probes.mjs, the same thread the
// proof runs when it has no driver). The proof stays on the install's host, where it reads Docker, the gateway's log and
// the database as before, and drives this process over one WebSocket:
//
//   node scripts/pair-driver.mjs --listen <address>:<port>      PAIR_DRIVER_TOKEN=<secret> in its environment
//   PAIR_DRIVER=ws://<address>:<port>/<secret> on the proof's side (./ci.sh install pair-handoff)
//
// The address is the driver's own on a private network the install's host shares, never a public one: the driver refuses
// a wildcard, a public address or a name (`privateAddress`). Playwright's browser server listens on the same address, on
// a second port of its own, which the proof's host must reach too. The secret is the socket's path, given to both sides by whoever starts them and never written
// to the evidence or a log; a request on any other path is closed. The browser server's own address carries a path of its
// own, sent only over that socket.
//
// The driver answers, one JSON object each way:
//   {op:'hello'}                  -> {identity}: its host's identity, read on its own kernel (scripts/pair-placement.mjs)
//   {op:'clock'}                  -> {at}: its clock now (ms since the epoch), so the proof measures the offset
//   {op:'browser'}                -> {endpoint}: Playwright's browser server, for chromium.connect
//   {op:'probes',options,list}    -> starts the probes; each sample comes as {name,sample}, the thread's loop as {load}
//   {op:'builds',builds}          -> names the builds again
//   {op:'stop'}                   -> {stopped:true} once the last sample is sent, or {stopped:true,error}
// The probes' clock is the proof's: the proof sends the `clockBase` it would give its own thread, moved by the offset it
// measured, so each sample's `at` and `end` are on the run's clock as the proof's own thread's are.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { performance } from 'node:perf_hooks';
import { WebSocketServer, WebSocket } from 'ws';
import { hostIdentity } from './pair-placement.mjs';
import { probeThread } from './pair-probes.mjs';

/** Whether `host` is an address the driver may listen on: loopback or a private network's (10/8, 172.16/12, 192.168/16,
 * IPv6 unique-local fc00::/7), never a wildcard, a public address or a name. @param {string} host */
export function privateAddress(host) {
 if(isIP(host)===4) { const [a,b]=host.split('.').map(Number); return a===127||a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168); }
 if(isIP(host)===6) return host==='::1'||/^f[cd][0-9a-f]{2}:/i.test(host);
 return false;
}

/** Runs the driver on `host:port`, answering only the path `/<token>`. `launchServer` starts the browser server (Playwright's
 * chromium.launchServer, or a test's own). @param {{host:string,port:number,token:string,launchServer?:(host:string)=>Promise<{wsEndpoint:()=>string,close:()=>Promise<void>}>,identity?:()=>any}} options */
export async function serveDriver({host,port,token,launchServer,identity=hostIdentity}) {
 if(!/^[A-Za-z0-9_-]{32,}$/.test(token??'')) throw new Error('the driver needs a token of at least 32 letters, digits, _ or -');
 if(!privateAddress(host)) throw new Error('the driver listens on loopback or a private network\'s address only, never a wildcard or a public one');
 const expected=Buffer.from(`/${token}`);
 const ours=(/** @type {string|undefined} */ path)=>{ const given=Buffer.from(String(path??'')); return given.length===expected.length&&timingSafeEqual(given,expected); };
 const server=new WebSocketServer({host,port,maxPayload:1024*1024});
 await new Promise((resolve,reject)=>{ server.once('listening',resolve); server.once('error',reject); });
 /** @type {{wsEndpoint:()=>string,close:()=>Promise<void>}|null} */ let browser=null;
 server.on('connection',(socket,request)=>{
  // A frame over the limit, or any error, ends that socket alone, before its path is even judged.
  socket.on('error',()=>socket.terminate());
  if(!ours(request.url)) { socket.close(4403,'refused'); return; }
  const send=(/** @type {object} */ message)=>{ if(socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify(message)); };
  /** @type {ReturnType<typeof probeThread>|null} */ let probes=null;
  socket.on('message',async data=>{
   let message; try { message=JSON.parse(String(data)); } catch { return; }
   const {id,op}=message??{};
   try {
    if(op==='hello') send({id,identity:identity()});
    else if(op==='clock') send({id,at:performance.timeOrigin+performance.now()});
    else if(op==='browser') { browser??=await /** @type {NonNullable<typeof launchServer>} */ (launchServer)(host); send({id,endpoint:browser.wsEndpoint()}); }
    else if(op==='probes'&&probes) send({id,error:'the probes are already running'});
    else if(op==='probes') {
     // `slowOver` left out by the proof (none given) is no limit: JSON has no Infinity.
     const {origin,cadence,clockBase,builds,inFlight,slowOver}=message.options;
     // Each sample goes to the proof as it is answered; the driver keeps none.
     const journeys=new Proxy({},{set:(target,name,value)=>{ value.push=(/** @type {any} */ sample)=>{ send({name,sample}); return 0; }; return Reflect.set(target,name,value); }});
     const load=/** @type {number[][]} */ ([]); load.push=(row)=>{ send({load:row}); return 0; };
     probes=probeThread({origin,cadence,clockBase,journeys,builds,inFlight,load,slowOver},message.list);
     send({id,started:true});
    }
    else if(op==='builds') probes?.builds(message.builds);
    else if(op==='stop') { const ended=probes?await probes.stop().then(()=>null,error=>String(error?.message??error).slice(0,200)):null; send({id,stopped:true,...(ended?{error:ended}:{})}); }
    else send({id,error:'unknown op'});
   } catch(error) { send({id,error:String(error?.message??error).slice(0,200)}); }
  });
  // The proof gone: its probes stop and its browser closes, so nothing it started keeps running for anyone else.
  socket.on('close',()=>{ void probes?.stop().catch(()=>null); const closing=browser; browser=null; void closing?.close().catch(()=>null); });
 });
 const address=/** @type {import('node:net').AddressInfo} */ (server.address());
 return {port:address.port,close:async()=>{ await browser?.close().catch(()=>null); await new Promise(resolve=>server.close(resolve)); }};
}

/** The proof's side: connects to the driver at `url` (`ws://<address>:<port>/<token>`), reads its identity and measures
 * the offset between its clock and this one (the reading with the shortest round trip of `pings`). `probes(options,list)`
 * answers as scripts/pair-probes.mjs probeThread does, its samples pushed onto `journeys` as they come.
 * @param {string} url @param {{pings?:number}} [options] */
export async function connectDriver(url,{pings=20}={}) {
 // Its errors never carry the address: its path is the token.
 let socket;
 try { socket=new WebSocket(url,{maxPayload:16*1024*1024}); } catch { throw new Error('the driver\'s address is not a ws:// address'); }
 await new Promise((resolve,reject)=>{ socket.once('open',resolve); socket.once('error',error=>reject(new Error(`the driver could not be reached (${/** @type {any} */ (error)?.code??'error'})`))); socket.once('close',code=>reject(new Error(`the driver closed the connection (${code})`))); });
 socket.on('error',()=>null);
 let next=0;
 /** @type {Map<number,(message:any)=>void>} */ const waiting=new Map();
 /** @type {((message:any)=>void)|null} */ let streamed=null;
 socket.on('message',data=>{ let message; try { message=JSON.parse(String(data)); } catch { return; } if(typeof message.id==='number'&&waiting.has(message.id)) { waiting.get(message.id)?.(message); waiting.delete(message.id); } else streamed?.(message); });
 /** @type {Error|null} */ let lost=null;
 socket.on('close',code=>{ lost=new Error(`the driver closed the connection (${code})`); for(const answer of waiting.values()) answer({error:lost.message}); waiting.clear(); });
 const ask=(/** @type {object} */ message)=>new Promise((resolve,reject)=>{
  if(lost) { reject(lost); return; }
  // Closing already, its close not yet heard: the driver's own reason, once it is.
  if(socket.readyState!==WebSocket.OPEN) { socket.once('close',()=>reject(lost??new Error('the driver\'s connection closed'))); return; }
  const id=next++; waiting.set(id,answer=>answer.error&&!answer.stopped?reject(new Error(answer.error)):resolve(answer));
  socket.send(JSON.stringify({...message,id}));
 });
 /** The driver's clock less this one's, from the reading with the shortest round trip: the offset, and that trip (ms). */
 const clock=async()=>{
  let best=null;
  for(let ping=0;ping<pings;ping++) {
   const sent=performance.timeOrigin+performance.now();
   const {at}=/** @type {any} */ (await ask({op:'clock'}));
   const back=performance.timeOrigin+performance.now();
   if(!best||back-sent<best.trip) best={offset:Math.round((at-(sent+back)/2)*10)/10,trip:Math.round((back-sent)*10)/10};
  }
  return /** @type {{offset:number,trip:number}} */ (best);
 };
 const {identity}=/** @type {any} */ (await ask({op:'hello'}));
 const clockAtStart=await clock();
 return {
  identity,clock:clockAtStart,measureClock:clock,
  browserEndpoint:async()=>/** @type {string} */ ((/** @type {any} */ (await ask({op:'browser'}))).endpoint),
  /** @param {{origin:string,cadence:number,clockBase:number,journeys:Record<string,any[]>,builds:any,inFlight?:number,load?:number[][],slowOver?:number}} options @param {any[]} list */
  probes:({origin,cadence,clockBase,journeys,builds,inFlight=1,load,slowOver},list)=>{
   for(const journey of list) journeys[journey.name]=[];
   streamed=message=>{ if(message.sample&&journeys[message.name]) journeys[message.name].push(message.sample); else if(message.load) load?.push(message.load); };
   // The driver's thread reads its clock as `performance.timeOrigin + performance.now() - clockBase`: moved by the offset,
   // that is this side's run clock.
   const started=ask({op:'probes',options:{origin,cadence,clockBase:clockBase+clockAtStart.offset,builds,inFlight,slowOver},list});
   // A connection lost before the stop is that stop's failure, never an unhandled rejection that ends the proof.
   started.catch(()=>null);
   /** @type {Promise<void>|null} */ let stopped=null;
   return {
    builds:(/** @type {any} */ next)=>{ if(!stopped&&!lost&&socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify({op:'builds',builds:next})); },
    stop:()=>stopped??=(async()=>{
     await started;
     const answer=/** @type {any} */ (await ask({op:'stop'}));
     for(const journey of list) journeys[journey.name].sort((a,b)=>a.at-b.at);
     if(answer.error) throw new Error(`the probe thread stopped early: ${answer.error}`);
    })(),
   };
  },
  close:()=>{ socket.close(); },
 };
}

// Run as a command: the driver, until it is stopped.
if(import.meta.url===`file://${process.argv[1]}`) {
 const listen=process.argv[process.argv.indexOf('--listen')+1]??'';
 const at=listen.lastIndexOf(':');
 const host=listen.slice(0,at), port=Number(listen.slice(at+1));
 if(!host||!Number.isInteger(port)||process.argv.indexOf('--listen')<0) { console.error('usage: PAIR_DRIVER_TOKEN=<secret> node scripts/pair-driver.mjs --listen <address>:<port>'); process.exit(2); }
 const { chromium }=await import('playwright');
 const browserPath=randomBytes(24).toString('base64url');
 const driver=await serveDriver({host,port,token:process.env.PAIR_DRIVER_TOKEN??'',launchServer:bindHost=>chromium.launchServer({host:bindHost,port:0,wsPath:`/${browserPath}`})});
 console.log(`pair driver on ${host}:${driver.port}, ${JSON.stringify(hostIdentity())}`);
 for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{ void driver.close().then(()=>process.exit(0)); });
}
