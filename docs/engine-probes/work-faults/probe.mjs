// Probe of #4440: what stands failed in an Agent's work, as gtmworks's plugin tells it from the gateway's own process
// (lib/engine/gtmworks-plugin/work_faults.py): Apps, Routines and outside requests. Run it through run.sh.
import { createHmac } from 'node:crypto';
import { api, docker, engine, main, makeProfile, manage, must, restartEngine, sleep } from '../engine-stack/engine.mjs';

const agent = `ag-${'a'.repeat(32)}`;
const secretWords = 'the private words of a lead';
const expect = (what, got, want) => { const said = JSON.stringify(got), ok = said === JSON.stringify(want); console.log(`${ok ? 'ok ' : 'NOT'} ${what}: ${said}`); if (!ok) throw new Error(`${what}: expected ${JSON.stringify(want)}`); };
const inside = words => docker('exec', '-u', '10000', engine.container, 'sh', '-c', words);
const seen = [];
const told = async (open = []) => { const answer = await must('the faults', api('/gtmworks/work-faults', { method: 'POST', body: { profiles: { [agent]: open } } })); seen.push(JSON.stringify(answer)); return answer.profiles[agent]; };
/** Asks once in five seconds until `ready` holds; answers what was told and after how many seconds. */
async function until(what, ready, seconds, open) {
 const from = Date.now();
 for (;;) {
  const now = await told(open);
  if (ready(now)) return { now, after: Math.round((Date.now() - from) / 1000) };
  if (Date.now() - from > seconds * 1000) throw new Error(`${what}: not within ${seconds} s, last ${JSON.stringify(now)}`);
  await sleep(5000);
 }
}
const app = (now, name) => now.apps.find(one => one.app === name)?.state;
const add = async (name, entry) => {
 await must('add the App', manage(`/api/mcp/servers?profile=${agent}`, { method: 'POST', body: { name, auth: 'none', profile: agent, ...entry } }));
 await must('turn it on', manage(`/api/config?profile=${agent}`, { method: 'PUT', body: { config: { mcp_servers: { [name]: { enabled: true, ...entry.auth ? { auth: entry.auth } : {} } } } } }));
};
const secrets = {};
const hook = async (name, words) => {
 secrets[name] = (await must('make a webhook', manage(`/api/webhooks?profile=${agent}`, { method: 'POST', body: { name: `${agent}-${name}`, description: name, events: [], prompt: `${words}\n{words}`, deliver: 'log' } }))).secret;
 await must('put it on the listener', manage(`/api/plugins/gtmworks/webhooks?profile=${agent}`, { method: 'POST' }));
};
async function send(name, id) {
 const body = JSON.stringify({ words: secretWords }), at = String(Math.floor(Date.now() / 1000));
 const answered = await fetch(`http://${new URL(engine.run).hostname}:8644/p/${agent}/webhooks/${agent}-${name}`, { method: 'POST', body,
  headers: { 'Content-Type': 'application/json', 'X-Webhook-Timestamp': at, 'X-Request-ID': id, 'X-Webhook-Signature-V2': createHmac('sha256', secrets[name]).update(`${at}.${body}`).digest('hex') } });
 return (await answered.json().catch(() => ({}))).status ?? answered.status;
}
const routine = async (name, prompt) => (await must('make a Routine', manage(`/api/cron/jobs?profile=${agent}`, { method: 'POST', body: { name, prompt, schedule: '0 5 * * *', deliver: 'local' } }))).id;
const runNow = id => must('run it now', manage(`/api/cron/jobs/${id}/trigger?profile=${agent}`, { method: 'POST' }));

await main(async () => {
 console.log(`Engine ${engine.image}`);
 await makeProfile(agent);
 docker('exec', '-d', '-u', '10000', engine.container, 'python3', '/opt/probe/app.py', '9990');
 await add('command', { command: 'python3', args: ['/opt/probe/app.py'] });
 await add('remote', { url: 'http://127.0.0.1:9990/mcp' });
 await add('unsigned', { url: 'http://127.0.0.1:9990/mcp', auth: 'oauth' });
 await hook('fine', 'REPLY fine'); await hook('quota', 'REFUSE fake-model'); await hook('slow', 'DELAY 600');
 expect('a wrong key', (await api('/gtmworks/work-faults', { method: 'POST', key: 'wrong', body: { profiles: { [agent]: [] } } })).status, 401);
 expect('no profile named', (await api('/gtmworks/work-faults', { method: 'POST', body: {} })).status, 422);

 const good = await routine('Good', 'REPLY done'), bad = await routine('Bad', 'REFUSE fake-model');
 expect('three events are taken', await Promise.all(['fine', 'quota', 'slow'].map(name => send(name, `event-${name}`))), ['accepted', 'accepted', 'accepted']);
 await runNow(good); await runNow(bad);
 const failed = await until('a Routine and a request fail', now => now.routines.length > 0 && now.requests.length > 0, 90);
 expect('the Routine that failed, and why', failed.now.routines.map(({ id, stopped, cause, providers, at }) => [id === bad, stopped, cause, providers, at > 1e9]), [[true, false, 'account', ['custom'], true]]);
 expect('the request that failed, and why', failed.now.requests.map(({ webhook, state, cause, providers, at }) => [webhook, state, cause, providers, at > 1e9]), [['quota', 'failed', 'account', ['custom'], true]]);
 expect('the sender sends it again', await send('quota', 'event-quota'), 'duplicate');

 const both = await until('both Apps connect with no Run made', now => app(now, 'command') === 'connected' && app(now, 'remote') === 'connected' && app(now, 'unsigned') === 'waiting', 180);
 expect('an App nobody signed in to', app(both.now, 'unsigned'), 'waiting');
 inside('touch /tmp/probe-app-off /tmp/probe-http-off; pkill -f "/opt/probe/app.py$" || true');
 const down = await until('both are down', now => app(now, 'command') === 'down' && app(now, 'remote') === 'down', 120);
 console.log(`ok  a command App whose process ended and a remote App that refuses are down ${down.after} s later`);
 await sleep(20000);
 expect('and stay down', [app(await told(), 'command'), app(await told(), 'remote')], ['down', 'down']);

 inside('rm -f /tmp/probe-app-off /tmp/probe-http-off');
 await restartEngine();
 docker('exec', '-d', '-u', '10000', engine.container, 'python3', '/opt/probe/app.py', '9990');
 const cut = await until('the request a restart cut off', now => now.requests.some(one => one.webhook === 'slow'), 60);
 expect('is failed, and no account\'s', cut.now.requests.filter(one => one.webhook === 'slow').map(({ state, cause }) => [state, cause]), [['failed', 'other']]);
 await must('change what it asks', manage(`/api/cron/jobs/${bad}?profile=${agent}`, { method: 'PUT', body: { updates: { prompt: 'REPLY done' } } }));
 await runNow(bad);
 const back = await until('a good Run ends the Routine\'s, and the Apps are back', now => !now.routines.length && app(now, 'command') === 'connected' && app(now, 'remote') === 'connected', 240);
 // The request's session deleted, and the event sent once more: its good Run is what is left.
 const open = back.now.requests.find(one => one.webhook === 'quota').id;
 for (const { id, source } of (await must('sessions', manage(`/api/sessions?profile=${agent}&limit=50`))).sessions) if (source === 'webhook') await manage(`/api/sessions/${id}?profile=${agent}`, { method: 'DELETE' });
 await must('change the webhook', manage(`/api/webhooks/${agent}-quota?profile=${agent}`, { method: 'DELETE' }));
 await hook('quota', 'REPLY fine');
 expect('it is taken as new', await send('quota', 'event-quota'), 'accepted');
 const done = await until('the request succeeds', now => now.requests.some(one => one.id === open && one.state === 'done'), 60, [open]);
 expect('told as done only to who asks after it', [done.now.requests.filter(one => one.id === open).length, (await told()).requests.filter(one => one.id === open).length], [1, 0]);
 if (/private words|event-quota|429|quota\./i.test(seen.join('\n'))) throw new Error('an event, its id or an error is in an answer');
 console.log('ok  no event, no sender\'s id and no error in any answer');
});
