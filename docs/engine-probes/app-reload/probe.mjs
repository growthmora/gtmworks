// Probe of #2253 and #4450: an App added to, removed from or saved again for an Agent reaches its open Conversations on
// their next turn, with no new Conversation, and a server saved again under the same name runs with its new arguments.
// Three kinds of open Conversation are asked, each made exactly as gtmworks makes it, because the Engine holds each one's
// tools somewhere else: a private Conversation (the management socket's session.create, lib/engine/turns/open.mjs), the
// Team chat (lib/engine/bot-chat.mjs, called here) and a Run's session. Run it through run.sh, which stands up the
// throwaway Engine of engine-stack/ with gtmworks's plugin mounted and enabled and this folder's server.py as the App.
import { randomUUID } from 'node:crypto';
import { docker, engine, main, manage, must, makeProfile, restartEngine, sleep, startRun, waitRun } from '../engine-stack/engine.mjs';
import { engineSocket } from '../../../lib/engine/transport.mjs';
import { openBotChat, sendBotChat } from '../../../lib/engine/bot-chat.mjs';

const profile = 'alpha';
const scope = `?profile=${profile}`;
const server = 'standin';
const connection = { address: engine.run, key: engine.key, managementAddress: engine.manage, profile };
const proofs = () => docker('exec', engine.container, 'sh', '-c', 'cat /tmp/probe-app.log 2>/dev/null || true')
 .split('\n').filter(Boolean)
 .map(line => { const [marker, argv, pid] = line.split(' '); return {marker, argv, pid}; });
const proofOf = marker => proofs().find(one => one.marker === marker);
// Every line is printed before the probe fails, so one run shows each kind of Conversation's answer.
let failed = 0;
const expect = (what, got, want) => { const ok = got === want; if (!ok) failed++; console.log(`${ok ? 'ok ' : 'NOT'} ${what}: ${got}${ok ? '' : ` (expected ${want})`}`); };

// An App added as gtmworks adds it (lib/engine/apps.mjs saveCommandServer): the server through the Engine's own route,
// then turned on in the profile's config.
async function add(arg) {
 await must('add the App', manage(`/api/mcp/servers${scope}`, { method: 'POST', body: { name: server, command: 'python3', args: ['/opt/probe/server.py', arg], auth: 'none', profile } }));
 await must('turn it on', manage(`/api/config${scope}`, { method: 'PUT', body: { config: { mcp_servers: { [server]: { enabled: true } } } } }));
}
const remove = () => must('remove the App', manage(`/api/mcp/servers/${server}${scope}`, { method: 'DELETE' }));
const ask = () => must('ask the reload', manage(`/api/plugins/gtmworks/server-restarts${scope}`, { method: 'POST', body: { server } }));

// The management socket a private Conversation lives on: calls answered by id, a turn ended by its message.complete.
async function openSocket() {
 const ws = engineSocket(connection, { path: '/api/ws', search: { token: engine.key } });
 const waiting = new Map(); const events = []; let id = 0;
 const ready = new Promise((resolve, reject) => {
  ws.addEventListener('error', () => reject(new Error('socket error')));
  ws.addEventListener('message', message => {
   const frame = JSON.parse(message.data);
   if (frame.method === 'event') { events.push(frame.params); if (frame.params?.type === 'gateway.ready') resolve(); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call = (method, params) => new Promise((resolve, reject) => {
  const at = ++id;
  waiting.set(at, frame => frame.error ? reject(new Error(`${method}: ${JSON.stringify(frame.error)}`)) : resolve(frame.result));
  ws.send(JSON.stringify({ jsonrpc: '2.0', id: at, method, params }));
  setTimeout(() => { if (waiting.delete(at)) reject(new Error(`${method}: no answer`)); }, 60000).unref();
 });
 await ready;
 await call('client.capabilities', { server_requests: true });
 const ends = live => events.filter(event => event.session_id === live && event.type === 'message.complete').length;
 const turn = async (live, text) => {
  const before = ends(live);
  await call('prompt.submit', { session_id: live, text });
  for (const until = Date.now() + 60000; ends(live) <= before; await sleep(50)) if (Date.now() > until) throw new Error('a private turn did not end');
 };
 return { call, turn, close: () => ws.close() };
}
const ended = async run => {
 const end = await waitRun(profile, run, { timeout: 60000 });
 if (end.status !== 'completed') throw new Error(`Run ${run}: ${JSON.stringify(end).slice(0, 400)}`);
};
const runTurn = async (session, text) => ended((await startRun(profile, text, { session_id: session })).run_id);
const chatTurn = async (session, input) => {
 const run = await sendBotChat(connection, { session, input, idempotencyKey: randomUUID() });
 if (typeof run !== 'string') throw new Error(`the Team chat's Run: ${JSON.stringify(run)}`);
 await ended(run);
};
// The tool as an Agent reaches it: the Engine keeps an App's tools behind its tool_search, as it does on an install, so the
// model searches for it and then calls it through the Engine's tool_call.
const calling = marker => [`CALL tool_search ${JSON.stringify({ queries: ['stamp'] })}`,
 `CALL tool_call ${JSON.stringify({ name: `mcp__${server}__stamp`, arguments: { marker } })}`, `REPLY done ${marker}`].join('\n');
// The model the fake provider was asked for on the turn that holds a marker.
const modelOf = async marker => (await (await fetch(`${process.env.MODEL_ADDRESS}/requests`)).json())
 .find(request => request.tools.length && request.users.some(text => text.includes(marker)))?.model;

await main(async () => {
 console.log(`Engine ${engine.image}`);
 await makeProfile(profile);

 // 1. Every kind of Conversation is open before the App exists. A second private one has a model picked for it alone.
 let socket = await openSocket();
 const create = () => socket.call('session.create', { profile, idempotency_key: `gtmworks:${randomUUID()}` });
 const mine = await create(); const picked = await create();
 await socket.turn(mine.session_id, 'REPLY opened');
 await socket.turn(picked.session_id, 'REPLY opened');
 await socket.call('config.set', { session_id: picked.session_id, key: 'model', value: 'fake-model-b', confirm_expensive_model: true });
 const chat = await openBotChat(connection, { name: 'Probe' });
 if (chat.state !== 'found') throw new Error(`the Team chat: ${JSON.stringify(chat)}`);
 await chatTurn(chat.session, 'REPLY opened');
 const run = `conv-${randomUUID()}`;
 await runTurn(run, 'REPLY opened');
 const open = {
  'the private Conversation': text => socket.turn(mine.session_id, text),
  'the private Conversation with its own model': text => socket.turn(picked.session_id, text),
  'the Team chat': text => chatTurn(chat.session, text),
  'the Run\'s session': text => runTurn(run, text),
 };
 const each = async (step, want) => {
  const pids = {};
  for (const [name, turn] of Object.entries(open)) {
   const marker = `${step}-${randomUUID().slice(0, 8)}`;
   await turn(calling(marker));
   const proof = proofOf(marker);
   expect(`${step}: ${name}'s next turn calls the server with`, proof?.argv ?? 'no call', want);
   pids[name] = proof?.pid;
   if (name.endsWith('own model')) expect(`${step}: its own model is kept`, await modelOf(marker), 'fake-model-b');
  }
  return pids;
 };

 // 2. The App is added while they are open. The next turn of each has its tool.
 await add('one'); await ask();
 const added = await each('added', 'argv=["one"]');

 // 3. It is removed and added again under the same name with another argument. The next turn's server is the new one.
 await remove(); await add('two'); await ask();
 const changed = await each('changed', 'argv=["two"]');
 expect('changed: every server is a new process', Object.keys(open).every(name => added[name] && changed[name] && added[name] !== changed[name]), true);

 // 4. A Conversation opened after the change has it too, and the Engine's connected tools agree.
 const marker = `fresh-${randomUUID().slice(0, 8)}`;
 await runTurn(`conv-${randomUUID()}`, calling(marker));
 expect('a Conversation opened after the change calls the server with', proofOf(marker)?.argv, 'argv=["two"]');
 const tested = await must('test the App', manage(`/api/mcp/servers/${server}/test${scope}`, { method: 'POST' }));
 const names = Array.isArray(tested.tools) ? tested.tools.map(one => typeof one === 'string' ? one : one?.name) : [];
 expect('the App\'s own Test lists stamp', names.includes('stamp'), true);

 // 5. The Engine restarts, with nothing asked since: chats that were open before the App was added still have it.
 socket.close();
 await restartEngine();
 socket = await openSocket();
 for (const session of [mine, picked]) session.session_id = (await socket.call('session.resume', { session_id: session.stored_session_id, profile })).session_id;
 await each('restarted', 'argv=["two"]');

 // 6. Removed, the next turn of each cannot call it any more.
 await remove(); await ask();
 await each('removed', 'no call');
 socket.close();
 if (failed) throw new Error(`${failed} answers were not the recorded ones`);
 console.log('PROBE PASSED');
});
