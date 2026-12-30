// Reads asked in the same moment, sent as one request (#4510). A page's parts each read their own route as they are drawn, so
// one open made about twenty requests within a second, each of them a few bytes of answer behind the same session check,
// Role read and client: about 25 ms of the server's processor before its own work. app/api/reads answers several of these
// routes in one, each by the route itself with its own checks, and sends each answer as it lands, so no part waits for
// another. A read asked alone goes to its own route, as before.
//
// Only reads named here go together: the ones pages ask in the same moment as others. The messages of a chat, the sidebar's
// poll, a stream, and an Engine read of a Settings section or of an Agent's use keep a request of their own.
/** @type {Record<string,(asked:URLSearchParams)=>boolean>} */
const together={
 '/api/board/every':()=>true,
 '/api/projects':asked=>!asked.has('intent'),
 '/api/conversation-labels':()=>true,
 '/api/company-alerts':()=>true,
 '/api/team-chat-mentions':()=>true,
 '/api/settings-parts':asked=>asked.get('kept')==='1'||['abouts','knowledgePages','presence','agentConversations'].includes(asked.get('part')??''),
 '/api/conversations':asked=>['usage','branches'].includes(asked.get('intent')??''),
 '/api/conversation-options':asked=>!asked.has('models'),
 '/api/agent-screen':()=>true,
 '/api/agent-routines':asked=>asked.has('agent')&&!asked.has('routine'),
 '/api/agent-permissions':()=>true,
 '/api/company-apps':asked=>asked.has('agent')&&!asked.has('test'),
};
// One request's address holds this many with room to spare under a gateway's limit on it.
export const mostTogether=12;
/** A read's own address, when it is one that goes together; else null. @param {string|null} address @returns {URL|null} */
export function readOf(address) {
 if(!address?.startsWith('/api/')||address.length>400) return null;
 const url=new URL(address,'http://gtmworks');
 return url.host==='gtmworks'&&Object.hasOwn(together,url.pathname)&&together[url.pathname](url.searchParams)?url:null;
}

/** The parts drawn in one pass ask within this many milliseconds of each other. */
const moment=10;
/** One address being read, for every part that asked it in the same moment: its answer is given to each, and it is given up
 * once each of them has left. */
class Asked {
 /** @param {string} address */
 constructor(address) {
  this.address=address; this.stop=new AbortController();
  /** @type {Set<{resolve:(response:Response)=>void,reject:(error:unknown)=>void}>} */
  this.parts=new Set();
 }
 /** @param {AbortSignal} [signal] @returns {Promise<Response>} */
 wait(signal) {
  return new Promise((resolve,reject)=>{
   const part={resolve,reject}; this.parts.add(part);
   signal?.addEventListener('abort',()=>{ if(!this.parts.delete(part)) return; reject(signal.reason); if(!this.parts.size) this.stop.abort(); },{once:true});
  });
 }
 get over() { return !this.parts.size; }
 /** @param {Response} response */
 done(response) { const parts=[...this.parts]; this.parts.clear(); parts.forEach((part,at)=>part.resolve(at===parts.length-1?response:response.clone())); }
 /** @param {unknown} error */
 failed(error) { const parts=[...this.parts]; this.parts.clear(); for(const part of parts) part.reject(error); }
 alone() { if(!this.over) this.whole().then(response=>this.done(response),error=>this.failed(error)); }
 /** The answer once all of it is here, as one that came with others is given: until then a part can still leave it (#5020). */
 async whole() { const response=await fetch(this.address,{cache:'no-store',signal:this.stop.signal}); await response.clone().arrayBuffer(); return response; }
}
/** @type {Map<string,Asked>} */
let waiting=new Map();

/**
 * `fetch` of one of the app's own reads: with the others asked in the same moment, once for an address asked twice in it.
 * @param {string} address @param {{signal?:AbortSignal}} [options] @returns {Promise<Response>}
 */
export function read(address,{signal}={}) {
 if(!readOf(address)) return fetch(address,{cache:'no-store',...signal?{signal}:{}});
 if(signal?.aborted) return Promise.reject(signal.reason);
 let asked=waiting.get(address);
 // One every part has left is given up already: whoever asks now is given a read of their own.
 if(!asked||asked.over) { if(!waiting.size) setTimeout(send,moment); waiting.set(address,asked=new Asked(address)); }
 return asked.wait(signal);
}
function send() {
 const reads=[...waiting.values()].filter(one=>!one.over); waiting=new Map();
 for(let from=0;from<reads.length;from+=mostTogether) void ask(reads.slice(from,from+mostTogether));
}
/** @param {Asked[]} reads */
async function ask(reads) {
 if(reads.length===1) { reads[0].alone(); return; }
 const stop=new AbortController();
 for(const one of reads) one.stop.signal.addEventListener('abort',()=>{ if(reads.every(each=>each.over)) stop.abort(); },{once:true});
 try {
  const response=await fetch(`/api/reads?${new URLSearchParams(reads.map(one=>['read',one.address]))}`,{cache:'no-store',signal:stop.signal});
  // A web server from before this route, or one that refused the request whole: each read asks its own route.
  if(!response.ok||!response.body) { void response.body?.cancel().catch(()=>{}); for(const one of reads) one.alone(); return; }
  const lines=response.body.getReader(),decoder=new TextDecoder(); let text='';
  for(;;) {
   const {done,value}=await lines.read();
   if(value) text+=decoder.decode(value,{stream:true});
   for(let end=text.indexOf('\n');end>=0;end=text.indexOf('\n')) {
    const line=text.slice(0,end); text=text.slice(end+1);
    // `<which> <status> <its answer>`: the answer is handed on as it came, read by whoever asked. What a person wrote may
    // hold a line or paragraph separator (U+2028, U+2029), which JSON leaves as it is and `.` takes only with the s flag.
    const [,which,status,body]=/^(\d+) (\d+) (.*)$/s.exec(line)??[];
    if(which!==undefined) reads[Number(which)]?.done(new Response(body,{status:Number(status),headers:{'Content-Type':'application/json'}}));
   }
   if(done) break;
  }
  // An answer that ended before all of it came.
  for(const one of reads) one.alone();
 } catch(error) { for(const one of reads) one.failed(error); }
}
