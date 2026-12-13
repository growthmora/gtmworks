import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memberLoadProbe } from './member-load/in-page.mjs';

// #3239: the member-load probe's held end (`delayEndMs`, #3222) holds every read of the Conversation's messages that could
// draw the finished reply before the held end line reaches the page. Driven here with a stubbed page and `fetch`, so the
// two paths the 20-repeat browser run never meets are met on purpose: a messages read answered after the press of Send
// but before the Turn's first `began` line, and a live body whose read fails after a `began` line.
const messages='/api/conversations?company=acme&conversation=c1&intent=read&offset=0&limit=50';
const live='/api/conversation-live?company=acme&conversation=c1';
const encoder=new TextEncoder();
const line=value=>encoder.encode(`${JSON.stringify(value)}\n`);
const decoded=async read=>JSON.parse(new TextDecoder().decode((await read).value));

// A page with no DOM to draw, a Send to press, and a live body the test feeds line by line (or fails).
const stubbedPage=t=>{
 const saved={window:globalThis.window,document:globalThis.document,MutationObserver:globalThis.MutationObserver,Element:globalThis.Element,setInterval:globalThis.setInterval};
 const timers=[]; const clicks=[]; let feed;
 class Element { closest() { return this; } }
 const body=new ReadableStream({start(controller) { feed=controller; }});
 globalThis.Element=Element;
 globalThis.MutationObserver=class { observe() {} };
 globalThis.setInterval=(fn,ms)=>{ const id=saved.setInterval(fn,ms); timers.push(id); return id; };
 globalThis.document={querySelector:()=>null,querySelectorAll:()=>[],getElementById:()=>null,addEventListener:(type,fn)=>{ if(type==='click') clicks.push(fn); }};
 let follows=0; // the first live read is the one fed; a later one is an empty follow
 globalThis.window={fetch:async url=>!url.startsWith('/api/conversation-live')?new Response('[]'):new Response(follows++?'':body)};
 t.after(()=>{ for(const id of timers) clearInterval(id); Object.assign(globalThis,saved); });
 memberLoadProbe({delayEndMs:100});
 return {fetch:window.fetch,feed,press:()=>{ for(const fn of clicks) fn({target:new Element()}); }};
};
const settled=(promise,ms)=>Promise.race([promise.then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),ms))]);

test('a messages read answered after Send is pressed waits for the held end, though the Turn\'s first line has not come',async t=>{
 const {fetch,feed,press}=stubbedPage(t);
 const follow=await fetch(live);
 const reader=follow.body.getReader();
 press();
 // The live follow itself is never held: the page needs it to see the Turn at all.
 assert.equal(await settled(fetch(live).then(response=>response.body.cancel()),200),true);
 const read=fetch(messages);
 assert.equal(await settled(read,100),false,'a messages read before the first `began` line drew the reply ahead of the held end');
 feed.enqueue(line({run:'r1',steps:[],began:1}));
 feed.enqueue(line({run:'r1',end:'ended'}));
 assert.ok((await decoded(reader.read())).began);
 const end=reader.read();
 // Held while the end is held (100 ms): a shorter wait finds it still waiting.
 assert.equal(await settled(read,20),false);
 assert.equal((await decoded(end)).end,'ended');
 assert.equal(await settled(read,200),true,'the end let through releases the read');
});

test('a live body whose read fails after a Turn began lets the messages reads go',async t=>{
 const {fetch,feed}=stubbedPage(t);
 const reader=(await fetch(live)).body.getReader();
 feed.enqueue(line({run:'r1',steps:[],began:1}));
 await reader.read();
 feed.error(new Error('the connection dropped'));
 await assert.rejects(reader.read(),/the connection dropped/);
 assert.equal(await settled(fetch(messages),200),true,'a failed live read kept every later messages read held');
});
