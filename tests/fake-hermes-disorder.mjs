// The disorderly fake Engine (#2756, spec #2749): a mode of the fake Engine (tests/fake-hermes.mjs) that delays its answers
// and the frames of its chat socket, and so swaps the order of frames from different reads, from a seed, so a race in the
// page shows as a plain failure with a seed to replay before it reaches the merge queue as a flake. It is off unless
// `FAKE_ENGINE_DISORDER` holds a seed: `FAKE_ENGINE_DISORDER=20261211 npx playwright test tests/conversation-send.spec.ts`.
//
// It never does what the real Engine cannot. A socket is one ordered stream, but the Engine answers its calls and runs its
// sessions side by side, so the frames of two sessions, and the answer of a call against any other frame, may reach the
// page in either order (a send's answer after its Turn's end, #1759). The events of one session (its Turn's Steps and its
// end) keep their own order, as one session's thread writes them; the socket's own frames before the page's first call
// (`gateway.ready`) are sent at once, and a close waits for every frame sent before it. Each HTTP answer may come late, as two requests in flight on the real
// Engine finish in any order.
//
// The same seed gives the same delays: each delay is drawn from the seed, what is delayed (an event's type, a call's
// method, a request's method and path with its ids taken out) and how many of those came before, never from the clock or
// from what else ran, so a failure replays with its seed. The page keeps its own speed, so a race that hangs on both the
// seed and how fast the page drew may need its command run again (a broken answer order in #2756 failed under its seed on
// the first replay, and again on the next).

/** The longest a frame or an answer is held, in milliseconds: inside a test's own waits, as a slow network's jitter is. */
export const MOST = 250;

/** The seed `FAKE_ENGINE_DISORDER` holds, as a number, or null when the mode is off (unset or empty). */
export function seedOf(value) {
 const text=String(value??'').trim();
 if(!text) return null;
 return hash(text);
}

// FNV-1a over the text: a seed or a name as 32 bits.
function hash(text) {
 let value=0x811c9dc5;
 for(let at=0;at<text.length;at++) { value^=text.charCodeAt(at); value=Math.imul(value,0x01000193)>>>0; }
 return value;
}
// One draw of mulberry32 from a 32-bit state: a number in [0, 1).
function draw(state) {
 let t=(state+0x6d2b79f5)>>>0;
 t=Math.imul(t^(t>>>15),t|1);
 t^=t+Math.imul(t^(t>>>7),t|61);
 return ((t^(t>>>14))>>>0)/4294967296;
}

/** A request's path with what changes from run to run taken out (ids, numbers), so the same request draws the same delay. */
export const kindOfPath=path=>String(path??'').split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi,'#').replace(/[0-9a-f]{12,}/gi,'#').replace(/\d+/g,'#');

/**
 * The mode for one seed: `delay(kind)` draws the next delay of what `kind` names, `socket(ws)` holds a chat socket's frames
 * and `answer(response)` an HTTP answer. Null when the seed is null.
 * @param {number|null} seed @param {{most?:number,timer?:(run:()=>void,ms:number)=>unknown,now?:()=>number}} [options]
 */
export function disorder(seed,{most=MOST,timer=setTimeout,now=Date.now}={}) {
 if(seed===null) return null;
 const seen=new Map();
 /** The delay of the next of `kind`: none half the time, otherwise up to `most` milliseconds. */
 function delay(kind) {
  const n=seen.get(kind)??0; seen.set(kind,n+1);
  const value=draw((seed^hash(`${kind}#${n}`))>>>0);
  return value<0.5?0:Math.round((value-0.5)*2*most);
 }

 /**
  * Holds a socket's frames by the lane each is in: a session's events in its own lane, in their order; each call's answer
  * alone. A frame goes out once its delay passed and the frames before it in its lane went.
  * @param {{send:(data:any,...rest:any[])=>void,close:(...args:any[])=>void,terminate?:()=>void,on:(name:string,listener:(raw:any)=>void)=>void,readyState:number,OPEN:number}} ws
  */
 function socket(ws) {
  const send=ws.send.bind(ws), close=ws.close.bind(ws);
  const methodOfCall=new Map();
  /** @type {Map<string,{due:number,data:any,rest:any[]}[]>} */
  const lanes=new Map();
  let called=false, closing=/** @type {any[]|null} */(null), held=0;
  ws.on('message',raw=>{
   called=true;
   try { const call=JSON.parse(String(raw)); if(call?.id!==undefined&&call.method) methodOfCall.set(call.id,String(call.method)); } catch { /* not a call */ }
  });
  const drained=()=>{ if(held===0&&closing) { const args=closing; closing=null; close(...args); } };
  const drain=(/** @type {string} */ lane)=>{
   const queue=lanes.get(lane); if(!queue) return;
   while(queue.length&&queue[0].due<=now()) { const {data,rest}=queue.shift(); held--; if(ws.readyState===ws.OPEN) send(data,...rest); }
   if(queue.length) timer(()=>drain(lane),queue[0].due-now()); else lanes.delete(lane);
   drained();
  };
  ws.send=(data,...rest)=>{
   if(!called) return send(data,...rest);
   let frame; try { frame=JSON.parse(String(data)); } catch { frame=null; }
   const asked=frame&&frame.id!==undefined&&frame.method===undefined?methodOfCall.get(frame.id)??'call':undefined;
   if(asked) methodOfCall.delete(frame.id);
   const session=String(frame?.params?.session_id??'');
   const lane=asked?`call:${frame.id}`:session?`session:${session}`:'socket';
   const kind=asked?`answer:${asked}`:`event:${frame?.params?.type??frame?.method??'frame'}`;
   const queue=lanes.get(lane)??[];
   const due=Math.max(now()+delay(kind),queue.at(-1)?.due??0);
   queue.push({due,data,rest}); held++;
   if(queue.length===1) { lanes.set(lane,queue); timer(()=>drain(lane),due-now()); }
  };
  // A close the Engine makes after its frames comes after them, as one stream carries it.
  ws.close=(...args)=>{ if(held===0) return close(...args); closing=args; };
  return ws;
 }

 /** Holds an HTTP answer by its delay: what it writes and its end go out at that moment, in their order, and as they come
  * after it, so a streamed answer starts late and none of its chunks passes another. */
 function answer(/** @type {import('node:http').IncomingMessage} */ request,/** @type {import('node:http').ServerResponse} */ response) {
  const end=response.end.bind(response), write=response.write.bind(response);
  const wait=delay(`${request.method??'GET'} ${kindOfPath(request.url)}`);
  if(wait===0) return;
  let due=false; const held=/** @type {['write'|'end',any[]][]} */([]);
  timer(()=>{ due=true; for(const [what,args] of held.splice(0)) (what==='end'?end:write)(...args); },wait);
  response.write=/** @type {any} */((/** @type {any[]} */ ...args)=>{ if(due) return write(...args); held.push(['write',args]); return true; });
  response.end=/** @type {any} */((/** @type {any[]} */ ...args)=>{ if(due) return end(...args); held.push(['end',args]); return response; });
 }
 return {seed,delay,socket,answer};
}

/** The mode the environment asks for: `FAKE_ENGINE_DISORDER` holds the seed, or it is off. */
export const disorderFromEnvironment=()=>disorder(seedOf(process.env.FAKE_ENGINE_DISORDER));
