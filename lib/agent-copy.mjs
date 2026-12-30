import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { dump, load, JSON_SCHEMA } from 'js-yaml';
import { companyEngine, reviewSkill, seenAgents } from './engine/handle.mjs';
import { checkSetting, engineOwnsSetting, engineSettings, writeSettings } from './engine-settings.mjs';
import { heldSetting, profileConfig } from './agent-toolsets.mjs';
import { cleanAgentName } from './agent-name.mjs';
import { caseSensitive, secretLike } from './secret-text.mjs';
import { isSharedSkillName, lockedSkills, sharedSkillNames, sharedSpace } from './shared-skills.mjs';
import { archiveRoot, buildTarGz, parseTarGz, pickFromTarGz, TarError } from './tar-gz.mjs';
import { isUuid } from './uuid.mjs';

// Copying an Agent from one Company to another (#3998): an Administrator exports one Engineer profile's working parts
// as a file and imports it in another Company where they are also an Administrator. The Engine's own profile export and
// import routes (hermes_cli/web_routers/profiles.py) exchange paths on its disk; gtmworks names those paths, reads and
// rewrites the archive so only what may leave a Company travels, uploads the clean profile and removes every temporary
// file it made. What travels is the Agent's instructions (SOUL.md), its own Skills and its settings; keys, sign-ins,
// Conversations, memory, uploaded files, Company knowledge, people, Apps and Routines never enter the file, and an
// imported Agent starts with no connected App and no active Routine. The source and destination Companies each write
// one line of their Activity log under the signed-in Administrator's name.

// The largest Agent file gtmworks takes or writes (the board archive's own cap, under the install's 51m gateway body
// and the proxy's limit in next.config.mjs), and the room its multipart form takes beside it.
export const agentArchiveLimit = 40 * 1024 * 1024;
export const agentArchiveFormRoom = 64 * 1024;
// What an Agent file may unpack to. The export keeps a little under it, for the manifest it adds, so every file gtmworks
// writes is one it takes back.
const unpackedLimits = { maxTotal: 256 * 1024 * 1024, maxFile: 100 * 1024 * 1024, maxEntries: 5000 };
const exportLimits = { ...unpackedLimits, maxTotal: 255 * 1024 * 1024, maxEntries: 4990, skipLinks: true };
const transferFolder = '/opt/data/agent-transfers';
const transferPath = () => `${transferFolder}/gtmworks-${randomUUID()}.tar.gz`;

const transferStates = new Set(['invalid', 'missing', 'refused', 'unreachable', 'failed']);
const stateOf = state => transferStates.has(state) ? state : 'failed';

/** @param {unknown} value @returns {value is Record<string,unknown>} */
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
/** @param {unknown} value */
const primitive = value => value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
/** @param {unknown} value */
const primitiveList = value => Array.isArray(value) && value.length <= 500 && value.every(item => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean');

// Config families that hold messaging channels, browser profiles, sign-ins or other people's identifiers: none of them
// is part of how an Agent works, and some are a person's data, so no leaf of them travels even where the Engine schema
// would let an Administrator change it through Advanced settings. `sessions` holds how long Conversations are kept, which is
// one Company's choice for all its Agents (#3912): a copy takes the Company's it comes to.
const privateFamilies = new Set(['slack', 'discord', 'telegram', 'whatsapp', 'matrix', 'mattermost', 'platforms', 'pairing',
 'webapp', 'gateway', 'browser', 'proxy', 'auth', 'dashboard', 'hooks', 'mcp', 'mcp_servers', 'providers', 'plugins',
 'secrets', 'vault', 'terminal', 'sessions', 'credential_pool_strategies', 'worktrees', 'checkpoints']);

/** Whether one dotted setting key is one an Administrator could change in gtmworks: listed for a profile, an advanced
 * setting its schema publishes as a value, or a side job's model route; never a key gtmworks owns, the managed
 * configuration holds, or a private family keeps. @param {string} key @param {any} schema */
function portableKey(key, schema) {
 if (engineOwnsSetting(key) || heldSetting(key)) return false;
 if (privateFamilies.has(key.split('.')[0].toLowerCase())) return false;
 if (engineSettings.some(entry => entry.key === key && entry.where === 'profile')) return true;
 if (/^auxiliary\.[a-z0-9][a-z0-9_]{0,63}\.(provider|model)$/.test(key)) return true;
 const field = schema?.fields?.[key];
 if (!plain(field)) return false;
 const type = String(field.type ?? '');
 if (type === 'string' || type === 'number' || type === 'boolean') return true;
 return type === 'select' && Array.isArray(field.options) && field.options.length > 0;
}

/** @param {unknown} value @returns {value is Record<string,unknown>} */
const maybeObject = value => plain(value);

/**
 * The Agent configuration's portable subset: leaves an Administrator could set in gtmworks, with the model (which the
 * Engine keeps as its own profile assignment) and the fallback chain (its own keys) left for the caller. Groups are
 * walked only when they hold no owned or held key at their root.
 * @param {unknown} config @param {any} schema @returns {Record<string,unknown>}
 */
export function portableSettings(config, schema) {
 /** @param {Record<string,unknown>} object @param {string} prefix @returns {Record<string,unknown>|undefined} */
 const walk = (object, prefix) => {
  /** @type {Record<string,unknown>} */
  const kept = {};
  for (const [key, value] of Object.entries(object)) {
   const full = prefix ? `${prefix}.${key}` : key;
   if (key === 'model' || key === 'model_context_length') continue;
   if (maybeObject(value)) {
    const child = walk(value, full);
    if (child && Object.keys(child).length) kept[key] = child;
    continue;
   }
   if (!portableKey(full, schema)) continue;
   if (!primitive(value) && !primitiveList(value)) continue;
   if (typeof value === 'string' && secretLike(value)) continue;
   if (Array.isArray(value) && value.some(item => typeof item === 'string' && secretLike(item))) continue;
   kept[key] = value;
  }
  return Object.keys(kept).length ? kept : undefined;
 };
 return maybeObject(config) ? walk(config, '') ?? {} : {};
}

/** @param {unknown} settings @param {any} schema */
const portableFlat = (settings, schema) => {
 const out = portableSettings(settings, schema);
 /** @type {Record<string,unknown>} */
 const leaves = {};
 /** @param {Record<string,unknown>} object @param {string} prefix */
 const walk = (object, prefix) => {
  for (const [key, value] of Object.entries(object)) {
   const full = prefix ? `${prefix}.${key}` : key;
   if (maybeObject(value)) walk(value, full);
   else leaves[full] = value;
  }
 };
 walk(out, '');
 return leaves;
};

/** @param {unknown} value */
function modelPairOf(value) {
 if (!maybeObject(value)) return null;
 const provider = typeof value.provider === 'string' ? value.provider.trim() : '';
 const model = typeof value.model === 'string' ? value.model.trim() : '';
 return provider && model && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(provider) && model.length <= 200 && !/\s/.test(model) ? { provider, model } : null;
}
/** @param {unknown} value */
function fallbackOf(value) {
 if (!Array.isArray(value)) return [];
 return value.flatMap(entry => {
  const pair = modelPairOf(entry);
  return pair ? [pair] : [];
 }).slice(0, 20);
}

/** The Skills switched off on a profile (the Engine's own `skills.disabled`), a Company's shared ones left out: they
 * are its own, locked on every Agent. Nor is the one the Engine's reviews need, which a copy keeps on (#5018). @param {unknown} names @returns {string[]} */
function skillsOffOf(names) {
 if (!Array.isArray(names)) return [];
 return [...new Set(names.filter(name => typeof name === 'string' && name.trim() && name.length <= 128 && !/\p{Cc}/u.test(name) && !isSharedSkillName(name) && name !== reviewSkill))].slice(0, 500);
}
/** The model and the switched-off Skills as a profile's config.yaml holds them, so the Engine takes them with the archive.
 * @param {{provider:string,model:string}|null} model @param {string[]} off */
const ownConfig = (model, off) => ({ ...(model ? { model: { provider: model.provider, default: model.model } } : {}), ...(off.length ? { skills: { disabled: off } } : {}) });

/** @param {unknown} value @returns {Record<string,unknown>|null} */
function yamlObject(value) {
 if (typeof value !== 'string' || value.length > 1024 * 1024) return null;
 try {
  const parsed = load(value, { schema: JSON_SCHEMA, maxAliases: 0 });
  return maybeObject(parsed) ? parsed : null;
 } catch { return null; }
}

/** @param {Map<string,Buffer>} files @param {string} name */
const textFile = (files, name) => {
 const bytes = files.get(name);
 if (!bytes) return null;
 if (bytes.length > 512 * 1024 || bytes.includes(0)) return null;
 return bytes.toString('utf8');
};

/** @param {Map<string,Buffer>} files @returns {Map<string,Buffer>} */
function ownSkills(files) {
 const skills = new Map();
 for (const [name, data] of files) {
  if (!name.startsWith('skills/')) continue;
  const rest = name.slice('skills/'.length);
  const [first] = rest.split('/');
  if (!first || first.startsWith('.') || isSharedSkillName(first)) continue;
  skills.set(name, data);
 }
 return skills;
}

// The Engine masks the keys in the text files it knows by their ending as it writes its archive (hermes_cli/profiles.py
// _scrub_export_secrets); a Skill's script under any other name (`publish.rb`, `id_rsa`) comes as it is. So every text
// file that travels has whatever is shaped like a key masked here, and the rest of it arrives.
// A file that is there to hold keys by its name is left out whole, as the Engine leaves out `.env` and `auth.json`: a password in
// one has no shape of its own. An example of one (`.env.example`) holds none and travels.
const holdsKeys = /(?:^|\/)(?:\.env(?!\.(?:example|sample|template)$)(?:\.[^/]*)?|[^/]+\.env|\.npmrc|\.netrc|_netrc|\.pgpass|\.pypirc|\.my\.cnf|\.htpasswd|\.git-credentials|[^/]+\.(?:p12|pfx|jks|keystore|ppk))$/i;
const keyShapes = new RegExp(`-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|${caseSensitive.join('|')}`, 'gu');
/** @param {Buffer} data */
function keysMasked(data) {
 if (!isUtf8(data)) return data;
 const text = data.toString('utf8');
 const masked = text.replace(keyShapes, '***');
 return masked === text ? data : Buffer.from(masked, 'utf8');
}

/**
 * The clean export file: only SOUL.md, the Agent's own Skills, its settings and identity and a manifest
 * (`gtmworks.json`), under one directory. config.yaml and profile.yaml are written as JSON-shaped YAML so the file is
 * also a profile archive the Engine itself can import, while gtmworks's own import reads the manifest directly.
 * @param {{inside:Map<string,Buffer>, name:string, about:string, soul:string, settings:Record<string,unknown>, model:{provider:string,model:string}|null, fallback:{provider:string,model:string}[], skillsOff:string[]}} asked
 */
function sanitizeAgentExport({ inside, name, about, soul, settings, model, fallback, skillsOff }) {
 /** @type {Map<string,Buffer>} */
 const files = new Map();
 const skills = ownSkills(inside);
 const manifest = { version: 1, agent: { name, about }, settings, model, fallback, skillsOff };
 const safeAbout = typeof about === 'string' ? about : '';
 files.set('SOUL.md', keysMasked(Buffer.from(typeof soul === 'string' ? soul : '', 'utf8')));
 for (const [path, data] of skills) if (!holdsKeys.test(path)) files.set(path, keysMasked(data));
 files.set('gtmworks.json', Buffer.from(JSON.stringify(manifest), 'utf8'));
 files.set('config.yaml', Buffer.from(dump({ ...settings, ...ownConfig(model, skillsOff) }, { noRefs: true, lineWidth: -1 }), 'utf8'));
 files.set('profile.yaml', Buffer.from(dump({ display_name: name, description: safeAbout, description_auto: false }, { noRefs: true }), 'utf8'));
 const archive = buildTarGz('agent', files);
 if (archive.byteLength > agentArchiveLimit) throw new TarError('tooLarge', 'clean agent file is too large');
 return archive;
}

/**
 * Reads an untrusted Agent file: validates its archive, takes only SOUL.md, its own Skills and a filtered manifest (or
 * config.yaml/profile.yaml from a plain Engine export), and builds the clean profile archive the Engine imports. No
 * private file, key, sign-in, Conversation, memory, uploaded file, Company knowledge or person's data is copied.
 * @param {Uint8Array} raw
 * @param {string} targetProfile
 * @param {any} schema
 */
function sanitizeAgentImport(raw, targetProfile, schema) {
 if (!(raw instanceof Uint8Array) || raw.byteLength < 1 || raw.byteLength > agentArchiveLimit) throw new TarError('tooLarge', 'agent file is too large');
 const parsed = parseTarGz(raw, { ...unpackedLimits, skipLinks: false });
 const root = archiveRoot(parsed);
 if (!root) throw new TarError('invalid', 'agent archive has no single root');
 /** @type {Map<string,Buffer>} */
 const files = new Map();
 for (const [path, data] of parsed.files) if (path.startsWith(`${root}/`)) files.set(path.slice(root.length + 1), data);
 const manifestBytes = files.get('gtmworks.json');
 let manifest = null;
 if (manifestBytes) {
  if (manifestBytes.length > 512 * 1024) throw new TarError('invalid', 'manifest is too large');
  try { manifest = JSON.parse(manifestBytes.toString('utf8')); } catch { throw new TarError('invalid', 'manifest is not JSON'); }
  if (!maybeObject(manifest) || manifest.version !== 1 || !maybeObject(manifest.agent)) throw new TarError('invalid', 'manifest is not an Agent file');
 }
 const profileYaml = yamlObject(textFile(files, 'profile.yaml') ?? '');
 const configYaml = yamlObject(textFile(files, 'config.yaml') ?? '');
 const rawName = maybeObject(manifest?.agent) ? manifest.agent.name : profileYaml?.display_name ?? profileYaml?.name;
 const rawAbout = maybeObject(manifest?.agent) ? manifest.agent.about : profileYaml?.description;
 const clean = cleanAgentName(typeof rawName === 'string' ? rawName : '');
 if (clean.state !== 'ok') throw new TarError('invalid', 'agent has no usable name');
 const about = typeof rawAbout === 'string' && rawAbout.length <= 20000 && !secretLike(rawAbout) ? rawAbout.trim() : '';
 const settingsSource = maybeObject(manifest?.settings) ? manifest.settings : configYaml ?? {};
 const settings = portableSettings(settingsSource, schema);
 const model = modelPairOf(manifest?.model ?? (typeof configYaml?.model === 'string' ? { provider: String(configYaml.provider ?? ''), model: configYaml.model } : maybeObject(configYaml?.model) ? { provider: configYaml.model.provider, model: configYaml.model.default ?? configYaml.model.model } : null));
 const skillsOff = skillsOffOf(manifest ? manifest.skillsOff : maybeObject(configYaml?.skills) ? configYaml.skills.disabled : null);
 const fallback = fallbackOf(manifest?.fallback);
 const soul = textFile(files, 'SOUL.md');
 const skills = ownSkills(files);
 /** @type {Map<string,Buffer>} */
 const cleanFiles = new Map();
 cleanFiles.set('SOUL.md', Buffer.from(soul ?? '', 'utf8'));
 for (const [path, data] of skills) cleanFiles.set(path, data);
 // The model goes in with the profile: the Engine's own route refuses one whose Provider's key the profile does not hold
 // yet, and the Company's keys are given to it once it is recorded (lib/engine/agents.mjs giveProviders).
 cleanFiles.set('config.yaml', Buffer.from(dump(ownConfig(model, skillsOff), { noRefs: true, lineWidth: -1 }), 'utf8'));
 const archive = buildTarGz(targetProfile, cleanFiles, { dirs: ['memories', 'sessions', 'skills', 'cron'] });
 return { name: clean.name, about, settings, model, fallback, profile: targetProfile, archive };
}

/** @param {string} name */
const fileNameOf = name => `${String(name).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'agent'}.tar.gz`;

/**
 * Exports one Agent of a Company as a clean file for another Company. The Engine writes its own export to a path on its
 * disk, gtmworks reads it, keeps only what travels, logs the export in the source Company and answers the bytes; the
 * Engine's temporary path is removed whatever happened.
 * @param {any} db the signed-in Administrator's session
 * @param {{company:string,agent:string}} asked
 * @returns {Promise<{state:'exported',body:Uint8Array,name:string,filename:string}|{state:'invalid'|'notAllowed'|'missing'|'noEngine'|'unreachable'|'refused'|'failed'}>}
 */
export async function exportAgentFile(db, { company, agent }) {
 if (!isUuid(company) || !isUuid(agent)) return { state: 'invalid' };
 const { data: row, error: readError } = await db.from('hermes_agents').select('id,name,profile').eq('id', agent).eq('company_id', company).maybeSingle();
 if (readError) return { state: 'failed' };
 if (!row || typeof row.profile !== 'string') return { state: 'missing' };
 const engine = await companyEngine(company, { reader: db });
 if (!engine) return { state: 'noEngine' };
 const on = engine.on(row.profile);
 if (!on) return { state: 'missing' };
 const [about, config, schema, modelRead, fallbackRead] = await Promise.all([
  on.agents.read(row.profile),
  on.config.readSaved(),
  on.config.schema(),
  on.models.ofProfiles([row.profile]),
  on.models.fallbackChain(),
 ]);
 if (about.state === 'missing' || config.state === 'missing') return { state: 'missing' };
 if (about.state === 'refused' || config.state === 'refused' || schema.state === 'refused') return { state: 'refused' };
 if (about.state !== 'found' || config.state !== 'found' || schema.state !== 'found') return { state: 'unreachable' };
 const output = transferPath();
 let cleanup = output;
 /** @type {{files:Map<string,Buffer>,dirs:Set<string>}} */
 let raw;
 try {
  const exported = await on.agents.exportProfile({ name: row.profile, output });
  if (exported.state !== 'exported') return { state: stateOf(exported.state) };
  cleanup = exported.path;
  const answer = await on.agents.readArchive(exported.path);
  if (!answer?.body) return { state: 'failed' };
  // The Engine's archive holds the whole profile, its Conversations, attachments and work folder included: only what
  // travels is read out of it, so an Agent with months of work exports like a new one.
  raw = await pickFromTarGz(answer.body, path => /^[^/]+\/(SOUL\.md$|config\.yaml$|skills\/)/.test(path), exportLimits);
 } catch (failure) { return { state: failure instanceof TarError ? 'failed' : 'unreachable' }; } finally {
  await on.agents.removeArchive(cleanup).catch(() => {});
 }
 const source = config.config;
 const settings = portableSettings(source, schema.schema);
 const model = modelRead.state === 'found' && modelRead.models?.[row.profile] ? modelPairOf(modelRead.models[row.profile]) : null;
 const fallback = fallbackRead.state === 'found' && Array.isArray(fallbackRead.chain) ? fallbackOf(fallbackRead.chain) : [];
 let archive;
 try {
  // SOUL.md comes from the Engine's archive when it has one; a profile that lost it exports its readable instructions.
  const root = archiveRoot(raw);
  const inside = root ? new Map([...raw.files.entries()].filter(([path]) => path.startsWith(`${root}/`)).map(([path, data]) => [path.slice(root.length + 1), data])) : new Map();
  let soul = textFile(inside, 'SOUL.md');
  if (soul === null) {
   const instructions = await on.souls.readInstructions(row.profile);
   soul = instructions.state === 'found' ? instructions.instructions : '';
  }
  archive = sanitizeAgentExport({
   inside,
   name: typeof row.name === 'string' ? row.name : '',
   about: typeof about.agent?.description === 'string' ? about.agent.description : '',
   soul,
   settings,
   model,
   fallback,
   skillsOff: skillsOffOf(maybeObject(source.skills) ? source.skills.disabled : null),
  });
 } catch (failure) {
  if (failure instanceof TarError) return { state: failure.code === 'tooLarge' ? 'failed' : 'failed' };
  return { state: 'failed' };
 }
 const { error: logError } = await db.rpc('log_agent_export', { c: company, a: agent });
 if (logError) {
  if (logError.code === 'P0002') return { state: 'missing' };
  return { state: logError.code === '42501' || logError.message === 'agentExportNotAllowed' ? 'notAllowed' : 'failed' };
 }
 return { state: 'exported', body: archive, name: String(row.name || 'agent'), filename: fileNameOf(String(row.name || 'agent')) };
}

/** @param {any} engine @param {any} on @param {{name:string,about:string,settings:Record<string,unknown>,fallback:{provider:string,model:string}[]}} manifest @param {any} schema */
async function configureImportedAgent(engine, on, manifest, schema) {
 for (const [setting, value] of Object.entries(portableFlat(manifest.settings, schema))) {
  const checked = await checkSetting(on, { setting, value });
  if (checked.state !== 'ok') {
   if (checked.state === 'invalid' || checked.state === 'owned' || checked.state === 'held' || checked.state === 'unknown' || checked.state === 'installOnly' || checked.state === 'profileOnly') continue;
   return { state: checked.state };
  }
  const written = await writeSettings(on, { pairs: [[setting, value]] });
  if (written.state === 'saved' || written.state === 'unchanged') continue;
  if (written.state === 'invalid' || written.state === 'owned' || written.state === 'held' || written.state === 'unknown' || written.state === 'installOnly' || written.state === 'profileOnly') continue;
  return { state: written.state };
 }
 if (manifest.fallback.length) {
  await on.models.writeFallbackChain({ chain: manifest.fallback, legacy: false });
 }
 if (manifest.about) {
  const written = await on.agents.writeAbout({ name: manifest.profile, description: manifest.about });
  if (written.state !== 'written') return { state: written.state === 'refused' || written.state === 'unreachable' ? 'unreachable' : 'failed' };
 }
 return { state: 'configured' };
}

/**
 * Imports an Agent file into a Company as a new Agent: the Engine imports a clean profile under a fresh id, gtmworks
 * gives it the Company's shared Skills, its Run key and start folder, applies the file's portable settings, records the
 * Agent and its import in the Company's log, and removes every temporary file and any half-made profile. Only an
 * Administrator may import; an existing Agent's name is never overwritten.
 * @param {any} db the signed-in Administrator's session
 * @param {{company:string,file:{body:Uint8Array}}} asked
 * @returns {Promise<{state:'imported',agent:{id:string,name:string}}|{state:'refused',error:string,status:number}>}
 */
export async function importAgentFile(db, { company, file }) {
 const no = (/** @type {string} */ error, /** @type {number} */ status) => ({ state: 'refused', error, status });
 if (!isUuid(company) || !file?.body?.byteLength || file.body.byteLength > agentArchiveLimit) return no(file?.body?.byteLength ? 'agentImportTooLarge' : 'agentImportInvalid', file?.body?.byteLength ? 413 : 400);
 const engine = await companyEngine(company, { reader: db });
 if (!engine) return no('agentImportNoEngine', 503);
 const defaultOn = engine.on('default');
 if (!defaultOn) return no('agentImportNoEngine', 503);
 const schemaRead = await defaultOn.config.schema();
 if (schemaRead.state === 'refused') return no('agentImportNotAllowed', 403);
 if (schemaRead.state !== 'found') return no('agentImportUnreachable', 503);
 const schema = schemaRead.schema;
 let clean;
 try {
  const probeProfile = `ag-${randomUUID().replaceAll('-', '')}`;
  clean = sanitizeAgentImport(file.body, probeProfile, schema);
 } catch (failure) {
  if (failure instanceof TarError) return no(failure.code === 'tooLarge' ? 'agentImportTooLarge' : 'agentImportInvalid', failure.code === 'tooLarge' ? 413 : 400);
  return no('agentImportInvalid', 400);
 }
 // An Administrator of this Company is not offered another Agent's name: the database checks it once more under its lock.
 const { data: takenRows, error: takenError } = await db.from('hermes_agents').select('name').eq('company_id', company);
 if (takenError) return no('agentImportFailed', 500);
 const names = Array.isArray(takenRows) ? takenRows.map(row => typeof row?.name === 'string' ? row.name.trim().toLowerCase() : '') : [];
 if (names.includes(clean.name.toLowerCase())) return no('agentImportTaken', 409);
 const agentId = randomUUID();
 const profile = `ag-${agentId.replaceAll('-', '')}`;
 clean = sanitizeAgentImport(file.body, profile, schema);
 const on = engine.on(profile);
 if (!on) return no('agentImportFailed', 500);
 const temp = transferPath();
 let created = false;
 try {
  const uploaded = await on.agents.putArchive({ path: temp, body: clean.archive });
  if (uploaded.state !== 'uploaded') return no(uploaded.state === 'refused' ? 'agentImportNotAllowed' : 'agentImportUnreachable', uploaded.state === 'refused' ? 403 : 503);
  const imported = await on.agents.importProfile({ archive: temp, name: profile });
  if (imported.state !== 'imported') {
   if (imported.state === 'exists') return no('agentImportTaken', 409);
   if (imported.state === 'invalid') return no('agentImportInvalid', 400);
   return no(imported.state === 'refused' ? 'agentImportNotAllowed' : 'agentImportUnreachable', imported.state === 'refused' ? 403 : 503);
  }
  created = true;
  const space = await defaultOn.skills.provideCompanySpace({ name: sharedSpace(company), skills: lockedSkills });
  if (space.state !== 'provided' || !space.folder) return no('agentImportUnreachable', 503);
  const main = (await seenAgents(db, company))?.find(row => row.main)?.profile;
  const provided = await on.agents.provide({
   name: profile, soul: '', config: profileConfig(profile),
   shared: { folder: space.folder, skills: sharedSkillNames }, displayName: clean.name, archiveOf: main,
  });
  if (provided.state !== 'configured') return no(provided.state === 'refused' ? 'agentImportNotAllowed' : 'agentImportUnreachable', provided.state === 'refused' ? 403 : 503);
  clean = { ...clean, profile };
  const configured = await configureImportedAgent(engine, on, clean, schema);
  if (configured.state !== 'configured') return no(configured.state === 'invalid' || configured.state === 'missing' ? 'agentImportInvalid' : 'agentImportUnreachable', configured.state === 'invalid' || configured.state === 'missing' ? 400 : 503);
  const { data: kept, error: recorded } = await db.rpc('import_hermes_agent', { c: company, agent: agentId, agent_name: clean.name });
  if (recorded) {
   if (recorded.message === 'agentImportTaken' || recorded.code === '23505') return no('agentImportTaken', 409);
   if (recorded.message === 'agentImportNotAllowed' || recorded.code === '42501') return no('agentImportNotAllowed', 403);
   return no('agentImportFailed', 500);
  }
  created = false;
  return { state: 'imported', agent: { id: agentId, name: typeof kept === 'string' ? kept : clean.name } };
 } finally {
  await on.agents.removeArchive(temp).catch(() => {});
  if (created) await engine.agents.remove(profile).catch(() => {});
 }
}
