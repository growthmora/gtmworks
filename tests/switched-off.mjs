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

// The words after which a `/` starts a regex literal rather than a division.
const beforeRegex = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
// The statements whose `(…)` a value follows: a `/` after `if (ok)` starts a regex literal.
const beforeCondition = new Set(['if', 'while', 'for', 'with']);

/**
 * A product text with its comments blanked, their lines kept. Strings, template literals and regex literals are read as
 * a tokenizer reads them and kept whole, so a `//` or a quote inside one hides nothing: an address in a string (#1144),
 * `/\/\//` or `/"/` (#1198), and a template literal nested in another's `${…}`. A `/` starts a regex literal where a
 * value is expected: after an operator, an opening bracket, a comma, a statement's end, a keyword such as `return` or
 * an `if (…)`; after a name, a number, `++`, `--`, a `)` or a `]` it divides; after a `}` it starts one, as a
 * statement after a block does. A `<` is left out of the
 * operators, so a JSX closing tag (`</p>`) is not read as one; a quote or a `/*` that does not close is read as a plain
 * character. JSX text is read as code, so an apostrophe in it can still pair with a later quote on its line (#1291).
 * @param {string} text
 */
export function withoutComments(text) {
 const spaceOrComment = /\s+|\/\*[\s\S]*?\*\/|\/\/[^\n]*/y;
 const quoted = /'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"/y;
 const regex = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
 const templatePart = /(?:\\[\s\S]|(?!\$\{)[^`\\])*(?:`|\$\{|$)/y; // a template's text up to its end or its next `${`
 const nameOrChar = /[\w$]+|\+\+|--|[\s\S]/y;
 const read = (/** @type {RegExp} */ pattern, /** @type {number} */ at) => { pattern.lastIndex = at; return pattern.exec(text)?.[0]; };
 /** The open braces inside each template's `${…}` the scanner is in, innermost last. @type {number[]} */
 const braces = [];
 /** For each open `(`, whether it is an `if`'s, `while`'s, `for`'s or `with`'s, innermost last. @type {boolean[]} */
 const parens = [];
 let out = '';
 let at = 0;
 let previous = ''; // the last token that is not a space or a comment
 let afterCondition = false; // the last token closed an `if (…)`
 /** Keeps a template's text from `at`, and enters its next `${…}` when it has one. */
 const template = () => {
  const part = /** @type {string} */ (read(templatePart, at));
  out += part; at += part.length; previous = '`';
  if (part.endsWith('${')) { braces.push(0); previous = '{'; }
 };
 while (at < text.length) {
  const blanked = read(spaceOrComment, at);
  if (blanked) {
   out += /^\s/.test(blanked) ? blanked : blanked.replace(/[^\n]/g, ' ');
   at += blanked.length;
   continue;
  }
  const char = text[at];
  const inTemplate = braces.length > 0;
  if (char === '`') { out += char; at += 1; template(); afterCondition = false; continue; }
  if (inTemplate && char === '}' && braces.at(-1) === 0) { braces.pop(); out += char; at += 1; template(); afterCondition = false; continue; }
  if (inTemplate && (char === '{' || char === '}')) braces[braces.length - 1] += char === '{' ? 1 : -1;
  const valueExpected = afterCondition || previous === '' || beforeRegex.has(previous) || /^[(,=:[!&|?{};~+\-*%^>]$/.test(previous);
  const token = read(quoted, at) || (char === '/' && valueExpected && read(regex, at)) || /** @type {string} */ (read(nameOrChar, at));
  afterCondition = token === ')' && parens.pop() === true;
  if (token === '(') parens.push(beforeCondition.has(previous));
  out += token;
  at += token.length;
  previous = token;
 }
 return out;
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
export const storedChoiceColumns = {
 agent_profiles: ['model_choice', 'learning_mode_choice'],
 company_profiles: ['model_choice', 'learning_mode_choice'],
};
export const storedChoiceNames = ['company_fallback_models', 'set_company_fallback_model', 'fallback_model_work',
 'model_choice', 'learning_mode_choice', 'set_agent_model', 'set_agent_learning_mode', 'company_learning_modes',
 'company_provider_models', 'set_provider_model', 'provider_names', 'rename_provider'];
// tests/profile-records-off.test.mjs (#1057): the set-up flags of a Company's and an Agent's profile record, and the
// work and record functions that kept them.
export const profileFlags = ['tools_confirmed', 'tools_pending', 'skills_shared'];
export const profileFlagColumns = { agent_profiles: profileFlags, company_profiles: profileFlags };
export const profileRecordFunctions = ['company_profile_work', 'agent_profile_work', 'shared_skills_work', 'record_shared_skills',
 'forget_shared_space', 'shared_skills_active'];
// tests/agent-row-off.test.mjs (#1058): the record of which Agent keeps a Company's profile, and the two columns of an
// Agent's row it alone wrote.
export const agentRowTables = ['company_profile_keepers'];
export const agentRowColumns = { hermes_agents: ['instructions', 'apps'] };
// tests/conversation-model-off.test.mjs (#1095): the two columns that held a Conversation's own model, and the two
// functions that set and refused it. They stay for the previous release (ADR 0023) and leave with their removal spec.
export const conversationModelColumns = { conversations: ['model', 'model_before'] };
export const conversationModelFunctions = ['set_conversation_model', 'refuse_conversation_model'];
// tests/agent-profiles-off.test.mjs (#1097): the second record that named an Agent's profile, the sub-agent switch kept on
// both profile records, an Agent's template, and the previous release's Look functions that read it.
export const agentProfileTables = ['agent_profiles'];
export const agentProfileColumns = { agent_profiles: ['subagents'], company_profiles: ['subagents'], hermes_agents: ['template'] };
export const agentProfileFunctions = ['ready_made_looks', 'agent_look_auto', 'agent_role_temperament', 'give_agent_look'];
// tests/agent-profile-leftovers-off.test.mjs (#1099): the record of a removed Agent's profile kept in the Engine, with the
// trigger function that wrote it and the function that forgot it. Removing an Agent deletes its profile in the Engine.
export const leftoverTables = ['agent_profile_leftovers'];
export const leftoverFunctions = ['keep_agent_profile_leftover', 'forget_agent_profile_leftovers'];

// tests/conversation-archive-off.test.mjs (#1098): gtmworks's own copy of a Conversation's archive mark and the columns
// the worker's "Conversation archive marks" loop carried it to the Engine with, and the functions that wrote and carried
// it. The mark is the Engine session's own, written at the click; who archived and when is the Activity log's
// (conversation_archives). They stay for the previous release (ADR 0023) and leave with their removal spec.
export const conversationArchiveColumns = { conversations: ['archived_at', 'archived_by', 'session_archived', 'session_mark_after', 'session_missing_since'] };
export const conversationArchiveFunctions = ['archive_conversations', 'restore_conversations', 'conversation_sessions_to_mark',
 'conversation_session_marked', 'conversation_session_missing', 'conversation_sessions_later'];

const channelNames = JSON.parse(readFileSync('tests/channel-names.json', 'utf8'));
/** @type {Record<string,{issue:number,tables:string[],functions:string[],columns?:Record<string,string[]>}>} */
const removedNames = JSON.parse(readFileSync('tests/removed-names.json', 'utf8'));
/** The tables and columns that the features ADR 0033 item 6 removes leave with them. */
const removedColumns = {};
for (const { columns = {} } of Object.values(removedNames)) for (const [table, names] of Object.entries(columns)) {
 removedColumns[table] = [...(removedColumns[table] || []), ...names];
}

// The groups the register and the check of what leaves read (#1033, #1090): each switch-off check is one group, with the
// tables, columns and functions it lists. A group's label is what the generated page calls it.
/** @type {{key:string,label:string,check:string,tables?:string[],columns?:Record<string,string[]>,functions?:string[]}[]} */
export const switchOffGroups = [
 { key: 'old-board', label: 'The old board', check: 'tests/old-board-off.test.mjs', tables: oldCardTables },
 { key: 'old-conversation', label: 'The old Conversation record', check: 'tests/old-conversation-off.test.mjs', tables: oldConversationTables },
 { key: 'channels', label: 'Channels', check: 'tests/channels-off.test.mjs', tables: channelNames.tables, functions: channelNames.functions },
 { key: 'stored-choices', label: 'The Company\'s old stored choices', check: 'tests/old-company-choices-off.test.mjs', tables: storedChoiceTables, columns: storedChoiceColumns, functions: storedChoiceNames },
 { key: 'removed', label: 'The features ADR 0033 item 6 removes', check: 'tests/removed-off.test.mjs',
  tables: Object.values(removedNames).flatMap(({ tables }) => tables),
  columns: removedColumns,
  functions: Object.values(removedNames).flatMap(({ functions }) => functions) },
 { key: 'agent-row', label: 'The record of old installs', check: 'tests/agent-row-off.test.mjs', tables: agentRowTables, columns: agentRowColumns },
 { key: 'profile-records', label: 'The records of a profile\'s set-up', check: 'tests/profile-records-off.test.mjs', columns: profileFlagColumns, functions: profileRecordFunctions },
 { key: 'agent-profiles', label: 'The second record of an Agent\'s profile', check: 'tests/agent-profiles-off.test.mjs', tables: agentProfileTables, columns: agentProfileColumns, functions: agentProfileFunctions },
 { key: 'conversation-model', label: 'A Conversation\'s own model', check: 'tests/conversation-model-off.test.mjs', columns: conversationModelColumns, functions: conversationModelFunctions },
 { key: 'profile-leftovers', label: 'The record of a removed Agent\'s kept profile', check: 'tests/agent-profile-leftovers-off.test.mjs', tables: leftoverTables, functions: leftoverFunctions },
 { key: 'conversation-archive', label: 'A Conversation\'s own archive mark', check: 'tests/conversation-archive-off.test.mjs', columns: conversationArchiveColumns, functions: conversationArchiveFunctions },
];

/** Each table a switch-off check lists, with the check's file. @returns {Map<string,string[]>} */
export function switchedOffTables() {
 const off = new Map();
 for (const group of switchOffGroups) for (const table of group.tables || []) off.set(table, [...(off.get(table) || []), group.check]);
 return off;
}

/** Each column a switch-off check lists, with the check's file. @returns {Map<string,{column:string,checks:string[]}[]>} */
export function switchedOffColumns() {
 /** @type {Map<string,{column:string,checks:string[]}[]>} */
 const off = new Map();
 for (const group of switchOffGroups) for (const [table, columns] of Object.entries(group.columns || {})) {
  const listed = off.get(table) || [];
  for (const column of columns) {
   const entry = listed.find(item => item.column === column);
   if (entry) entry.checks.push(group.check);
   else listed.push({ column, checks: [group.check] });
  }
  off.set(table, listed);
 }
 return off;
}
