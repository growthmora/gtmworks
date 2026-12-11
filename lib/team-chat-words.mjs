// The words a Member sent with files (#2084), the Engine's blocks after them taken off. The Engine appends them after the words
// (agent/context_references.py, docs/engine-probes/team-chat-file.md question 3): a `--- Context Warnings ---` block of `- @…`
// lines when a reference could not be read, then `--- Attached Context ---`, a blank line and one entry per reference, each
// opening with its mark and the reference (`📄 @file:…`, `📎 @file:…`, `🌐 @url:…`). Each cut is anchored to that shape, so a
// heading the Member typed stays theirs, and a heading inside an attached file's text, which comes after the Engine's own, is
// never where the cut starts.
// Where each concern of the Conversation lives: docs/conversation-code.md.

const attached=/\n\n--- Attached Context ---\n\n(?:📄|📎|🌐) @(?:file|folder|url):/u;
const warnings=/\n\n--- Context Warnings ---\n(?:- @(?:file|folder|url):[^\n]*(?:\n|$))+$/;

/** The Member's own words of a stored message, the Engine's blocks after them left out. @param {string} text */
export function withoutEngineBlocks(text) {
 const at=text.search(attached);
 const words=at<0?text:text.slice(0,at);
 const warned=words.search(warnings);
 return warned<0?words:words.slice(0,warned);
}
