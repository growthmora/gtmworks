import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { importSessions, readSessionList, readSessionMessages, readSessionRecord } from '../lib/engine/sessions.mjs';
import { findBotChat, heldBotChat } from '../lib/engine/bot-chat.mjs';

// #3921 on the fake Engine server: the pinned Engine's own management route POST /api/sessions/import
// (hermes_cli/web_routers/sessions.py import_sessions_endpoint, web_models.py SessionImport) writes a whole session with
// its messages, no model; a fixed id makes a retry skip the row, and a session titled Bot Chat is found as the profile's
// Team chat and accepts a Run on the Run API.
const profile='co-copperleaf';
const connection=(/** @type {Awaited<ReturnType<typeof fakeHermes>>} */ fake)=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key});

test('session.import writes whole past sessions, keeps a fixed id on retry, and a Bot Chat accepts a Run',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const started=Math.floor(Date.parse('2026-12-19T14:00:00Z')/1000);
  const session={id:'copperleaf-team-chat',title:'Bot Chat',source:'cli',model_config:{follow_profile_config:true},started_at:started,
   messages:[
    {role:'user',content:'Message from Maya Chen: Morning Lead.',platform_message_id:'bot:0123456789abcdef0123456789abcdef',timestamp:started},
    {role:'assistant',content:'Morning Maya.',timestamp:started+180},
   ]};
  const first=await importSessions(connection(fake),{requestId:'seed-import-1',expectedRevision:0,sessions:[session]});
  assert.deepEqual(first,{state:'imported',session:session.id,imported:1,skipped:0});
  assert.equal(fake.settings.sessions.get(session.id)?.profile,profile);
  assert.equal(fake.settings.sessions.get(session.id)?.messages.length,2);
  assert.equal(fake.settings.sessionTitles.get(`${profile}:${session.id}`),'Bot Chat');
  const found=await findBotChat(connection(fake));
  assert.deepEqual(found,{state:'found',session:session.id,created:false});
  assert.equal((await heldBotChat(connection(fake))).state,'found');
  const listed=await readSessionList(connection(fake));
  assert.equal(listed.state,'found');
  assert.equal(listed.sessions?.[0]?.title,'Bot Chat');
  const read=await readSessionMessages(connection(fake),session.id);
  assert.equal(read.state,'found');
  assert.equal(read.messages?.[0]?.platform_message_id,'bot:0123456789abcdef0123456789abcdef');
  assert.equal((await readSessionRecord(connection(fake),session.id)).state,'found');
  const again=await importSessions(connection(fake),{requestId:'seed-import-1',expectedRevision:0,sessions:[session]});
  assert.equal(again.state,'imported');
  assert.equal(again.imported,0);
  assert.equal(again.skipped,1);
  assert.equal(fake.settings.sessions.get(session.id)?.messages.length,2,'the retry kept the one copy');
  const run=await fetch(`${fake.address}/p/${profile}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${fake.settings.key}`,'content-type':'application/json'},body:JSON.stringify({session_id:session.id,input:'Message from Maya Chen: One more thing.'})});
  assert.equal(run.status,202,'the imported Bot Chat accepts a Run, no model call');
  assert.equal(fake.settings.modelCalls.length,0);
 } finally { await fake.close(); }
});
