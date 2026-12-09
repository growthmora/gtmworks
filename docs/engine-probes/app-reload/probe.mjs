// Probe of #2253: an App added to, removed from or saved again for an Agent reaches its open Conversation on the next
// turn, with no new Conversation, and a server saved again under the same name runs with its new arguments. Run it
// through run.sh, which stands up the throwaway Engine of engine-stack/ with gtmworks's plugin mounted and enabled and
// this folder's server.py as the App.
import { randomUUID } from 'node:crypto';
import { docker, engine, main, manage, must, makeProfile, startRun, waitRun } from '../engine-stack/engine.mjs';

const profile = 'alpha';
const scope = `?profile=${profile}`;
const server = 'standin';
const proofs = () => docker('exec', engine.container, 'sh', '-c', 'cat /tmp/probe-app.log 2>/dev/null || true')
 .split('\n').filter(Boolean)
 .map(line => { const [marker, argv, pid] = line.split(' '); return {marker, argv, pid}; });
const proofOf = marker => proofs().find(one => one.marker === marker);
const expect = (what, got, want) => { const ok = got === want; console.log(`${ok ? 'ok ' : 'NOT'} ${what}: ${got}`); if (!ok) throw new Error(`${what}: expected ${want}`); };

// An App added as gtmworks adds it (lib/engine/apps.mjs saveCommandServer): the server through the Engine's own route,
// then turned on in the profile's config.
async function add(arg) {
 await must('add the App', manage(`/api/mcp/servers${scope}`, { method: 'POST', body: { name: server, command: 'python3', args: ['/opt/probe/server.py', arg], auth: 'none', profile } }));
 await must('turn it on', manage(`/api/config${scope}`, { method: 'PUT', body: { config: { mcp_servers: { [server]: { enabled: true } } } } }));
}
const remove = () => must('remove the App', manage(`/api/mcp/servers/${server}${scope}`, { method: 'DELETE' }));
const ask = () => must('ask the reload', manage(`/api/plugins/gtmworks/server-restarts${scope}`, { method: 'POST', body: { server } }));
const turn = async (session, text) => {
 const run = await startRun(profile, text, { session_id: session });
 const ended = await waitRun(profile, run.run_id, { timeout: 180000 });
 if (ended.status !== 'completed') throw new Error(`Run ${run.run_id}: ${JSON.stringify(ended).slice(0, 400)}`);
 return ended;
};
const stamp = (session, marker) => turn(session, `CALL mcp__${server}__stamp ${JSON.stringify({ marker })}\nREPLY done ${marker}`);
const called = async (session, marker) => {
 await stamp(session, marker);
 const proof = proofOf(marker);
 if (!proof) throw new Error(`Run ${marker} called no tool: ${docker('exec', engine.container, 'sh', '-c', 'tail -n 30 /opt/data/logs/*.log 2>/dev/null || true')}`);
 return proof;
};

await main(async () => {
 console.log(`Engine ${engine.image}`);
 await makeProfile(profile);
 // The tool is offered by name, so the fake model calls it directly; tool_search would defer it behind a lookup.
 await must('tool search off', manage(`/api/config${scope}`, { method: 'PUT', body: { config: { tools: { tool_search: { enabled: false } } } } }));
 // 1. A Conversation is open before the App exists.
 const conversation = `conv-${randomUUID()}`;
 await turn(conversation, 'REPLY opened');

 // 2. The App is added while it is open. The next turn, on that same Conversation, has its tool.
 await add('one');
 await ask();
 const added = await called(conversation, 'added');
 expect('the open Conversation\'s next turn calls the added server with', added.argv, 'argv=["one"]');

 // 3. It is removed and added again under the same name with one more argument. The next turn's server is the new one.
 await remove();
 await add('two');
 await ask();
 const changed = await called(conversation, 'changed');
 expect('after Remove and Add the same Conversation calls the server with', changed.argv, 'argv=["two"]');
 console.log(`ok  a new server process (${added.pid} -> ${changed.pid})`);
 if (added.pid === changed.pid) throw new Error('the server was not restarted');

 // 4. A Conversation opened after the change has it too, and the Engine's connected tools agree.
 const fresh = `conv-${randomUUID()}`;
 const again = await called(fresh, 'fresh');
 expect('a Conversation opened after the change calls the server with', again.argv, 'argv=["two"]');
 const tested = await must('test the App', manage(`/api/mcp/servers/${server}/test${scope}`, { method: 'POST' }));
 const names = Array.isArray(tested.tools) ? tested.tools.map(one => typeof one === 'string' ? one : one?.name) : [];
 console.log(`ok  Connected tools lists ${JSON.stringify(names)}`);
 if (!names.includes('stamp')) throw new Error('the App\'s own test does not list stamp');

 // 5. Removed, the next turn of the same Conversation cannot call it any more.
 await remove();
 await ask();
 const lost = await startRun(profile, `CALL mcp__${server}__stamp {"marker":"gone"}\nREPLY done`, { session_id: conversation });
 await waitRun(profile, lost.run_id, { timeout: 180000 });
 if (proofOf('gone')) throw new Error('the removed server was still called');
 console.log('ok  the removed server is no longer a tool of the open Conversation');
 console.log('PROBE PASSED');
});
