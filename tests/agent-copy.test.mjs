import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { engineServing } from './engine-records.mjs';
import { hermesEngine } from '../lib/engine/contract.mjs';
import { setProviderKey } from '../lib/engine/providers.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { exportAgentFile, importAgentFile, portableSettings } from '../lib/agent-copy.mjs';
import { parseTarGz, pickFromTarGz, buildTarGz, archiveRoot } from '../lib/tar-gz.mjs';
import { describeEntry } from '../lib/activity-log.mjs';
import { permitted, requiredFor, routePermissions } from '../lib/route-permissions.mjs';

// #3998: copying an Agent from one Company to another through a file. Only an Administrator exports or imports; the file
// carries the Agent's instructions, own Skills and portable settings, never a key, sign-in, Conversation, memory,
// uploaded file, Company knowledge or person's data. Import treats the file as untrusted, creates a fresh Agent, never
// overwrites a name, starts it with no App or Routine, records both ends in the Activity log and removes every
// temporary file from the Engine after success and after failure.
const companyA = '10000000-0000-0000-0000-000000000001';
const companyB = '10000000-0000-0000-0000-000000000002';
const person = '20000000-0000-0000-0000-000000000001';
const writerId = '3b000000-0000-0000-0000-000000000011';
const writerProfile = `ag-${writerId.replaceAll('-', '')}`;
const mainA = companyProfile(companyA);
const mainB = companyProfile(companyB);
const schema = {
 fields: {
  timezone: { type: 'select', options: ['UTC', 'Africa/Cairo', 'Europe/London'] },
  'agent.reasoning_effort': { type: 'select', options: ['low', 'medium', 'high'] },
  'display.personality': { type: 'string' },
  'custom.note': { type: 'string' },
  'custom.secret': { type: 'string' },
 },
 category_order: ['general'],
};

const makeQuery = rows => {
 const filters = [];
 /** @type {any} */
 const query = {
  select: () => query,
  eq: (column, value) => { filters.push([column, value]); return query; },
  then: (resolve, reject) => Promise.resolve({ data: rows.filter(row => filters.every(([key, value]) => row[key] === value)), error: null }).then(resolve, reject),
  maybeSingle: async () => { const found = rows.find(row => filters.every(([key, value]) => row[key] === value)); return { data: found ?? null, error: null }; },
 };
 return query;
};

function database({ company, agents, exportRefuses = false, importFails = false, onImport } = {}) {
 const calls = [];
 const rows = agents ?? [{ id: writerId, name: 'Writer', profile: writerProfile, company_id: company }];
 const db = {
  calls,
  from: table => {
   assert.equal(table, 'hermes_agents');
   return makeQuery(rows);
  },
  rpc: async (name, args) => {
   calls.push({ name, args });
   if (name === 'company_engine_target') return { data: [{ profile: companyProfile(args.c), profiles: [] }], error: null };
   if (name === 'company_app_agents') return { data: [{ agent: 'lead', name: 'Lead', profile: companyProfile(args.c), main: true, own: true }], error: null };
   if (name === 'log_agent_export') return exportRefuses ? { data: null, error: { code: '42501', message: 'agentExportNotAllowed' } } : { data: null, error: null };
   if (name === 'import_hermes_agent') {
    if (onImport) return onImport(args, calls);
    if (importFails) return { data: null, error: { code: '42501', message: 'agentImportNotAllowed' } };
    return { data: args.agent_name, error: null };
   }
   return { data: null, error: { message: `unexpected ${name}` } };
  },
 };
 return db;
}

const profileOn = (fake, name, meta = {}) => {
 fake.settings.profiles.set(name, { soul: '', provider: 'openrouter', model: 'anthropic/claude-opus-4.6', key: 'test-only-key', config: {}, credentials: {}, display_name: null, description: '', description_auto: false, bot_title: null, ...meta });
};
const filesOf = bytes => {
 const parsed = parseTarGz(bytes, { maxTotal: 256 * 1024 * 1024, maxFile: 100 * 1024 * 1024, maxEntries: 5000 });
 const root = archiveRoot(parsed);
 assert.ok(root);
 return new Map([...parsed.files].map(([path, data]) => [path.slice(root.length + 1), data]));
};
const contains = (files, marker) => [...files].some(([name, data]) => name.includes(marker) || data.toString('utf8').includes(marker));
const transfers = fake => [...fake.settings.boardArchives.keys(), ...fake.settings.fileBytes.keys()].filter(path => path.startsWith('/opt/data/agent-transfers/'));
// Small tar.gz archives written without path validation: the reader's own refusals are what is under test.
function evilTar(entries) {
 const blocks = [];
 for (const entry of entries) {
  const path = entry.path, data = entry.data ?? Buffer.from('x'), type = entry.type ?? '0', link = entry.link ?? '';
  const header = Buffer.alloc(512, 0);
  Buffer.from(path, 'utf8').copy(header, 0);
  Buffer.from('0000644\0', 'ascii').copy(header, 100);
  Buffer.from('0000000\0', 'ascii').copy(header, 108);
  Buffer.from('0000000\0', 'ascii').copy(header, 116);
  Buffer.from(`${data.length.toString(8).padStart(11, '0')}\0`, 'ascii').copy(header, 124);
  Buffer.from('00000000000\0', 'ascii').copy(header, 136);
  header[156] = type.charCodeAt(0);
  if (link) Buffer.from(link, 'utf8').copy(header, 157);
  header.write('ustar\0', 257, 'ascii');
  header.write('00', 263, 'ascii');
  header.fill(0x20, 148, 156);
  let sum = 0;
  for (const byte of header) sum += byte;
  Buffer.from(`${sum.toString(8).padStart(6, '0')}\0 `, 'ascii').copy(header, 148);
  blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512, 0));
 }
 blocks.push(Buffer.alloc(1024, 0));
 return gzipSync(Buffer.concat(blocks));
}
const evilArchive = (path, options = {}) => evilTar([{ path, ...options }]);

test('an Administrator exports an Agent: the file holds its instructions, own Skills and settings, and no marker of a key, sign-in, Conversation, memory, uploaded file, Company knowledge or person', async () => {
 const fake = await engineServing(companyA);
 try {
  fake.settings.configSchema = schema;
  profileOn(fake, mainA, { display_name: 'Lead' });
  profileOn(fake, writerProfile, {
   soul: 'You write weekly posts. SOUL_MARKER',
   display_name: 'Writer',
   description: 'Writes posts about the company.',
   bot_title: 'MARKER_PERSON',
   config: {
    timezone: 'Africa/Cairo',
    agent: { reasoning_effort: 'high', disabled_toolsets: ['terminal'] },
    display: { personality: 'helpful', message_reactions: true },
    terminal: { backend: 'local' },
    approvals: { unattended_mode: 'deny' },
    memory: { write_approval: true },
    plugins: { enabled: ['gtmworks'] },
    skills: { external_dirs: ['/opt/data/profiles/cs-company/skills'] },
    providers: { openrouter: { api_key: 'MARKER_KEY' } },
    mcp_servers: { crm: { command: 'nope' } },
    fallback_providers: [{ provider: 'openai-codex', model: 'gpt-5.5' }],
   },
  });
  fake.settings.profileFiles.set(writerProfile, new Map([
   ['.env', 'OPENROUTER_API_KEY=MARKER_KEY\n'],
   ['auth.json', '{"token":"MARKER_SIGNIN"}'],
   ['sessions/s1.json', '{"messages":["MARKER_CONVERSATION"]}'],
   ['state.db', Buffer.from('MARKER_CONVERSATION database')],
   ['memories/MEMORY.md', 'MARKER_MEMORY'],
   ['memories/USER.md', 'MARKER_PERSON user notes'],
   ['attachments/upload.pdf', 'MARKER_UPLOAD attachment'],
   ['workspace/notes.txt', 'MARKER_UPLOAD workspace'],
   ['plugins/gtmworks/data.json', '{"person":"MARKER_PERSON"}'],
   ['skills/company-knowledge/SKILL.md', 'MARKER_KNOWLEDGE'],
   ['skills/line-ads/SKILL.md', 'MARKER_KNOWLEDGE line'],
   ['skills/writer-kit/SKILL.md', 'SKILL_MARKER own skill'],
  ]));
  const db = database({ company: companyA });
  const exported = await exportAgentFile(db, { company: companyA, agent: writerId });
  assert.equal(exported.state, 'exported');
  const files = filesOf(exported.body);
  for (const marker of ['MARKER_KEY', 'MARKER_SIGNIN', 'MARKER_CONVERSATION', 'MARKER_MEMORY', 'MARKER_UPLOAD', 'MARKER_KNOWLEDGE', 'MARKER_PERSON'])
   assert.equal(contains(files, marker), false, `${marker} is not in the file`);
  assert.ok(files.get('SOUL.md').toString().includes('SOUL_MARKER'), 'the instructions travel');
  assert.ok(files.get('skills/writer-kit/SKILL.md').toString().includes('SKILL_MARKER'), 'its own Skill travels');
  assert.equal(files.has('skills/company-knowledge/SKILL.md'), false, 'a shared Skill does not travel');
  assert.equal(files.has('skills/line-ads/SKILL.md'), false, 'a Business line Skill does not travel');
  const manifest = JSON.parse(files.get('gtmworks.json').toString());
  assert.equal(manifest.agent.name, 'Writer');
  assert.equal(manifest.agent.about, 'Writes posts about the company.');
  assert.deepEqual(manifest.settings, { timezone: 'Africa/Cairo', agent: { reasoning_effort: 'high' }, display: { personality: 'helpful' } });
  assert.deepEqual(manifest.model, { provider: 'openrouter', model: 'anthropic/claude-opus-4.6' });
  assert.deepEqual(manifest.fallback, [{ provider: 'openai-codex', model: 'gpt-5.5' }]);
  for (const disallowed of ['terminal', 'approvals', 'memory', 'plugins', 'skills', 'providers', 'mcp_servers', 'fallback_providers']) assert.equal(disallowed in manifest.settings, false, `${disallowed} does not travel as a setting`);
  assert.deepEqual(transfers(fake), [], 'the Engine temporary export is removed');
  assert.ok(fake.settings.deleted.some(entry => entry.path.startsWith('/opt/data/agent-transfers/gtmworks-')), 'the Engine was asked to delete its temporary export');
  assert.deepEqual(db.calls.filter(call => call.name === 'log_agent_export').map(call => call.args), [{ c: companyA, a: writerId }]);
 } finally { await fake.close(); }
});

test('export records nothing for a refusal and removes the Engine temporary file when the export or log fails', async () => {
 const fake = await engineServing(companyA);
 try {
  fake.settings.configSchema = schema;
  profileOn(fake, mainA);
  profileOn(fake, writerProfile, { soul: 'Words.' });
  const refused = await exportAgentFile(database({ company: companyA, exportRefuses: true }), { company: companyA, agent: writerId });
  assert.equal(refused.state, 'notAllowed');
  assert.deepEqual(transfers(fake), []);
  fake.settings.managedFail = (method, path) => method === 'POST' && path.includes('/export') ? 500 : null;
  const failed = await exportAgentFile(database({ company: companyA }), { company: companyA, agent: writerId });
  assert.equal(failed.state, 'unreachable');
  assert.deepEqual(transfers(fake), [], 'the temporary file is removed after a failed export');
  fake.settings.managedFail = null;
  const noEngine = await exportAgentFile(database({ company: companyA, agents: [] }), { company: companyA, agent: writerId });
  assert.equal(noEngine.state, 'missing');
 } finally { await fake.close(); }
});

test('only an Administrator exports or imports: the route table asks Owner, and every other Role is refused', async () => {
 for (const file of ['app/api/agent-export/route.ts', 'app/api/agent-import/route.ts']) {
  assert.equal(requiredFor(routePermissions, file, 'POST'), 'owner');
  for (const [role, allowed] of [['owner', true], ['manager', false], ['contributor', false], ['viewer', false]]) {
   const query = { select: () => query, eq: () => query, is: () => query, maybeSingle: async () => ({ data: role ? { role } : null, error: null }) };
   const db = { from: table => { assert.equal(table, 'members'); return query; }, auth: { getUser: async () => ({ data: { user: { id: person } } }) } };
   assert.equal(await permitted(db, 'owner', companyA), allowed, `${file} ${role}`);
  }
 }
});

test('an Administrator imports the file into another Company: the Agent has its instructions, own Skills and portable settings, no App, no Routine and no private file, and both logs record it', async () => {
 const source = await engineServing(companyA);
 const target = await engineServing(companyB);
 try {
  for (const fake of [source, target]) fake.settings.configSchema = schema;
  profileOn(source, mainA);
  profileOn(source, writerProfile, {
   soul: 'You write weekly posts. SOUL_MARKER', display_name: 'Writer', description: 'Writes posts about the company.',
   config: { timezone: 'Africa/Cairo', agent: { reasoning_effort: 'high' }, display: { personality: 'helpful' }, terminal: { backend: 'local' }, memory: { write_approval: true }, fallback_providers: [{ provider: 'openai-codex', model: 'gpt-5.5' }] },
  });
  source.settings.profileFiles.set(writerProfile, new Map([
   ['.env', 'OPENROUTER_API_KEY=MARKER_KEY'],
   ['auth.json', '{"token":"MARKER_SIGNIN"}'],
   ['memories/MEMORY.md', 'MARKER_MEMORY'],
   ['sessions/s1.json', 'MARKER_CONVERSATION'],
   ['attachments/upload.pdf', 'MARKER_UPLOAD'],
   ['skills/company-knowledge/SKILL.md', 'MARKER_KNOWLEDGE'],
   ['skills/writer-kit/SKILL.md', 'SKILL_MARKER own skill'],
  ]));
  profileOn(target, mainB, { display_name: 'Lead', description: 'Main agent' });
  const exported = await exportAgentFile(database({ company: companyA }), { company: companyA, agent: writerId });
  assert.equal(exported.state, 'exported');
  const dbB = database({ company: companyB, agents: [{ id: 'lead-b', name: 'Lead', profile: mainB, company_id: companyB }] });
  const imported = await importAgentFile(dbB, { company: companyB, file: { body: exported.body } });
  assert.equal(imported.state, 'imported');
  const { id, name } = imported.agent;
  assert.equal(name, 'Writer');
  assert.match(id, /^[0-9a-f-]{36}$/);
  const profileB = `ag-${id.replaceAll('-', '')}`;
  const held = target.settings.profiles.get(profileB);
  assert.ok(held, 'the imported profile exists in the target Engine');
  assert.equal(held.soul, 'You write weekly posts. SOUL_MARKER', 'the instructions travel');
  assert.equal(held.display_name, 'Writer');
  assert.equal(held.description, 'Writes posts about the company.');
  assert.equal(held.key, 'test-only-key', 'its own Run key is written by gtmworks, never taken from the file');
  assert.equal(held.config.timezone, 'Africa/Cairo');
  assert.equal(held.config.agent.reasoning_effort, 'high');
  assert.equal(held.config.display.personality, 'helpful');
  assert.equal(held.config.terminal.backend, undefined, 'a setting an Administrator could not set in gtmworks is not imported');
  assert.equal(held.config.terminal.cwd, `/work/${profileB}`, 'its start folder is its own');
  assert.equal(held.config.memory, undefined);
  assert.equal(held.config.mcp_servers, undefined, 'no connected App travels');
  assert.equal(held.config.cron, undefined, 'no active Routine travels');
  assert.deepEqual(held.config.skills, { external_dirs: [`/opt/data/profiles/cs-${companyB.replaceAll('-', '')}/skills`] }, 'it reads the target Company shared Skills folder only');
  assert.equal(held.provider, 'openrouter');
  assert.equal(held.model, 'anthropic/claude-opus-4.6');
  assert.deepEqual(held.config.fallback_providers, [{ provider: 'openai-codex', model: 'gpt-5.5' }], 'the Fallback model travels');
  const importedFiles = target.settings.profileFiles.get(profileB);
  assert.ok(importedFiles?.has('SOUL.md'));
  assert.ok(importedFiles.has('skills/writer-kit/SKILL.md'), 'its own Skill arrives');
  for (const privatePath of ['.env', 'auth.json', 'memories/MEMORY.md', 'sessions/s1.json', 'attachments/upload.pdf', 'skills/company-knowledge/SKILL.md', 'state.db']) assert.equal(importedFiles.has(privatePath), false, `${privatePath} is not imported`);
  assert.equal(contains(importedFiles, 'MARKER_'), false, 'no marker is in the imported profile files');
  assert.deepEqual(target.settings.cron?.get?.(profileB) ?? [], [], 'no Routine starts');
  assert.deepEqual(transfers(target), [], 'the Engine temporary import is removed');
  assert.ok(target.settings.deleted.some(entry => entry.path.startsWith('/opt/data/agent-transfers/gtmworks-')), 'the Engine was asked to delete its temporary import');
  assert.deepEqual(dbB.calls.filter(call => call.name === 'import_hermes_agent').map(call => call.args), [{ c: companyB, agent: id, agent_name: 'Writer' }]);
  assert.deepEqual(dbB.calls.filter(call => call.name === 'import_hermes_agent').length, 1);
  // The source Company logged the export under the Administrator; the target Company logged the import under them.
  assert.deepEqual(describeEntry({ subject: 'agent', action: 'agent_exported', details: { agent_name: 'Writer' } }).act, ['logActAgentExported']);
  assert.deepEqual(describeEntry({ subject: 'agent', action: 'agent_imported', details: { agent_name: 'Writer' } }).act, ['logActAgentImported']);
 } finally { await source.close(); await target.close(); }
});

test('import refuses an untrusted file: path traversal, a link, a repeated name, a bad manifest, an existing name and a disallowed setting are never accepted', async () => {
 const fake = await engineServing(companyB);
 try {
  fake.settings.configSchema = schema;
  profileOn(fake, mainB);
  const db = database({ company: companyB, agents: [{ id: 'lead-b', name: 'Lead', profile: mainB, company_id: companyB }] });
  for (const [name, bytes, error] of [
   ['path traversal', evilArchive('../escape.txt'), 'agentImportInvalid'],
   ['absolute path', evilArchive('/etc/passwd'), 'agentImportInvalid'],
   ['symlink', evilArchive('root/link', { type: '2', link: '/etc/passwd', data: Buffer.alloc(0) }), 'agentImportInvalid'],
   ['special file', evilArchive('root/pipe', { type: '6', data: Buffer.alloc(0) }), 'agentImportInvalid'],
   ['repeated name', evilTar([{ path: 'root/a.txt', data: Buffer.from('1') }, { path: 'root/a.txt', data: Buffer.from('2') }]), 'agentImportInvalid'],
   ['not an archive', new Uint8Array([1, 2, 3]), 'agentImportInvalid'],
  ]) {
   const answer = await importAgentFile(db, { company: companyB, file: { body: bytes } });
   assert.deepEqual([answer.state, answer.error], ['refused', error], name);
  }
  // A file naming an Agent already in the Company is refused before the Engine is imported.
  const existing = buildTarGz('root', new Map([['gtmworks.json', JSON.stringify({ version: 1, agent: { name: 'Lead', about: '' }, settings: {} })]]));
  const taken = await importAgentFile(db, { company: companyB, file: { body: existing } });
  assert.deepEqual([taken.state, taken.error, taken.status], ['refused', 'agentImportTaken', 409]);
  assert.equal(fake.settings.managementRequests.filter(request => request.method === 'POST' && /\/api\/(profiles\/import|files\/upload-stream)/.test(request.path)).length, 0, 'the Engine was never asked');
  // A crafted manifest may name a setting gtmworks owns and a value of the wrong kind: neither reaches the Engine's config.
  const allowed = buildTarGz('root', new Map([
   ['SOUL.md', 'Clean instructions.'],
   ['skills/my-skill/SKILL.md', 'My skill.'],
   ['gtmworks.json', JSON.stringify({ version: 1, agent: { name: 'Copy', about: 'Copied.' }, settings: {
    timezone: 'UTC', 'custom.note': 'kept', 'custom.secret': `password: ${'x'.repeat(12)}`,
    terminal: { backend: 'local' }, plugins: { enabled: ['gtmworks'] }, mcp_servers: { crm: { command: 'x' } },
    providers: { openrouter: { api_key: 'sk-secret' } }, skills: { external_dirs: ['/etc'] },
    'local.example': 'not in the Engine schema',
   } }) ],
  ]));
  const imported = await importAgentFile(db, { company: companyB, file: { body: allowed } });
  assert.equal(imported.state, 'imported');
  const held = fake.settings.profiles.get(`ag-${imported.agent.id.replaceAll('-', '')}`);
  assert.equal(held.config.timezone, 'UTC');
  assert.equal(held.config.local?.example, undefined, 'no unlisted Engine setting is written');
  assert.equal(held.config.custom?.secret, undefined, 'a secret-like setting value is not imported');
  assert.equal(held.config.terminal.backend, undefined);
  assert.equal(held.config.plugins, undefined);
  assert.equal(held.config.mcp_servers, undefined);
  assert.equal(held.config.providers, undefined);
  assert.equal(held.config.skills.external_dirs[0].startsWith('/opt/data/profiles/cs-'), true, 'only the target shared Skills folder is read');
  assert.deepEqual(transfers(fake), []);
 } finally { await fake.close(); }
});

test('import removes its temporary Engine file after failure and removes a half-made profile when the database refuses', async () => {
 const fake = await engineServing(companyB);
 try {
  fake.settings.configSchema = schema;
  profileOn(fake, mainB);
  const file = buildTarGz('root', new Map([
   ['SOUL.md', 'Words.'],
   ['gtmworks.json', JSON.stringify({ version: 1, agent: { name: 'Copy', about: '' }, settings: {} })],
  ]));
  // The Engine's import fails after the upload: the temporary file is removed.
  fake.settings.managedFail = (method, path) => method === 'POST' && path === '/api/profiles/import' ? 500 : null;
  const failed = await importAgentFile(database({ company: companyB }), { company: companyB, file: { body: file } });
  assert.equal(failed.state, 'refused');
  assert.deepEqual(transfers(fake), [], 'the temporary file is removed after a failed import');
  fake.settings.managedFail = null;
  // The Engine imports and configures the profile, then the database refuses the row: the profile is removed too.
  const before = new Set(fake.settings.profiles.keys());
  const refused = await importAgentFile(database({ company: companyB, onImport: () => ({ data: null, error: { code: '23505', message: 'agentImportTaken' } }) }), { company: companyB, file: { body: file } });
  assert.deepEqual([refused.state, refused.error, refused.status], ['refused', 'agentImportTaken', 409]);
  assert.deepEqual([...fake.settings.profiles.keys()].filter(name => !before.has(name) && name.startsWith('ag-')), [], 'the half-made profile is removed');
  assert.deepEqual(transfers(fake), [], 'no temporary file is left');
 } finally { await fake.close(); }
});

test('portable settings leaves out a key gtmworks owns or a private family and keeps an advanced setting an Administrator may change', () => {
 const wide = { fields: { ...schema.fields, 'custom.note': { type: 'string' }, 'telegram.allowed_users': { type: 'string' }, 'slack.allowed_channels': { type: 'string' } } };
 assert.deepEqual(portableSettings({
  timezone: 'UTC', custom: { note: 'hello' },
  terminal: { backend: 'local' }, plugins: { enabled: ['gtmworks'] }, api_key: 'sk-secret',
  telegram: { allowed_users: '123456 MARKER_PERSON' }, slack: { allowed_channels: 'C123 MARKER_PERSON' },
 }, wide), { timezone: 'UTC', custom: { note: 'hello' } });
});

// The Agent `about` describes, exported from one Company and imported into another, as the two screens do it.
async function copied({ about = {}, files = [], prepare = () => {} }, check) {
 const source = await engineServing(companyA);
 const target = await engineServing(companyB);
 try {
  for (const fake of [source, target]) fake.settings.configSchema = schema;
  profileOn(source, mainA);
  profileOn(source, writerProfile, { soul: 'You write.', display_name: 'Writer', ...about });
  source.settings.profileFiles.set(writerProfile, new Map(files));
  profileOn(target, mainB, { display_name: 'Lead' });
  prepare(source, target);
  const exported = await exportAgentFile(database({ company: companyA }), { company: companyA, agent: writerId });
  const imported = exported.state === 'exported' ? await importAgentFile(database({ company: companyB, agents: [] }), { company: companyB, file: { body: exported.body } }) : null;
  const profile = imported?.state === 'imported' ? `ag-${imported.agent.id.replaceAll('-', '')}` : '';
  await check({ exported, imported, target, profile, held: target.settings.profiles.get(profile), files: target.settings.profileFiles.get(profile) });
 } finally { await source.close(); await target.close(); }
}

// #3912 writes one auto-archive choice into every Agent of a Company: a copy that kept its first Company's archived
// Conversations in a Company that had chosen Off.
test('the copy archives idle Conversations as its new Company chose, never as the one it came from', () => copied({
 about: { config: { sessions: { auto_archive: true, auto_archive_days: 0.5, min_interval_hours: 1, retention_days: 30 } } },
 prepare: (source, target) => { target.settings.profiles.get(mainB).config.sessions = { auto_archive: false, auto_archive_days: 1, min_interval_hours: 1 }; },
}, ({ imported, held }) => {
 assert.equal(imported.state, 'imported');
 assert.deepEqual(held.config.sessions, { auto_archive: false, auto_archive_days: 1, min_interval_hours: 1 });
}));

test('a Skill switched off on the Agent stays off on the copy', () => copied({
 about: { config: { skills: { disabled: ['old-tone', 'company-knowledge', 'sdlc-review'], external_dirs: ['/opt/data/profiles/cs-company/skills'] } } },
 files: [['skills/old-tone/SKILL.md', 'Off.'], ['skills/new-tone/SKILL.md', 'On.']],
}, ({ exported, held, files }) => {
 assert.deepEqual(JSON.parse(filesOf(exported.body).get('gtmworks.json').toString()).skillsOff, ['old-tone'], 'a shared Skill is the Company\'s own, and the one the Engine\'s reviews need stays on (#5018)');
 assert.ok(files.has('skills/old-tone/SKILL.md'));
 assert.deepEqual(held.config.skills, { disabled: ['old-tone'], external_dirs: [`/opt/data/profiles/cs-${companyB.replaceAll('-', '')}/skills`] });
}));

test('the copy keeps the file\'s model though its Company\'s key comes to it later, and takes the main Agent\'s only when it cannot answer on its own', async () => {
 for (const [model, provider, kept] of [['anthropic/claude-haiku-4.5', 'openrouter', true], ['gpt-5.5', 'openai-codex', false]])
  await copied({ about: { provider, model }, prepare: (_, target) => { target.settings.modelNeedsKey = true; } }, async ({ imported, target, profile, held }) => {
   assert.equal(imported.state, 'imported');
   assert.deepEqual([held.provider, held.model], [provider, model], 'the file\'s model is on the profile before any key');
   const space = `cs-${companyB.replaceAll('-', '')}`;
   const engine = hermesEngine({ address: target.address, managementAddress: target.managementAddress, profile: mainB, key: 'test-only-key' });
   assert.equal((await setProviderKey({ address: target.address, managementAddress: target.managementAddress, key: 'test-only-key' }, { space, profiles: [mainB], provider: 'openrouter', value: 'sk-or-v1-known-0123456789abcdef0123456789abcdef' })).state, 'written');
   assert.equal((await engine.giveProviders({ name: profile, space, keeper: mainB })).state, 'provided');
   assert.deepEqual([held.provider, held.model], kept ? [provider, model] : ['openrouter', 'anthropic/claude-opus-4.6']);
  });
});

test('an Agent with a long history is exported, and only what travels counts towards the size', () => copied({
 files: [
  ['state.db', Buffer.alloc(101 * 1024 * 1024)],
  ...Array.from({ length: 5001 }, (_, at) => [`attachments/${at}.txt`, 'x']),
  ['skills/kit/SKILL.md', 'Kit.'],
  ['skills/kit/film.bin', randomBytes(12 * 1024 * 1024)],
  ...Array.from({ length: 1200 }, (_, at) => [`skills/kit/examples/${at}.md`, `Example ${at}`]),
 ],
}, ({ exported, imported, files }) => {
 assert.equal(exported.state, 'exported');
 assert.equal(imported.state, 'imported', 'a file gtmworks wrote is one it takes back');
 assert.equal(files.get('skills/kit/film.bin').length, 12 * 1024 * 1024);
 assert.equal([...files.keys()].filter(path => path.startsWith('skills/kit/examples/')).length, 1200);
}));

test('a key inside any file of a Skill is masked in the file and the rest of that file travels', () => {
 const key = `ghp_${'a1B2'.repeat(9)}`;
 const pem = '-----BEGIN OPENSSH PRIVATE KEY-----\nMARKERBODY\nMARKERBODY2\n-----END OPENSSH PRIVATE KEY-----';
 return copied({ about: { soul: `Post with ${key}.` }, files: [
  ['skills/kit/SKILL.md', 'Kit.'], ['skills/kit/publish.rb', `TOKEN = "${key}"\nputs "نشر"\n`], ['skills/kit/id_rsa', `${pem}\n`],
  ['skills/kit/logo.png', Buffer.from([0x89, 0x50, 0xff, 0x00, 0xfe])],
 ] }, ({ exported, files }) => {
  const sent = filesOf(exported.body);
  assert.equal(contains(sent, key), false);
  assert.equal(contains(sent, 'MARKERBODY'), false, 'the whole private key block goes');
  assert.equal(Buffer.from(files.get('SOUL.md')).toString(), 'Post with ***.');
  assert.equal(Buffer.from(files.get('skills/kit/publish.rb')).toString(), 'TOKEN = "***"\nputs "نشر"\n');
  assert.deepEqual([...files.get('skills/kit/logo.png')], [0x89, 0x50, 0xff, 0x00, 0xfe], 'a picture is left as it is');
 });
});

test('a file of a Skill that is there to hold keys is left out by its name, and its example and every other file travel', () => {
 const kept = ['SKILL.md', '.env.example', 'environment.md', 'deck.key', 'ca.pem', 'scripts/send.rb'];
 const left = ['.env.local', '.env.production', 'smtp.env', 'scripts/.npmrc', '.netrc', '.pgpass', 'sign.p12', 'store.JKS'];
 return copied({ files: [...kept, ...left].map(name => /** @type {[string, string]} */ ([`skills/kit/${name}`, `of ${name}`])) }, ({ exported, files }) => {
  assert.equal(exported.state, 'exported');
  assert.deepEqual([...files.keys()].filter(path => path.startsWith('skills/kit/')).sort(), kept.map(name => `skills/kit/${name}`).sort());
  const sent = filesOf(exported.body);
  for (const name of left) assert.equal(contains(sent, `of ${name}`), false, name);
 });
});

test('an archive read as it arrives passes over what is not wanted whatever its name, holds what is to every rule, and never answers half of itself', async () => {
 const soul = path => path.endsWith('SOUL.md');
 const from = (bytes, size = 700) => new ReadableStream({ start(out) { for (let at = 0; at < bytes.length; at += size) out.enqueue(new Uint8Array(bytes.subarray(at, at + size))); out.close(); } });
 const text = randomBytes(40_000).toString('hex');
 const bytes = evilTar([{ path: 'root/work/a\\..\\b', data: Buffer.from('x') }, { path: 'root/link', type: '2', link: '/etc/passwd', data: Buffer.alloc(0) }, { path: 'root/SOUL.md', data: Buffer.from(text) }, { path: 'root/last.txt' }]);
 for (const size of [97, 511, 700, 1 << 20]) {
  const { files } = await pickFromTarGz(from(bytes, size), soul);
  assert.deepEqual([...files.keys()], ['root/SOUL.md']);
  assert.equal(files.get('root/SOUL.md').toString(), text);
 }
 await assert.rejects(pickFromTarGz(from(bytes.subarray(0, bytes.length - 200)), soul), 'a stream cut short is a failure');
 await assert.rejects(pickFromTarGz(from(bytes), soul, { maxFile: 1000 }), { code: 'tooLarge' });
 await assert.rejects(pickFromTarGz(from(evilTar([{ path: 'root/SOUL.md' }, { path: 'root/SOUL.md' }])), soul), { code: 'invalid' });
});
