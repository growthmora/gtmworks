// The words a Member sent with files (#2084, #2843), the Engine's blocks after them taken off. The Engine appends them after
// the words (agent/context_references.py, docs/engine-probes/team-chat-file.md question 3): a `--- Context Warnings ---` block
// of `- @…` lines when a reference could not be read, then `--- Attached Context ---`, a blank line and one entry per
// reference it read, each opening with its mark and the reference as the words carry it (`📄 @file:…`, `📎 @file:…`).
// Each cut is anchored to that shape and to the message's own `@file:` lines, which open its words: the Attached Context
// block starts where an entry names one of them, and a trailing warnings block counts only when every line names one. So a
// heading the Member typed or quoted stays theirs, and a heading inside an attached file's text, which comes after the
// Engine's own, is never where the cut starts.
// After the Member's words, and before the Engine's blocks, gtmworks writes one block of its own (#3255): where the Agent's
// tools open each file, its copy in the Agent's own folder of the work folder (lib/engine/turns/team-files.mjs). It is the
// Agent's to read and never drawn: it is cut only in its exact shape, one path line for each of the message's files.
// Where each concern of the Conversation lives: docs/conversation-code.md.

const copiesHeading='--- Your copies of the attached files ---';
const copiesSentence='Open each attached file at its path below, in your work folder. A path the attached context gives on the Engine\'s disk is not in your workspace.';
const copiesHead=`\n\n${copiesHeading}\n${copiesSentence}\n`;
// One path line: the Agent's own `attachments/` folder of the work folder (lib/engine/turns/team-files.mjs).
const copyLine=/^- \/work\/(?:co|ag)-[0-9a-f]{32}\/attachments\/[^\n/]+$/;

/** The words of a Team chat Run with the block naming where the Agent's tools open its files, one path a line, in the order
 * of the message's `@file:` lines. No files, no block. @param {string} words @param {string[]} paths */
export function withWorkCopies(words,paths) {
 return paths.length?`${words}${copiesHead}${paths.map(path=>`- ${path}`).join('\n')}`:words;
}

/** The words without gtmworks's block of copies, when they end with it in its exact shape for `count` files.
 * @param {string} text @param {number} count */
export function withoutWorkCopies(text,count) {
 const at=text.lastIndexOf(copiesHead);
 if(at<0||!count) return text;
 const lines=text.slice(at+copiesHead.length).split('\n');
 return lines.length===count&&lines.every(line=>copyLine.test(line))?text.slice(0,at):text;
}

const copiesBlock=new RegExp(`${copiesHead.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}((?:- /work/(?:co|ag)-[0-9a-f]{32}/attachments/[^\\n/]+(?:\\n(?=- /work/)|(?=\\n\\n|$)))+)`,'g');
/** A person's row parted after every such block: the words before each, without the blank line that joined them to the block
 * before, and the paths it names in order. Messages the Engine ran as one Turn (#5168) are one row, and a block closes the
 * message it was sent with; words after the last block have no paths. @param {string} text @returns {{words:string,paths:string[]}[]} */
export function partedByCopies(text) {
 /** @type {{words:string,paths:string[]}[]} */ const parts=[]; let at=0;
 for(const block of text.matchAll(copiesBlock)) {
  parts.push({words:text.slice(at,block.index),paths:block[1].split('\n').map(line=>line.slice(2))});
  at=block.index+block[0].length+2;
 }
 if(!parts.length||at<text.length) parts.push({words:text.slice(at),paths:[]});
 return parts;
}

/** The opening words of a message as the Engine previews them, on one line and cut short with "...", without gtmworks's block
 * of copies. @param {string} preview */
export const withoutPreviewedCopies=preview=>withoutPreviewedBlock(preview,copiesHeading);
/** Such a preview without the block under `heading`: whole, or as much of its heading as the cut left (at least its first
 * letter, so a person's own rule stays). @param {string} preview @param {string} heading */
export function withoutPreviewedBlock(preview,heading) {
 const line=` ${preview}`, whole=line.indexOf(` ${heading}`);
 if(whole>=0) return line.slice(1,Math.max(1,whole));
 if(!line.endsWith('...')) return preview;
 const said=line.slice(0,-3).trimEnd();
 for(let kept=heading.length;kept>=5;kept-=1) {
  const begun=` ${heading.slice(0,kept).trimEnd()}`;
  if(said.endsWith(begun)) return said.slice(1,Math.max(1,said.length-begun.length));
 }
 return preview;
}

const escaped=(/** @type {string} */ text)=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

/** The words without the blocks the Engine wrote after them for the references they hold: the file's text or its place on the
 * Engine's disk, a link's page, a folder's list, and what could not be read. A block counts only where it names one of `refs`.
 * @param {string} text @param {string[]} refs */
export function withoutAttachedContext(text,refs) {
 if(!refs.length) return text;
 const named=`(?:${refs.map(escaped).join('|')})`;
 const at=text.search(new RegExp(`\\n\\n--- Attached Context ---\\n\\n(?:📄|📎|🌐|📁|🧾) ${named}(?=\\s)`,'u'));
 const words=at<0?text:text.slice(0,at);
 const warned=words.search(new RegExp(`\\n\\n--- Context Warnings ---\\n(?:- (?:${named}:|@ context injection warning:)[^\\n]*(?:\\n|$))+$`,'u'));
 return warned<0?words:words.slice(0,warned);
}

/** The Member's own words of a stored message, the Engine's blocks and gtmworks's block of copies after them left out.
 * @param {string} text the words after the message's `@file:` lines @param {string[]} refs those lines */
export const withoutEngineBlocks=(text,refs)=>refs.length?withoutWorkCopies(withoutAttachedContext(text,refs),refs.length):text;
