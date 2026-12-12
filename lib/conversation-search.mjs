// The one search box's "In messages" (#1551): the Engine's own full-text search over a profile's sessions, cut to the
// person's own Conversations. gtmworks keeps nothing of it (ADR 0033): no index, no copy of the words; the query goes to
// the Engine as typed, and the box gets back only a Conversation's id and the Engine's snippet.
//
import { perGroup } from './command-search.mjs';

// Each hit names the session it matched and the compression root it was deduped by; either may be the session a
// Conversation's row names. A hit for a session no row of the person's names is another person's Conversation on the
// same Agent's profile, and is never listed. One hit for each Conversation: the Engine's order is its ranking.
// A match inside a tool's output (`role: 'tool'`, #2943) is never listed: its snippet is the tool's raw answer (a file
// write's `{"bytes_written": …}`), and a person searches what was said. Hermes Desktop shows it raw as the row's
// preview (v0.23.0 apps/desktop/src/app/chat/sidebar/index.tsx searchResultToSession); the Engine's route takes no role
// filter, and it keeps one hit for each session, so a Conversation whose best match is a tool's output is not found by
// words it also said.

// The box shows four of a group (lib/command-search.mjs perGroup), and it drops a hit whose Conversation its name
// already lists under Conversations: the box keeps two groups' worth, so four still remain after the four names can hide.
const kept = perGroup * 2;

/**
 * The hits that are the person's own, one for each Conversation, in the Engine's order, two groups' worth at most.
 * `failed` is true when a profile the person has Conversations on did not answer: the other profiles' hits stay, and
 * the box says messages could not be searched.
 * @param {{state:'found'|'missing'|'refused'|'unreachable',hits:{session:string,root:string,snippet:string,role?:string|null}[]|null}[]} reads
 * @param {{id:string,session?:string|null,archived:boolean}[]} conversations
 * @returns {{items:{id:string,snippet:string}[],failed:boolean}}
 */
export function ownMessageHits(reads, conversations) {
 const own = new Map();
 for (const chat of conversations) if (!chat.archived && chat.session) own.set(chat.session, chat.id);
 const seen = new Set(); const items = []; let failed = false;
 for (const read of reads) {
  if (read.state !== 'found') { failed = true; continue; }
  // Every profile's answer is read even once the box's own are found, so a later profile that did not answer is still
  // said; only the adding of hits stops.
  for (const hit of read.hits ?? []) {
   if (items.length >= kept) break;
   const id = own.get(hit.session) ?? own.get(hit.root);
   if (!id || seen.has(id) || !hit.snippet || hit.role === 'tool') continue;
   seen.add(id); items.push({ id, snippet: hit.snippet });
  }
 }
 return { items, failed };
}
