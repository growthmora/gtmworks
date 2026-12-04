import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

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

/**
 * A product text with its comments blanked, their lines kept. The text is read by TypeScript's parser, as the build
 * reads it, so strings, template literals, regex literals and JSX text are kept whole: a `//` or a quote inside one hides
 * nothing, as an address in a string (#1144), `/\/\//` or `/"/` (#1198), or an apostrophe in JSX text (#1291). A
 * comment is what lies in the trivia between two tokens: `{/* … *\/}` and a comment inside a tag are blanked too.
 * `file` names the text's kind: a `.ts` file is read without JSX, so its `<T>value` stays a cast; any other, a plain
 * `.js` or `.mjs` among them, is read with it. A text that does not parse throws.
 * @param {string} text @param {string} [file]
 */
export function withoutComments(text, file = 'code.tsx') {
 const kind = /\.[cm]?ts$/.test(file) ? ts.ScriptKind.TS : /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.JSX;
 const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
 // A text the parser cannot read could hide a comment from it: the check fails on it rather than pass it.
 const error = /** @type {{parseDiagnostics?: ts.Diagnostic[]}} */ (source).parseDiagnostics?.[0];
 if (error) throw new Error(`${file} does not parse: ${ts.flattenDiagnosticMessageText(error.messageText, ' ')}`);
 const chars = text.split('');
 /** Blanks every comment in the trivia that starts at `pos`, its newlines kept. @param {number} pos */
 const blank = pos => {
  // A comment on the previous token's line is its trailing one; the rest lead the next token.
  for (const comment of [...ts.getTrailingCommentRanges(text, pos) || [], ...ts.getLeadingCommentRanges(text, pos) || []]) {
   for (let at = comment.pos; at < comment.end; at += 1) if (text[at] !== '\n') chars[at] = ' ';
  }
 };
 /** @param {ts.Node} node */
 const visit = node => {
  // JSX text has no trivia: what looks like a comment in it is text. A JSDoc node lies inside a comment.
  if (node.kind === ts.SyntaxKind.JsxText || (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode)) return;
  const children = node.getChildren(source);
  if (children.length === 0) blank(node.pos);
  else children.forEach(visit);
 };
 visit(source);
 return chars.join('');
}

// The lists the six checks hold, kept here so the register of tables (supabase/register.json, #1033) reads the same
// ones: a table is "off" on the register exactly when one of these checks lists it.
// tests/old-board-off.test.mjs (#846): the old Card tables. They were dropped by
// 20270609000001_old_board_dropped_cutover.sql (#1296), so they are no switched-off group of the register any more; the
// check stays, so no product code names them again.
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
