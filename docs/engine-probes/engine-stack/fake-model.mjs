// The fake model provider every probe of spec #822 talks to. It is not part of the product and holds no key: it answers
// each chat completion, streamed or not, from what the Run's own words ask for, so a probe steers it without a second
// channel. A line of the newest user message may say:
//
//   DELAY <seconds>                 wait that long before answering (a slow model, to hold a Run open)
//   CALL <tool> <json arguments>    call that tool first; several CALL lines are called in order, one per turn
//                                   $BESIDE in them is the id of the board the message says is open beside its chat (#5173),
//                                   read from its own lines as a model reads it, and $PUT that of the first thing put into it
//   TOGETHER                        send every CALL line in one message instead, as a model that calls tools side by side
//   REPLY <text>                    answer with this text once every CALL is done (default: "fake reply")
//   LATER <line>                    follow that line (a CALL or a REPLY) when a later message holds no line of these, as in a
//                                   turn the Engine starts by itself
//   LIMIT <seconds>                 refuse every call 429, a provider's rate limit, until that many seconds after the
//                                   first call of this message, with the reset in the body as OpenAI-style providers name
//                                   it (`error.resets_at`, epoch seconds); then answer as usual (#1493)
//   REFUSE <model>                  answer a request for that model 429 insufficient_quota, as a provider whose account
//                                   ran out (the Engine's fallback chain then moves the turn, #1485)
//   ANSWER <status> <json>          answer every call with that HTTP status and that body, as a provider that refuses a
//                                   key, an account or a model does (stopped-work/probe.mjs)
//
// A request that offers no tools (the Engine's title or compaction call) gets a one-line summary, and a goal's judge (#5069)
// that there is more to do, so a goal goes on until it is paused, cleared or out of Turns.
//
// Every request is kept, and GET /requests on port 8080 gives the newest 50 (the model asked for, the thinking level asked for, tool names offered, last message, every
// user message's text, and the system prompt's `## ` headings and its Bot Mode roster lines), so a probe can show which
// tools, which prompt sections and which history a Run was offered. GET /requests?contains=<text> counts the kept
// requests whose whole body (system prompt included) holds that text. A probe's requests are kept whole, up to 500.
// GET /timings?contains=<text> gives, for each of the last 500 completions whose newest user message holds that text,
// when it was asked (`at`) and when its answer ended (`done`, epoch ms) and how many tools it offered: the model's own
// time of a Turn, which the member-load workload reports (#3080).
import {createServer} from 'node:http';

const kept=[];
const bodies=[];
const timings=[];
// The reset of each LIMIT message, by its text, set on its first call.
const limits=new Map();
// A probe that needs to see a tool's own cache file before the tool deletes it makes the no-tools side call (the aux
// model of vision and video) wait this long, in milliseconds; 0 is the default and every other probe is unaffected.
const auxDelay=(Number(process.env.AUX_DELAY_MS)||0)/1000;
// SUMMARY_PACE, in tokens a second, makes a compaction's summary one a real model wrote on a live Agent (#5310): it keeps the
// whole summary before it, adds as much again as that Agent's did, and is streamed at that pace. Unset, the short text above.
const summaryPace=Number(process.env.SUMMARY_PACE)||0;
const CHARS_A_TOKEN=3.73, FIRST_SUMMARY=64000, ADDED=36000;
let summaries=0;
const longSummary=messages=>{
 const asked=text(messages.at(-1)?.content);
 const before=/^PREVIOUS SUMMARY:\n([\s\S]*?)\n\nNEW TURNS TO INCORPORATE:/.exec(asked)?.[1];
 if(before===undefined&&!asked.startsWith('TURNS TO SUMMARIZE:')) return null;
 const line=`Part ${++summaries} of the work, with what was done and found. `, added=before?ADDED:FIRST_SUMMARY;
 return `${before?`${before}\n\n`:'## Goal\nThe work.\n\n'}${line.repeat(Math.ceil(added/line.length))}`;
};
const text=content=>typeof content==='string'?content:Array.isArray(content)?content.map(part=>part?.text||'').join('\n'):'';
const plan=(messages,tools)=>{
 // A request that offers no tools is the Engine's own side call (a title, a compaction summary): it gets a short text and
 // never a tool call, even when the transcript it summarises holds CALL lines.
 if(!tools?.length&&text(messages.find(message=>message.role==='system')?.content).startsWith('You are a strict judge evaluating ')) return {delay:0,call:null,reply:'{"verdict":"continue","reason":"There is more to do."}'};
 if(!tools?.length) return {delay:auxDelay,call:null,reply:'Earlier turns, summarised.'};
 const at=messages.findLastIndex(message=>message.role==='user');
 const said=text(messages[at]?.content).split('\n').map(line=>line.trim());
 const later=messages.slice(0,at).filter(message=>message.role==='user').flatMap(message=>text(message.content).split('\n')).filter(line=>line.startsWith('LATER ')).map(line=>line.slice(6));
 const lines=said.some(line=>/^(CALL|REPLY|DELAY|LIMIT) /.test(line))?said:[...said,...later];
 const delay=Number(lines.find(line=>line.startsWith('DELAY '))?.slice(6))||0;
 const calls=lines.filter(line=>line.startsWith('CALL ')).map(line=>{
  const [, name, ...rest]=line.split(' ');
  const given=text(messages[at]?.content), id=(/** @type {RegExp} */ of)=>of.exec(given)?.[1]??'not named';
  return {name,arguments:(rest.join(' ')||'{}').replaceAll('$BESIDE',()=>id(/^\[\d+\] Open beside this chat: (?:whiteboard|Kanban board|Plan board) (\S+)/m)).replaceAll('$PUT',()=>id(/^\[\d+\] Put into this message: (?:Task|node) (\S+)/m))};
 });
 const reply=lines.find(line=>line.startsWith('REPLY '))?.slice(6)||'fake reply';
 const limit=Number(lines.find(line=>line.startsWith('LIMIT '))?.slice(6))||0;
 let resetsAt=null;
 if(limit) {
  const key=text(messages[at]?.content);
  if(!limits.has(key)) limits.set(key,Date.now()+limit*1000);
  if(Date.now()<limits.get(key)) resetsAt=Math.ceil(limits.get(key)/1000);
 }
 const asked=(one,index)=>({id:`call_${index}_${one.name}`,type:'function',function:one});
 // The calls already answered in this turn are the tool messages after the newest user message.
 const done=messages.slice(at+1).filter(message=>message.role==='tool').length;
 return {delay,call:lines.includes('TOGETHER')?(done?null:calls.map((one,index)=>asked(one,index))):calls[done]?[asked(calls[done],done)]:null,reply,resetsAt};
};

// A video generation provider in the shape the Engine's OpenRouter plugin speaks (#1120): submit, poll once, download.
// A probe points `video_gen.provider` at it (`OPENROUTER_BASE_URL`) and sees the Engine save the bytes where it saves
// every generated video, `$HERMES_HOME/cache/generated/videos/`. The bytes are not a playable video.
const videos=new Map();
let videoCount=0;
const videoBytes=Buffer.from('fake-generated-video-bytes');
// An HTTPS proxy a probe points the Engine at: the CONNECT names the host and port the tool dialled, so a probe sees a
// request leave the Engine without reaching the real endpoint (#1120). The answer is a refusal, never a tunnel.
const tunnels=[];
const videoRoutes=(request,response,url)=>{
 if(url==='/tunnels') { response.writeHead(200,{'Content-Type':'application/json'}); response.end(JSON.stringify({tunnels})); return true; }
 if(request.method==='GET'&&url==='/api/v1/videos') { response.writeHead(200,{'Content-Type':'application/json'}); response.end(JSON.stringify({count:videos.size})); return true; }
 if(url==='/api/v1/videos/models') { response.writeHead(200,{'Content-Type':'application/json'}); response.end(JSON.stringify({data:[{id:'fake-video',name:'Fake Video',supported_durations:[5],supported_resolutions:['720p'],supported_aspect_ratios:['16:9'],generate_audio:false,seed:false}]})); return true; }
 if(request.method==='POST'&&url==='/api/v1/videos') {
  const id=`vid_fake_${++videoCount}`; videos.set(id,{id,status:'completed'});
  let raw=''; request.on('data',chunk=>{ raw+=chunk; }); request.on('end',()=>{
   videos.set(id,{...videos.get(id),request:JSON.parse(raw||'{}'),auth:request.headers.authorization||null});
   response.writeHead(200,{'Content-Type':'application/json'}); response.end(JSON.stringify({id}));
  });
  return true;
 }
 const match=/^\/api\/v1\/videos\/([^/]+)(\/content)?$/.exec(url);
 if(request.method==='GET'&&match) {
  const job=videos.get(match[1]);
  if(!job) { response.writeHead(404); response.end(); return true; }
  if(match[2]) { response.writeHead(200,{'Content-Type':'video/mp4','Content-Length':String(videoBytes.length)}); response.end(videoBytes); return true; }
  response.writeHead(200,{'Content-Type':'application/json'}); response.end(JSON.stringify(job)); return true;
 }
 return false;
};

// The summary in small parts over the time it takes at the pace, as a model streams it; it stops when the Engine hangs up.
const writeSlowly=async(response,body,written)=>{
 const takes=written.length/CHARS_A_TOKEN/summaryPace*1000, parts=Math.ceil(takes/25), size=Math.ceil(written.length/parts), began=Date.now();
 const usage={prompt_tokens:1000,completion_tokens:Math.ceil(written.length/CHARS_A_TOKEN),total_tokens:1000+Math.ceil(written.length/CHARS_A_TOKEN)};
 if(body.stream) response.writeHead(200,{'Content-Type':'text/event-stream'});
 const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
 for(let part=0;part<parts;part++) {
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,began+takes*(part+1)/parts-Date.now())));
  if(response.destroyed) return;
  if(body.stream) chunk([{index:0,delta:{role:'assistant',content:written.slice(part*size,(part+1)*size)},finish_reason:null}]);
 }
 if(!body.stream) { response.writeHead(200,{'Content-Type':'application/json'}); response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:{role:'assistant',content:written},finish_reason:'stop'}],usage})); return; }
 chunk([{index:0,delta:{},finish_reason:'stop'}]);
 chunk([],{usage});
 response.end('data: [DONE]\n\n');
};

const server=createServer((request,response)=>{
 const url=request.url.split('?')[0];
 if(videoRoutes(request,response,url)) return;
 if(request.method==='GET'&&request.url.startsWith('/requests?contains=')) {
  const needle=decodeURIComponent(request.url.slice('/requests?contains='.length));
  response.writeHead(200,{'Content-Type':'application/json'});
  return response.end(JSON.stringify({count:bodies.filter(body=>body.includes(needle)).length,of:bodies.length}));
 }
 if(request.method==='GET'&&request.url.startsWith('/timings?contains=')) {
  const needle=decodeURIComponent(request.url.slice('/timings?contains='.length));
  response.writeHead(200,{'Content-Type':'application/json'});
  return response.end(JSON.stringify({timings:timings.filter(each=>each.newest.includes(needle)).map(({at,done,tools})=>({at,done,tools}))}));
 }
 if(request.method==='GET'&&request.url==='/requests') { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify(kept.slice(-50))); }
 if(request.method==='GET') { response.writeHead(200,{'Content-Type':'application/json'}); return response.end('{"ok":true}'); }
 let raw=''; request.on('data',chunk=>{ raw+=chunk; }); request.on('end',async()=>{
  if(!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
  const body=JSON.parse(raw||'{}');
  const newest=text((body.messages||[]).findLast(message=>message.role==='user')?.content).split('\n').map(line=>line.trim());
  if(body.tools?.length&&newest.includes(`REFUSE ${body.model}`)) {
   kept.push({at:Date.now(),model:body.model??null,refused:true,tools:[],users:[]});
   response.writeHead(429,{'Content-Type':'application/json'});
   return response.end(JSON.stringify({error:{message:'You exceeded your current quota.',type:'insufficient_quota',code:'insufficient_quota'}}));
  }
  const refused=/^ANSWER (\d{3}) (\{.*\})$/.exec((body.messages||[]).flatMap(message=>text(message.content).split('\n')).map(line=>line.trim()).findLast(line=>line.startsWith('ANSWER '))??'');
  if(refused) { response.writeHead(Number(refused[1]),{'Content-Type':'application/json'}); return response.end(refused[2]); }
  const {delay,call,reply,resetsAt}=plan(body.messages||[],body.tools);
  const timing={newest:newest.join('\n'),at:Date.now(),done:null,tools:(body.tools||[]).length};
  timings.push(timing); if(timings.length>500) timings.splice(0,timings.length-500);
  response.on('finish',()=>{ timing.done=Date.now(); });
  const system=text((body.messages||[]).find(message=>message.role==='system')?.content).split('\n');
  bodies.push(raw);
  kept.push({at:Date.now(),model:body.model??null,effort:body.reasoning_effort??body.reasoning?.effort??(body.reasoning?.enabled===false?'none':null),tools:(body.tools||[]).map(tool=>tool.function?.name),last:body.messages?.at(-1),auth:request.headers.authorization||null,
   headings:system.filter(line=>line.startsWith('## ')),roster:system.filter(line=>line.startsWith('- `@')),
   users:(body.messages||[]).filter(message=>message.role==='user').map(message=>text(message.content))});
  if(kept.length>500) kept.splice(0,kept.length-500);
  if(bodies.length>500) bodies.splice(0,bodies.length-500);
  if(resetsAt) {
   response.writeHead(429,{'Content-Type':'application/json'});
   return response.end(JSON.stringify({error:{message:'Rate limit reached for requests',type:'requests',code:'rate_limit_exceeded',resets_at:resetsAt}}));
  }
  const written=summaryPace&&!body.tools?.length?longSummary(body.messages||[]):null;
  if(written) return writeSlowly(response,body,written);
  if(delay) await new Promise(resolve=>setTimeout(resolve,delay*1000));
  const finish=call?'tool_calls':'stop';
  // Usage near what a real provider counts (about four characters a token), so the Engine's context accounting and its
  // compaction see the Conversation's real size.
  const prompt=Math.ceil(raw.length/4);
  const usage={prompt_tokens:prompt,completion_tokens:8,total_tokens:prompt+8};
  const message=call?{role:'assistant',content:null,tool_calls:call}:{role:'assistant',content:reply};
  if(!body.stream) { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message,finish_reason:finish}],usage})); }
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
  chunk([{index:0,delta:call?{role:'assistant',tool_calls:call.map((one,index)=>({index,...one}))}:message,finish_reason:null}]);
  chunk([{index:0,delta:{},finish_reason:finish}]);
  chunk([],{usage});
  response.end('data: [DONE]\n\n');
 });
});
server.listen(8080,'0.0.0.0');
// The Engine's HTTPS proxy for a probe: a CONNECT is the tool's request leaving the Engine, and the tunnel is refused.
server.on('connect',(request,socket)=>{
 tunnels.push(request.url);
 socket.write('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
 socket.destroy();
});
