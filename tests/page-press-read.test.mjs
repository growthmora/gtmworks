import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { pressMark } from '../lib/page-press.mjs';
import { outsideAssistantMark, teamChatHead } from '../lib/outside-assistant-mark.mjs';

// #4565: a press is drawn with its button's words under the name of the person who pressed, and the page they were on, in both
// kinds of chat, never with the marker line it is stored under.
// The readers import their neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');
const {drawn}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');

const said=(content,id=1)=>({role:'user',content,id,timestamp:1700000000+id});
const reply={role:'assistant',content:'Done.',finish_reason:'stop',id:9,timestamp:1700000009};
const inPrivate=content=>pageMessages([said(content),reply],[],[],'Lead',{profile:'co-test',socket:true},true)[0];
const inTeam=content=>drawn({messages:[said(content),reply],context:[said(content),reply],from:0,newest:true,names:new Map(),agentName:'Lead',agents:new Map(),waits:new Map(),files:teamFiles('co-test')})[0];

test('a press is read as its words and its page, in a private Conversation and in a Team chat',()=>{
 for(const read of [inPrivate(`${pressMark('café.html')}\nPick B\nand go`),inTeam(`${teamChatHead('Omar')}${pressMark('café.html')}\nPick B\nand go`)])
  assert.deepEqual([read.author,read.body,read.pressed,read.via],['person','Pick B\nand go','café.html',undefined]);
});

test('no other message is read as a press, and an Outside assistant\'s own words stay whole',()=>{
 for(const words of ['Pick B',`Why ${pressMark('a')}\nx`]) { assert.equal(inPrivate(words).pressed,undefined); assert.equal(inTeam(`${teamChatHead('Omar')}${words}`).pressed,undefined); }
 const assistant=inPrivate(`${outsideAssistantMark('Claude')}\n${pressMark('a')}\nx`);
 assert.deepEqual([assistant.via,assistant.pressed,assistant.body],['Claude',undefined,`${pressMark('a')}\nx`]);
});
