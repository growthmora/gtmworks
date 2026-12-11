// The words a Member sent with files (#2084, #2843), the Engine's blocks after them taken off. The Engine appends them after
// the words (agent/context_references.py, docs/engine-probes/team-chat-file.md question 3): a `--- Context Warnings ---` block
// of `- @…` lines when a reference could not be read, then `--- Attached Context ---`, a blank line and one entry per
// reference it read, each opening with its mark and the reference as the words carry it (`📄 @file:…`, `📎 @file:…`).
// Each cut is anchored to that shape and to the message's own `@file:` lines, which open its words: the Attached Context
// block starts where an entry names one of them, and a trailing warnings block counts only when every line names one. So a
// heading the Member typed or quoted stays theirs, and a heading inside an attached file's text, which comes after the
// Engine's own, is never where the cut starts.
// Where each concern of the Conversation lives: docs/conversation-code.md.

const escaped=(/** @type {string} */ text)=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

/** The Member's own words of a stored message, the Engine's blocks after them left out.
 * @param {string} text the words after the message's `@file:` lines @param {string[]} refs those lines */
export function withoutEngineBlocks(text,refs) {
 if(!refs.length) return text;
 const named=`(?:${refs.map(escaped).join('|')})`;
 const at=text.search(new RegExp(`\\n\\n--- Attached Context ---\\n\\n(?:📄|📎) ${named}(?=[\\s(])`,'u'));
 const words=at<0?text:text.slice(0,at);
 const warned=words.search(new RegExp(`\\n\\n--- Context Warnings ---\\n(?:- ${named}:[^\\n]*(?:\\n|$))+$`,'u'));
 return warned<0?words:words.slice(0,warned);
}
