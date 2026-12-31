// Probe of #5851: an App whose first connection the Engine lost to its own loop starting late still reaches the
// Agent's private Conversations. Run it through run.sh, which makes that start late every time.
import { randomUUID } from 'node:crypto';
import { docker, engine, main, manage, must, makeProfile, restartEngine, sleep } from '../engine-stack/engine.mjs';
import { engineSocket } from '../../../lib/engine/transport.mjs';

const profile = 'alpha';
const scope = `?profile=${profile}`;
const server = 'standin';
const connection = { address: engine.run, key: engine.key, managementAddress: engine.manage, profile };
const inEngine = command => docker('exec', engine.container, 'sh', '-c', command);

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
// The tool as an Agent reaches it, behind the Engine's tool_search.
const calling = marker => [`CALL tool_search ${JSON.stringify({ queries: ['stamp'] })}`,
 `CALL tool_call ${JSON.stringify({ name: `mcp__${server}__stamp`, arguments: { marker } })}`, `REPLY done ${marker}`].join('\n');

await main(async () => {
 console.log(`Engine ${engine.image}`);
 await makeProfile(profile);
 await must('add the App', manage(`/api/mcp/servers${scope}`, { method: 'POST', body: { name: server, command: 'python3', args: ['/opt/probe/server.py', 'one'], auth: 'none', profile } }));
 await must('turn it on', manage(`/api/config${scope}`, { method: 'PUT', body: { config: { mcp_servers: { [server]: { enabled: true } } } } }));
 // Every process of the Engine meets the App at its own start, with a loop that is late.
 await restartEngine();
 const socket = await openSocket();
 let failed = 0;
 for (const turn of ['first', 'second', 'third']) {
  const marker = `${turn}-${randomUUID().slice(0, 8)}`;
  const { session_id: session } = await socket.call('session.create', { profile, idempotency_key: `gtmworks:${randomUUID()}` });
  await socket.turn(session, calling(marker));
  const called = inEngine('cat /tmp/probe-app.log 2>/dev/null || true').includes(marker);
  if (!called) failed++;
  console.log(`${called ? 'ok ' : 'NOT'} the ${turn} new Conversation after a late start calls the App: ${called ? 'called' : 'no call'}`);
 }
 socket.close();
 console.log(inEngine(`grep -h "half connected" /opt/data/logs/agent.log /opt/data/profiles/*/logs/agent.log 2>/dev/null | sort -u | cut -d' ' -f3- || true`));
 if (failed) throw new Error(`${failed} answers were not the recorded ones`);
 console.log('PROBE PASSED');
});
