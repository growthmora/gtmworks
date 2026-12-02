import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { deleteSession, exportSession } from '../lib/engine/sessions.mjs';

// #1261 on the fake Engine server, which deletes and exports a session as the pinned release does
// (docs/engine-probes/session-delete.md): the delete on the API listener with the profile's key, the export on the
// management listener, the Engine's own document handed on as it wrote it.
const profile='co-delete';
const connection=(/** @type {Awaited<ReturnType<typeof fakeHermes>>} */ fake)=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key});

test('deleting a Conversation deletes its session on its Agent\'s profile, with its key, and a session already gone is deleted too',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('session-1',{profile,messages:[{role:'user',content:'Plan the launch'}]});
  assert.equal(await deleteSession(connection(fake),'session-1'),'deleted');
  assert.deepEqual(fake.settings.sessionDeletes,[{profile,session:'session-1',authorization:`Bearer ${fake.settings.key}`}]);
  assert.equal(fake.settings.sessions.has('session-1'),false);
  assert.equal(await deleteSession(connection(fake),'session-1'),'deleted','a delete already taken has nothing left to remove');
  fake.settings.sessions.set('session-other',{profile:'someone-else',messages:[]});
  assert.equal(await deleteSession(connection(fake),'session-other'),'deleted','another profile\'s session is not this profile\'s to remove');
  assert.equal(fake.settings.sessions.has('session-other'),true);
  fake.settings.unknownProfiles.push('gone-profile');
  assert.equal(await deleteSession({...connection(fake),profile:'gone-profile'},'session-1'),'deleted','a profile the Engine no longer knows holds nothing');
 } finally { await fake.close(); }
});

test('a Run still open refuses the delete and keeps the session; a refused key, an Engine that does not answer and a name that is no session id change nothing',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('session-1',{profile,messages:[]});
  fake.settings.sessionsBusy.add(`${profile}:session-1`);
  assert.equal(await deleteSession(connection(fake),'session-1'),'busy');
  assert.equal(fake.settings.sessions.has('session-1'),true);
  fake.settings.sessionsBusy.clear();
  assert.equal(await deleteSession({...connection(fake),key:'wrong'},'session-1'),'refused');
  fake.settings.sessionDeleteStatus=503;
  assert.equal(await deleteSession(connection(fake),'session-1'),'unreachable');
  fake.settings.sessionDeleteStatus=null;
  const asked=fake.settings.sessionDeletes.length;
  assert.equal(await deleteSession(connection(fake),'../etc'),'unreachable');
  assert.equal(fake.settings.sessionDeletes.length,asked,'never sent');
  assert.equal(fake.settings.sessions.has('session-1'),true);
 } finally { await fake.close(); }
 assert.equal(await deleteSession(connection(fake),'session-1'),'unreachable','an Engine that is down');
});

test('a 404 that is not the Engine\'s own "nothing here" removes nothing in gtmworks',async()=>{
 const {createServer}=await import('node:http');
 const server=createServer((_request,response)=>{ response.writeHead(404,{'Content-Type':'text/plain'}); response.end('Not Found'); });
 await new Promise(done=>server.listen(0,'127.0.0.1',()=>done(undefined)));
 try {
  const port=/** @type {import('node:net').AddressInfo} */(server.address()).port;
  assert.equal(await deleteSession({address:`http://127.0.0.1:${port}`,profile,key:'k'},'session-1'),'unreachable');
 } finally { server.close(); }
});

test('exporting a Conversation gives the Engine\'s own export of its session, and nothing for one it does not hold',async()=>{
 const fake=await fakeHermes();
 try {
  const messages=[{role:'user',content:'Plan the launch'},{role:'assistant',tool_calls:[{function:{name:'skills_list',arguments:'{}'}}]},{role:'tool',tool_name:'skills_list',content:'{}'},{role:'assistant',content:'Done.'}];
  fake.settings.sessions.set('session-1',{profile,messages});
  const read=await exportSession(connection(fake),'session-1');
  assert.equal(read.state,'found');
  const file=JSON.parse(new TextDecoder().decode(/** @type {any} */(read).body));
  assert.equal(file.id,'session-1');
  assert.deepEqual(file.messages,messages,'every message, as the Engine wrote it');
  assert.deepEqual(await exportSession(connection(fake),'session-gone'),{state:'missing'});
  assert.deepEqual(await exportSession({...connection(fake),profile:'someone-else'},'session-1'),{state:'missing'});
  assert.deepEqual(await exportSession({...connection(fake),key:'wrong'},'session-1'),{state:'refused'});
  fake.settings.sessionExportStatus=503;
  assert.deepEqual(await exportSession(connection(fake),'session-1'),{state:'unreachable'});
 } finally { await fake.close(); }
});
