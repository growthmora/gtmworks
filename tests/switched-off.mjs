import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The checks that keep a switched-off feature off (#846, #883, #924): no product code names a table or a database function
// the feature kept. The tables stay, untouched, until Omar removes them himself (ADR 0033 item 9, ADR 0036 item 6).

// The product's code: what the install runs for a person or an Agent. Tests, fixtures and migrations are not. The old
// board's and the old Conversation record's checks read this; the Channel check reads every file of the scripts too
// (`productAndScripts`), the install proof and the design comparison tool among them.
export const productCode = ['app', 'components', 'lib', 'worker', 'middleware.ts', 'instrumentation.ts', 'server.js', 'scripts/web-server.mjs'];
const code = /\.(?:[cm]?[jt]sx?)$/;

/** Every code file under `roots`. @param {string[]} roots */
export const productFiles = roots => roots.flatMap(root => [...walk(root, path => code.test(path))]);
/** The product's code and every file of the scripts, whatever its kind (shell, SQL, Python, YAML). */
export const productAndScripts = () => [...productFiles(productCode.filter(root => !root.startsWith('scripts/'))), ...walk('scripts', () => true)];

/** @param {string} path @param {(path: string) => boolean} taken @returns {Generator<string>} */
function* walk(path, taken) {
 if (!existsSync(path)) return;
 if (!statSync(path).isDirectory()) { if (taken(path)) yield path; return; }
 for (const name of readdirSync(path)) yield* walk(join(path, name), taken);
}

const escaped = (/** @type {string} */ name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A name that is also a plain word, as a database name only: read from or written into, or embedded in a select. */
const asDatabaseName = (/** @type {string} */ name) => new RegExp([
 `\\bfrom\\s*\\(\\s*['"\`]${name}['"\`]`, // db.from('channels')
 `\\btable\\s*:\\s*['"\`]${name}['"\`]`, // a realtime filter's table:'channels'
 `\\bpublic\\.${name}\\b`,
 `\\b(?:[Ff][Rr][Oo][Mm]|[Ii][Nn][Tt][Oo]|[Uu][Pp][Dd][Aa][Tt][Ee]|[Jj][Oo][Ii][Nn]|[Tt][Aa][Bb][Ll][Ee]|[Rr][Ee][Ff][Ee][Rr][Ee][Nn][Cc][Ee][Ss]|[Tt][Rr][Uu][Nn][Cc][Aa][Tt][Ee]|[Cc][Oo][Pp][Yy])\\s+(?:[Oo][Nn][Ll][Yy]\\s+)?${name}\\b`, // SQL
 `(?:^|['"\`,:])\\s*${name}\\s*(?:!\\w+)?\\s*\\(`, // a select's channels(name), ch:channels(name), channels!inner(name)
].join('|'));

/**
 * Every place a text names one of `names`, as `name` and its line. A name is matched whole: `work_cards` is not found
 * in `kanban_work_cards` or `work_cards_seen`. `word` holds the names that are also plain words (`channels`): one of
 * them counts only where the text uses it as a database name.
 * @param {string[]} names @param {string} text @param {{word?: string[]}} [options]
 */
export function namedIn(names, text, { word = [] } = {}) {
 const patterns = names.map(name => /** @type {const} */ ([name, word.includes(name) ? asDatabaseName(escaped(name)) : new RegExp(`(?<!\\w)${escaped(name)}(?!\\w)`)]));
 return text.split('\n').flatMap((line, at) => patterns.filter(([, pattern]) => pattern.test(line)).map(([name]) => ({ name, line: at + 1 })));
}

// The lists the six checks hold, kept here so the register of tables (supabase/register.json, #1033) reads the same
// ones: a table is "off" on the register exactly when one of these checks lists it.
// tests/old-board-off.test.mjs (#846): the old Card tables.
export const oldCardTables = ['work_cards', 'work_stages', 'work_labels', 'work_card_labels', 'work_checklist', 'work_activity',
 'work_creatives', 'work_versions', 'work_comments', 'work_attachments', 'work_assignees', 'work_card_moves', 'work_card_visits',
 'approval_steps'];
// tests/old-conversation-off.test.mjs (#883): the old Conversation record's tables.
export const oldConversationTables = ['conversation_messages', 'conversation_attachments', 'conversation_queued_turns',
 'conversation_notes', 'conversation_run_notes', 'conversation_run_reservations', 'conversation_run_resets',
 'conversation_run_ran_out', 'conversation_run_ends'];
// tests/old-company-choices-off.test.mjs (#935): the Company's old stored choices, its three tables first, then the
// functions and columns that kept them.
export const storedChoiceTables = ['company_fallback_models', 'company_provider_models', 'provider_names'];
export const storedChoiceNames = ['company_fallback_models', 'set_company_fallback_model', 'fallback_model_work',
 'model_choice', 'learning_mode_choice', 'set_agent_model', 'set_agent_learning_mode', 'company_learning_modes',
 'company_provider_models', 'set_provider_model', 'provider_names', 'rename_provider'];
// tests/agent-row-off.test.mjs (#1058): the record of which Agent keeps a Company's profile, and the two columns of an
// Agent's row it alone wrote.
export const agentRowTables = ['company_profile_keepers'];
export const agentRowColumns = { hermes_agents: ['instructions', 'apps'] };

/** Each table a switch-off check lists, with the check's file. @returns {Map<string,string[]>} */
export function switchedOffTables() {
 const channels = JSON.parse(readFileSync('tests/channel-names.json', 'utf8')).tables;
 /** @type {Record<string,{tables:string[]}>} */
 const removed = JSON.parse(readFileSync('tests/removed-names.json', 'utf8'));
 /** @type {[string,string[]][]} */
 const checks = [
  ['tests/old-board-off.test.mjs', oldCardTables],
  ['tests/old-conversation-off.test.mjs', oldConversationTables],
  ['tests/channels-off.test.mjs', channels],
  ['tests/old-company-choices-off.test.mjs', storedChoiceTables],
  ['tests/removed-off.test.mjs', Object.values(removed).flatMap(({ tables }) => tables)],
  ['tests/agent-row-off.test.mjs', agentRowTables],
 ];
 const off = new Map();
 for (const [check, tables] of checks) for (const table of tables) off.set(table, [...(off.get(table) || []), check]);
 return off;
}
