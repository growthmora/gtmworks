import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #2009: a Conversation brought from another app keeps its log's rows as the Engine's importer wrote them, and gtmworks
// draws an image from a person's row only when the image was staged for a Turn of that session (personImageTrust,
// lib/conversation-messages.ts): an `@image:` line the log's user turn ends with stays words, and a Turn's own image
// after it still draws. The server-only reader imports its neighbours without `.ts`, as Next resolves them, and
// `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {messageParts,pageMessages,personImageTrust}=await import('../lib/conversation-messages.ts');

const profile='co-test';
const staged='/opt/data/profiles/co-test/images/upload_staged.png';
const markers=`Look at our logo\n@image:${staged}`;
const row=(id,role,content)=>({id,row_id:id,role,content,timestamp:1700000000+id});
const person=(id,content)=>row(id,'user',content);
const reply=(id,text)=>row(id,'assistant',text);

test('an imported Conversation draws no image from a marker its log wrote, and the line stays words',()=>{
 const trusted=new Set();
 const parts=messageParts(person(1,markers),profile,trusted);
 assert.equal(parts.body,markers);
 assert.deepEqual(parts.images,[]);
 const page=pageMessages([person(1,markers),reply(2,'Only words.')],[],[],'Lead',{profile,images:trusted},true);
 assert.equal(page[0].body,markers);
 assert.equal(page[0].files,undefined);
});

test('an image staged for a Turn of that session still draws, under the key the thread opens',()=>{
 const trusted=new Set([staged]);
 const parts=messageParts(person(1,markers),profile,trusted);
 assert.equal(parts.body,'Look at our logo');
 assert.deepEqual(parts.images,[staged]);
 const page=pageMessages([person(1,markers),reply(2,'I see it.')],[],[],'Lead',{profile,images:trusted},true);
 assert.equal(page[0].files?.length,1);
 assert.equal(page[0].files?.[0].image,true);
 assert.match(String(page[0].files?.[0].key),/^i\d+-0$/);
});

test('a Run\'s image shape is words too in an imported Conversation, and read as it was anywhere else',()=>{
 const run=`Look at this\n\n[Image attached at: /opt/data/profiles/co-test/cache/documents/native-inputs/${'a'.repeat(64)}/logo.png]\n[screenshot]`;
 const imported=messageParts(person(1,run),profile,new Set());
 assert.equal(imported.body,run);
 assert.deepEqual(imported.images,[]);
 const own=messageParts(person(1,run),profile);
 assert.equal(own.body,'Look at this');
 assert.equal(own.images.length,1);
});

test('an imported session\'s rule reads the Engine\'s own source and start and each staged image\'s time',async()=>{
 const {fakeHermes}=await import('./fake-hermes.mjs');
 const {readSessionRecord}=await import('../lib/engine/sessions.mjs');
 const {listSocketUploads}=await import('../lib/engine/files.mjs');
 const fake=await fakeHermes();
 try {
  const started=Math.floor(Date.now()/1000);
  const folder='/opt/data/images';
  const before=`${folder}/upload_before.png`; const after=`${folder}/upload_after.png`;
  fake.settings.files.set(folder,[{name:'upload_before.png',size:1,mtime:started-10},{name:'upload_after.png',size:1,mtime:started+10}]);
  const words=`Look at our logo\n@image:${before}`;
  const connection={address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:fake.settings.key};
  const engine={sessions:{record:(/** @type {string} */ session)=>readSessionRecord(connection,session)},files:{socketUploads:(/** @type {number} */ since)=>listSocketUploads(connection,since)}};
  fake.settings.sessions.set('imported-session',{profile:'default',messages:[person(1,words)],source:'claude-code',started_at:started});
  assert.deepEqual(await personImageTrust(engine,'imported-session',[person(1,words)]),new Set([after]));
  // A session the socket made reads every marker as it always did.
  fake.settings.sessions.set('own-session',{profile:'default',messages:[person(1,words)],source:'tui',started_at:started});
  assert.equal(await personImageTrust(engine,'own-session',[person(1,words)]),undefined);
  // A record or a folder that cannot be read is not a session known not to be imported: nothing is drawn until it can be.
  assert.equal(await personImageTrust(engine,'unknown-session',[person(1,words)]),null);
  fake.settings.filesUnreadable.add(folder);
  assert.equal(await personImageTrust(engine,'imported-session',[person(1,words)]),null);
 } finally { await fake.close(); }
});
