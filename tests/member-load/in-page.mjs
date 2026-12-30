// The member-load workload's eyes in each Member's page (#3080), added as an init script (page.addInitScript), so every
// time is read by the browser's own clock as the page draws, not by a test that checks now and then. Nothing of the
// product changes: the script only watches the DOM, the press of Send and the lines the Conversation's live read
// (app/api/conversation-live) brings, which it passes on to the page unchanged unless a fault asks otherwise.
//
// Every time is the epoch in ms (performance.timeOrigin + performance.now()), the clock the test process reads too.
// window.__memberLoad holds:
//   firstReal   the first real message drawn (a person's or an Agent's row read from the Engine; never the placeholder,
//               a row still being sent or the live row of a running Turn)
//   details     the Agent's details drawn (the details panel's tab filled with what its read gave)
//   sendable    the page ready to send: the message box hydrated (React's handlers on it) and writable, and Send's
//               handler in place (#3104). Hydration changes no DOM, so it is looked for every 10 ms until seen.
//   pressed     the last press of Send
//   marks       {[marker]: {own, reply}}: the person's row carrying the marker drawn, and the Agent's finished reply row
//               (`done <marker>`, a row read from the session, not the live words)
//   lines       [{at, kind: 'start'|'end', run, end?}]: a Turn's first view line saying when it began (the Engine began it: its `message.start`
//               reached the page; a placeholder is not a start) and its end line, as the live read brought them
// The fault, the script's argument, is the workload's deliberate check that a delayed or missing event fails the right
// measure: `dropStart` removes every Turn's view lines before the page sees them, `delayEndMs` holds each end line that long,
// and with it every way the finished reply can reach the page sooner: a read of the Conversation's messages that answers
// from the press of Send on (#3239: the sidebar's poll and the live follow start apart, so a read can answer before the
// Turn's first line), while a Turn has begun, or while its end line came and is still held, waits for that end to be let
// through (#3222: the sidebar's poll moving the Conversation's activity made the transcript read the session and draw the
// reply before the held end),
// `delayReadMs` holds each read of the Conversation's messages that long before it is sent (the page's own first read,
// made on the server with the page, is held by holdConversationPages below). `holdLive` (set on the probe
// by the workload, ms) holds the next live read once before it is sent: the recovery check's one delayed read.
/** @param {{dropStart?:boolean,delayEndMs?:number,delayReadMs?:number}} fault */
export function memberLoadProbe(fault) {
 const now=()=>performance.timeOrigin+performance.now();
 const state={firstReal:null,details:null,sendable:null,pressed:null,marks:{},lines:[],holdLive:0};
 const held=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 // delayEndMs: the Turns begun on this page whose end line is not yet let through, and the reads waiting for them. An end
 // line naming no Turn (`none`, `closed`) ends every Turn, and a live read that closes, fails or is cancelled ends those it
 // began, so a Turn whose end never comes cannot hold the page's reads for good. A press of Send counts as a Turn
 // (`pressed`) until its first `began` line or an end line comes (#3239), never a live read's close: following the sent
 // Turn cancels the read open before it. A press that starts no Turn is released by the next end line. Only messages
 // reads wait, never a live read.
 const running=new Set(); let waiting=[]; const pressed=Symbol('pressed');
 const ended=runs=>{ for(const run of runs) running.delete(run); if(!running.size) { for(const resolve of waiting) resolve(); waiting=[]; } };
 const turnsEnded=()=>running.size?new Promise(resolve=>waiting.push(resolve)):Promise.resolve();
 const messagesRead=url=>url.includes('/api/conversations?')&&url.includes('intent=read');
 Object.defineProperty(window,'__memberLoad',{value:state,configurable:true});
 const real='.turns li.msg[data-author]:not([data-live]):not(.is-sending)';
 const look=()=>{
  if(state.firstReal===null&&document.querySelector(real)) state.firstReal=now();
  if(state.details===null) { const panel=document.getElementById('dp-panel'); if(panel&&panel.textContent.trim()) state.details=now(); }
  const markers=Object.keys(state.marks);
  if(!markers.length) return;
  const rows=[...document.querySelectorAll('.turns li.msg[data-author]:not([data-live])')];
  for(const marker of markers) {
   const mark=state.marks[marker];
   if(mark.own===null&&rows.some(row=>row.dataset.author==='person'&&row.textContent.includes(marker))) mark.own=now();
   if(mark.reply===null&&rows.some(row=>row.dataset.author==='agent'&&row.dataset.reply!==undefined&&row.textContent.includes(`done ${marker}`))) mark.reply=now();
  }
 };
 new MutationObserver(look).observe(document,{childList:true,subtree:true,characterData:true});
 const hydrated=node=>!!node&&Object.getOwnPropertyNames(node).some(name=>name.startsWith('__reactProps$'));
 const ready=setInterval(()=>{
  const box=document.querySelector('.composer__input'); const send=document.querySelector('.composer__send');
  if(hydrated(box)&&!box.readOnly&&!box.disabled&&hydrated(send)) { state.sendable=now(); clearInterval(ready); }
 },10);
 // The press, read before the page's own handler runs.
 const press=()=>{ state.pressed=now(); if(fault.delayEndMs) running.add(pressed); };
 document.addEventListener('click',event=>{ if(event.target instanceof Element&&event.target.closest('.composer__send')) press(); },{capture:true});
 document.addEventListener('keydown',event=>{ if(event.key==='Enter'&&!event.shiftKey&&event.target instanceof Element&&event.target.closest('.composer')) press(); },{capture:true});
 const fetched=window.fetch.bind(window);
 window.fetch=async(input,init)=>{
  const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  if(fault.delayReadMs&&messagesRead(url)) await held(fault.delayReadMs);
  if(state.holdLive&&url.includes('/api/conversation-live')&&!url.includes('subagents=1')) { const ms=state.holdLive; state.holdLive=0; await held(ms); }
  const response=await fetched(input,init);
  if(fault.delayEndMs&&messagesRead(url)) await turnsEnded();
  if(!url.includes('/api/conversation-live')||url.includes('subagents=1')||!response.body) return response;
  const reader=response.body.getReader(); const decoder=new TextDecoder(); const encoder=new TextEncoder();
  let buffer=''; const started=new Set();
  const stream=new ReadableStream({
   async pull(controller) {
    let read;
    try { read=await reader.read(); } catch(error) { ended(started); throw error; }
    const {done,value}=read;
    if(done) { if(buffer) controller.enqueue(encoder.encode(buffer)); controller.close(); ended(started); return; }
    buffer+=decoder.decode(value,{stream:true});
    for(let at=buffer.indexOf('\n');at>=0;at=buffer.indexOf('\n')) {
     const text=buffer.slice(0,at+1); buffer=buffer.slice(at+1);
     let line=null; try { line=JSON.parse(text); } catch { /* passed on as it came */ }
     // A change of a view this page was never given (#5542) is lost with it.
     if(fault.dropStart&&line&&'change' in line) continue;
     if(line&&typeof line.run==='string'&&Array.isArray(line.steps)) {
      if(fault.dropStart) continue;
      // The view the route sends a waiting send before its Turn begins has no `began` (lib/conversation-live.mjs):
      // a placeholder, not a start. The first view that says when the Turn began is its start.
      if(typeof line.began==='number'&&!started.has(line.run)) { started.add(line.run); state.lines.push({at:now(),kind:'start',run:line.run}); if(fault.delayEndMs) { running.add(line.run); running.delete(pressed); } }
     }
     else if(line&&typeof line.end==='string') {
      const run=typeof line.run==='string'?line.run:null;
      state.lines.push({at:now(),kind:'end',run,end:line.end});
      // The end let through first, then the reads it held: a read cancelled meanwhile still lets them go.
      if(fault.delayEndMs) { if(run!==null) running.add(run); await held(fault.delayEndMs); try { controller.enqueue(encoder.encode(text)); } finally { ended(run===null?[...running]:[run,pressed]); } continue; }
     }
     controller.enqueue(encoder.encode(text));
    }
   },
   cancel(reason) { ended(started); return reader.cancel(reason); },
  });
  return new Response(stream,{status:response.status,statusText:response.statusText,headers:response.headers});
 };
}

// The delayed read's other half (#3028): a private Conversation's first messages come with its page, read on the server, so
// the fault holds each such page that long before it is asked for, its first byte held with it. Run in the test process.
/** @param {import('@playwright/test').BrowserContext} context @param {number} ms */
export async function holdConversationPages(context,ms) {
 await context.route(url=>/^\/c\/[^/]+\/conversations\/[^/]+$/.test(url.pathname),async route=>{
  if(route.request().resourceType()==='document') await new Promise(resolve=>setTimeout(resolve,ms));
  await route.fallback();
 });
}
