// Probe of #4198: a tool of a connected App called with no model, from gtmworks, through a route a plugin adds to the
// gateway's own listener. Run it through run.sh.
import { api, docker, engine, main, manage, must, makeProfile, sleep } from '../engine-stack/engine.mjs';

const expect = (what, got, want) => { const said = JSON.stringify(got); const ok = said === JSON.stringify(want); console.log(`${ok ? 'ok ' : 'NOT'} ${what}: ${said}`); if (!ok) throw new Error(`${what}: expected ${JSON.stringify(want)}`); };
const add = async (profile, server) => {
 await must('add the App', manage(`/api/mcp/servers?profile=${profile}`, { method: 'POST', body: { name: server, command: 'python3', args: ['/opt/probe/server.py', profile], auth: 'none', profile } }));
 await must('turn it on', manage(`/api/config?profile=${profile}`, { method: 'PUT', body: { config: { mcp_servers: { [server]: { enabled: true } } } } }));
};
const call = (profile, tool, server = 'standin', options = {}) => api('/appread', { method: 'POST', body: { profile, server, tool }, ...options });
const calls = () => docker('exec', engine.container, 'sh', '-c', 'cat /tmp/probe-app-read.log 2>/dev/null || true').split('\n').filter(Boolean);

await main(async () => {
 console.log(`Engine ${engine.image}`);
 for (const profile of ['alpha', 'beta']) { await makeProfile(profile); await add(profile, 'standin'); }
 await add('alpha', 'other');
 // No Run, no session: the gateway's own reconcile connects the servers.
 const from = Date.now();
 for (;;) {
  const said = await Promise.all(['alpha', 'beta'].map(async one => (await call(one, 'whose')).json));
  if (said.every(one => one?.ok)) break;
  if (Date.now() - from > 180000) throw new Error(`never connected: ${JSON.stringify(said)}`);
  await sleep(2000);
 }
 console.log(`ok  both profiles' App answers ${Math.round((Date.now() - from) / 1000)} s after it was added, with no Run made`);
 expect('alpha\'s own App', (await call('alpha', 'whose')).json, { ok: true, result: '{"owner": "alpha"}' });
 expect('beta\'s own App', (await call('beta', 'whose')).json, { ok: true, result: '{"owner": "beta"}' });
 expect('a server that is not allowed', Object.keys((await call('alpha', 'whose', 'other')).json), ['refused']);
 const before = calls().length;
 const big = (await call('alpha', 'big')).json;
 expect('70 000 characters come back cut and marked', { truncated: big.truncated, text: typeof big.result }, { truncated: true, text: 'string' });
 expect('the App\'s own error', (await call('alpha', 'broken')).json, { ok: false, error: 'broken said no' });
 expect('the allowlist names servers, not tools: the App\'s write tool runs', (await call('alpha', 'write')).json, { ok: true, result: 'write said no' });
 expect('each call reached the App once', calls().length - before, 3);
 expect('a wrong key', (await call('alpha', 'whose', 'standin', { key: 'wrong' })).status, 401);
 expect('no key', (await call('alpha', 'whose', 'standin', { key: '' })).status, 401);
 const control = await must('the management process', manage('/api/plugins/appread/call', { method: 'POST', body: { profile: 'alpha', server: 'standin', tool: 'whose' } }));
 expect('the same call in the management process', JSON.parse(control.raw), { error: 'MCP server \'standin\' is not connected' });
 const runs = await must('sessions', manage('/api/sessions?profile=alpha&limit=5'));
 expect('sessions made in alpha', (runs.sessions ?? runs).length, 0);
 console.log('PROBE PASSED');
});
