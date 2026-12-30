// The one search box's "In messages" (#1551): the Engine's own full-text search over a profile's sessions, cut to the
// person's own Conversations. gtmworks keeps nothing of it (ADR 0033): no index, no copy of the words; the query goes to
// the Engine as typed, and the box gets back only a Conversation's id, the number its page draws the message under and the
// Engine's snippet.
//
import { perGroup } from './command-search.mjs';
import { noteSnippet } from './engine-notes.mjs';

// Each hit names the session it matched and the compression root it was deduped by; either may be the session a
// Conversation's row names. A hit for a session no row of the person's names is another person's Conversation on the
// same Agent's profile, and is never listed. One hit for each Conversation: the Engine's order is its ranking.
// A match inside a tool's output (`role: 'tool'`, #2943) is never listed: its snippet is the tool's raw answer (a file
// write's `{"bytes_written": …}`), and a person searches what was said. Hermes Desktop shows it raw as the row's
// preview (v0.23.0 apps/desktop/src/app/chat/sidebar/index.tsx searchResultToSession). gtmworks's
// plugin searches what was said alone (session_search.py); the Engine's own route, read from an earlier plugin, does not.
// A match inside an assistant's tool call is never listed either (#3285): the Engine's index holds an assistant's
// `tool_calls` beside its words (v0.23.0 hermes_state_common.py messages_fts: content, tool_name, tool_calls), and such a
// hit carries `role: 'assistant'` and a snippet cut from the call as stored, `json.dumps(tool_calls)`
// (hermes_state_messages.py). The route names no column, so the call is told by its own shape in the snippet: its keys
// (`"type": "function"`, `"function": {"name"`, `"arguments": "`), or its arguments, a JSON string inside the JSON, whose
// quotes are stored escaped (`\"`) and whose letters outside ASCII as `\uXXXX`; what an assistant said is stored as it
// was written, so its words seldom hold either (a code answer quoting an escaped string would be left out, as would a
// reply the Engine stored as structured content, itself `json.dumps` and as raw). Only an assistant's hit is read this
// way: a person's message has no tool calls, and JSON they pasted in their words is found.
// shortcut: a snippet whose whole window falls on plain words inside an argument (a long `pip install` line) has none of
// these marks and is still listed. Upgrade when the Engine's search names the column it matched or takes a column filter.
// Nor is a match inside the Engine's own note of a model or a personality switched (#4477): it is stored as the person's, and
// the route's hit names no kind, so it is told by its fixed words (lib/engine-notes.mjs).
const toolCallShape = /"type": "function"|"function": \{"name"|"arguments": "|\\"|\\u[0-9a-fA-F]{4}/;
/** Whether a hit's words are a tool's, its output (#2943) or an assistant's call (#3285), or the Engine's note (#4477), not
 * what was said.
 * @param {{role?:string|null,snippet:string}} hit */
const unsaid = hit => hit.role === 'tool' || (hit.role === 'assistant' && toolCallShape.test(hit.snippet)) || (hit.role === 'user' && noteSnippet(hit.snippet));

// The box shows four of a group (lib/command-search.mjs perGroup), and it drops a hit whose Conversation its name
// already lists under Conversations: the box keeps two groups' worth, so four still remain after the four names can hide.
const kept = perGroup * 2;

/**
 * The hits that are the person's own, one for each Conversation, in the Engine's order, two groups' worth at most.
 * `failed` is true when a profile the person has Conversations on did not answer: the other profiles' hits stay, and
 * the box says messages could not be searched.
 * @param {{state:'found'|'missing'|'refused'|'unreachable',hits:{session:string,root:string,snippet:string,role?:string|null,message?:any}[]|null}[]} reads
 * @param {{id:string,session?:string|null,profile?:string|null}[]} conversations
 * @param {(message:any,profile:string)=>number|null} [numberOf] the number the chat's page draws a message under, which the
 *  chat is then opened at; null for one it draws none for
 * @returns {{items:{id:string,snippet:string,message?:number}[],failed:boolean}}
 */
export function ownMessageHits(reads, conversations, numberOf = () => null) {
 const own = new Map();
 for (const chat of conversations) if (chat.session) own.set(chat.session, chat);
 const seen = new Set(); const items = []; let failed = false;
 for (const read of reads) {
  if (read.state !== 'found') { failed = true; continue; }
  // Every profile's answer is read even once the box's own are found, so a later profile that did not answer is still
  // said; only the adding of hits stops.
  for (const hit of read.hits ?? []) {
   if (items.length >= kept) break;
   const chat = own.get(hit.session) ?? own.get(hit.root);
   if (!chat || seen.has(chat.id) || !hit.snippet || unsaid(hit)) continue;
   const message = hit.message && chat.profile ? numberOf(hit.message, chat.profile) : null;
   seen.add(chat.id); items.push({ id: chat.id, snippet: hit.snippet, ...(message === null ? {} : { message }) });
  }
 }
 return { items, failed };
}

/**
 * With the hits in the Conversations a person put away (#5304), after those in the others. They are searched only when the
 * others leave room in the box: a search that finds enough asks the Engine for nothing more.
 * @param {{items:{id:string,snippet:string,message?:number}[],failed:boolean}} found
 * @param {{id:string,session?:string|null,profile?:string|null}[]} archived
 * @param {(archived:any[])=>Promise<any[]>} read what the Engine answers for these alone, a read for each profile
 * @param {(message:any,profile:string)=>number|null} [numberOf]
 */
export async function withArchivedHits(found, archived, read, numberOf) {
 if (found.items.length >= perGroup || !archived.length) return found;
 const put = ownMessageHits(await read(archived), archived, numberOf);
 return { items: [...found.items, ...put.items].slice(0, kept), failed: found.failed || put.failed };
}
