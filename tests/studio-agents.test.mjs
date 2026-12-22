import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { studioTools } from '../lib/engine/plan-board-tools.mjs';
import { studioAgentAnswer } from '../lib/studio/agent.mjs';
import { handBack } from '../lib/studio/hand-back.mjs';
import { cleanKit } from '../lib/studio/brand.mjs';

// Lab: an Agent writes the Company's posts with the plugin's Studio tools (lib/engine/gtmworks-plugin/studio.py). The
// plugin's own Python runs here against gtmworks's own answer (lib/studio/agent.mjs), with the database stood in by a map
// of posts that keeps its rules: a revision is refused when it is old, and an Agent sends but never approves.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const agent = 'c0000000-0000-4000-8000-000000000001', company = 'e0000000-0000-4000-8000-000000000001';
const kit = cleanKit({ words: [{ avoid: 'cheap', use: 'fairly priced' }], never: ['Say anything about health'], calls: ['Order from the link in bio'], pillars: [{ key: 'brew', name: 'Brew better', share: 100 }], rules: { promises: true, call: true, hashtags: 5, emoji: 2 } });
const database = () => {
 const posts = new Map(), notes = [];
 const refuse = (code, message) => ({ data: null, error: { code, message } });
 const calls = {
  agents_of_profile: ({ asked }) => asked === 'ag-writer' ? [{ agent_id: agent, company_id: company, slug: 'acme' }] : [],
  brand_of: () => kit,
  agent_posts: () => [...posts.values()],
  agent_post_save: ({ post, new_content, new_at, expected, agent: by }) => {
   const was = posts.get(post);
   if ((was?.revision ?? 0) !== expected) return refuse('40001', 'postChanged');
   const now = { id: post, content: new_content, at: new_at, status: was?.status ?? 'draft', revision: expected + 1, agent: by, note: null, numbers: {}, publishedAt: null, url: null };
   posts.set(post, now); return now;
  },
  agent_post_act: ({ post, act, note }) => { assert.ok(['send', 'note'].includes(act), 'an Agent only sends or notes'); const was = posts.get(post); if (act === 'send') { if (was.status === 'review') return refuse('22023', 'postMoved'); was.status = 'review'; } if (note) notes.push({ kind: act, note }); return was; },
  agent_post_notes: () => notes,
 };
 return { posts, rpc: async (name, values) => { const data = calls[name](values); return data?.error ? data : { data, error: null }; } };
};
const served = async work => {
 const db = database();
 const server = createServer(async (incoming, outgoing) => {
  const parts = []; for await (const part of incoming) parts.push(part);
  const request = new Request(`http://web${incoming.url}`, { method: incoming.method, headers: incoming.headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}) });
  const answer = await studioAgentAnswer(request, { search: new URL(request.url).searchParams, tool: new URL(request.url).pathname.replace('/api/studio/agent/', '').split('/'), db, engine: async () => ({ key: 'the-company-key' }) });
  outgoing.writeHead(answer.status, { 'content-type': 'application/json' }).end(await answer.text());
 });
 await new Promise(done => server.listen(0, '127.0.0.1', done));
 try { return await work(`http://127.0.0.1:${server.address().port}`, db); } finally { server.close(); }
};
const script = String.raw`
import importlib, json, pathlib, sys, types
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
stub('plugins')
stub('plugins.plugin_storage', plugin_db=lambda name: None)
asked = json.loads(sys.argv[2])
stub('hermes_constants', get_hermes_home=lambda: pathlib.Path('/data/profiles') / asked.get('profile', 'ag-writer'))
package = types.ModuleType('gp')
package.__path__ = [sys.argv[1]]
sys.modules['gp'] = package
studio = importlib.import_module('gp.studio')
class Ctx:
    tools = []
    def register_tool(self, name, toolset, schema, handler, description):
        self.tools.append([name, toolset])
studio.register(Ctx())
said = [json.loads(studio.HANDLERS[name](args, session_id='run-1')) for name, args in asked['calls']]
print(json.dumps({'tools': Ctx.tools, 'said': said}))
`;
const run = (address, calls, more = {}) => new Promise((done, failed) => {
 const child = spawn('python3', ['-c', script, join(root, 'lib/engine/gtmworks-plugin'), JSON.stringify({ calls, ...more })], { env: { ...process.env, GTMWORKS_APP_ADDRESS: address, API_SERVER_KEY: more.key ?? 'the-company-key', no_proxy: '*' } });
 let out = '', wrong = ''; child.stdout.on('data', part => { out += part; }); child.stderr.on('data', part => { wrong += part; });
 child.on('close', code => code ? failed(new Error(wrong)) : done(JSON.parse(out)));
});

test('every Studio tool is in the plugin\'s manifest, and none approves or publishes', () => served(async address => {
 const { tools } = await run(address, []);
 assert.deepEqual(tools.map(([name]) => name).sort(), [...studioTools].sort());
 assert.ok(tools.every(([name, set]) => set === 'gtmworks' && !/approve|publish/.test(name)));
 const sql = readFileSync(join(root, 'supabase/migrations/20270805992030_studio_agents.sql'), 'utf8');
 assert.match(sql, /act not in \('send','note'\)/);
}));
test('an Agent writes a post, is told what the Brand stops, fixes it and sends it for review', () => served(async (address, db) => {
 const first = { title: 'One cup', caption: 'Our cheap beans are here.\n\nOrder from the link in bio.', pillar: 'brew', day: '2027-01-06', time: '09:00' };
 const { said: [brand, made, again] } = await run(address, [['studio_read_brand', {}], ['studio_save_post', first], ['studio_save_post', first]]);
 assert.match(brand.brand, /NEVER: Say anything about health/);
 assert.equal(made.success, true); assert.equal(made.day, '2027-01-06'); assert.match(made.findings.join('\n'), /FIX: .*cheap/);
 assert.equal(again.post, made.post, 'the same call again in one Run is the same post'); assert.equal(db.posts.size, 1);
 assert.equal(db.posts.get(made.post).agent, agent, 'the post carries the Agent\'s own name');
 const { said: [refused, old, fixed, sent] } = await run(address, [
  ['studio_send_for_review', { post: made.post }],
  ['studio_save_post', { post: made.post, revision: 0, caption: 'Too late.' }],
  ['studio_save_post', { post: made.post, revision: again.revision, caption: 'Our fairly priced beans are here.\n\nOrder from the link in bio.' }],
  ['studio_send_for_review', { post: made.post, note: 'Ready.' }],
 ]);
 assert.equal(refused.reason, 'findings'); assert.ok(refused.findings.every(line => line.startsWith('FIX')));
 assert.equal(old.reason, 'changed'); assert.match(old.caption, /cheap/, 'the post as it is now comes back with the refusal');
 assert.deepEqual(fixed.findings.filter(line => line.startsWith('FIX')), []); assert.match(fixed.slides[0].title, /fairly priced/, 'slides drawn from the words follow them');
 assert.equal(sent.status, 'review');
}));
test('slides a hand worded stay when the caption changes', () => served(async address => {
 const { said: [made] } = await run(address, [['studio_save_post', { caption: 'A plain line.', slides: [{ layout: 'headline', title: 'My own words' }] }]]);
 const { said: [changed] } = await run(address, [['studio_save_post', { post: made.post, caption: 'Another line.' }]]);
 assert.equal(changed.slides[0].title, 'My own words');
}));
test('a wrong key, an unknown profile, an unknown post and an unknown pillar are refused in words the Agent can say', () => served(async (address, db) => {
 assert.equal((await run(address, [['studio_read_brand', {}]], { key: 'another-key' })).said[0].reason, 'notAnAgent');
 assert.equal((await run(address, [['studio_read_brand', {}]], { profile: 'ag-stranger' })).said[0].reason, 'notAnAgent');
 const { said: [missing, pillar, named] } = await run(address, [['studio_get_post', { post: agent }], ['studio_save_post', { caption: 'x', pillar: 'nope' }], ['studio_get_post', { post: 'the first one' }]]);
 assert.equal(missing.reason, 'missing'); assert.match(pillar.error, /The ones there are: brew/); assert.match(named.error, /by its id/);
 assert.equal(db.posts.size, 0);
}));
test('a post sent back goes to the Agent whose words it holds, once, and never to an Agent whose words a person replaced', async () => {
 const post = { id: company, revision: 4, content: { title: 'One cup' } }, asked = [];
 const back = history => handBack({ rpc: async () => ({ data: history, error: null }) }, { company, person: agent, post, note: 'Warmer, please.' }, async (_, task) => { asked.push(task); return { state: 'made', id: 't1' }; });
 assert.equal(await back([{ kind: 'changes', agent: null }, { kind: 'sent', agent: null }, { kind: 'edited', agent }]), agent);
 assert.equal(await back([{ kind: 'changes', agent: null }, { kind: 'edited', agent }]), agent);
 assert.equal(asked[0].key, asked[1].key, 'asked twice at one revision is one Task'); assert.match(asked[0].description, /Warmer, please\./); assert.match(asked[0].description, new RegExp(post.id)); assert.equal(asked[0].assignee, `agent:${agent}`);
 assert.equal(await back([{ kind: 'changes', agent: null }, { kind: 'edited', agent: null }, { kind: 'made', agent }]), null);
 assert.equal(asked.length, 2);
});
