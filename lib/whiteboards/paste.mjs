import { linkOf } from './clean.mjs';
import { longestTitle } from './kinds/topic.mjs';
import { levelled } from './levels.mjs';

// An indented list or a Markdown list, read as a branch (#5050): each line a node, its level by how far it is indented, by
// its bullet or number, or by its Markdown heading. Lines that begin with > under a branch are its details, as written (#5207),
// and a line that begins with a level in brackets, [Goal] and the rest, is a node of that level (#5239).
/** @typedef {{title:string,link?:string,level?:import('./levels.mjs').Level,note?:string,kids:Listed[]}} Listed */
const marked = /^(?:[-*+•‣◦▪–—]|\(?\d{1,3}[.)]|\(?[a-zA-Z\u0660-\u0669][.)])\s+(?:\[[ xX]\]\s+)?/;
const heading = /^(#{1,6})\s+/; const detail = /^\s*> ?/;

/** A line's words with Markdown's own marks taken off, and its link when it holds one. @param {string} line @returns {Omit<Listed,'kids'>} */
function wordsOf(line) {
 let link; const title = line.replace(/!?\[([^\]]*)\]\(\s*<?([^\s)>]+)>?[^)]*\)/g, (_, /** @type {string} */ words, /** @type {string} */ to) => { link ??= linkOf(to) ?? undefined; return words || to; })
  .replace(/(\*\*|__)(\S(?:.*?\S)?)\1/g, '$2').replace(/(^|[\s(])[*_](\S(?:[^*_]*\S)?)[*_](?=$|[\s).,;:!?])/g, '$1$2').replace(/`([^`]+)`/g, '$1').replace(/~~(.+?)~~/g, '$1').trim();
 if (!link && /^https?:\/\/\S+$/i.test(title)) link = linkOf(title) ?? undefined;
 return { ...levelled(title), ...link ? { link } : {} };
}

/** The branches a pasted text writes, the first `most` nodes of it. @param {string} text @returns {Listed[]} */
export function listed(text, most = 500) {
 /** @type {Listed[]} */ const top = [];
 /** The open levels, from the outside in: `at` is a heading's own level, or how far a line is indented under it. @type {{head:boolean,at:number,node:Listed}[]} */
 let open = []; let count = 0; let allQuoted = true; let apart = false;
 for (let raw of text.replace(/\r\n?/g, '\n').split('\n')) {
  const quoted = detail.test(raw); if (!quoted) { apart = !raw.trim(); allQuoted &&= apart; }
  if (quoted) {
   // Of the nearest branch above that is not indented further than they are.
   const lead = indent(raw); raw = raw.replace(detail, ''); const { node } = open.findLast(level => level.head || level.at <= lead) ?? open[0] ?? {};
   if (node && !allQuoted) { node.note = node.note === undefined ? raw : `${node.note}${apart ? '\n\n' : '\n'}${raw}`; apart = false; continue; }
   // With no branch above, or a list quoted from its first line, they are the list's own lines.
  }
  if (!raw.trim() || /^\s*(?:-{3,}|\*{3,}|_{3,}|```.*)\s*$/.test(raw)) continue;
  if (count >= most) break;
  const lead = indent(raw); const line = raw.trim();
  const head = line.match(heading);
  const words = wordsOf(line.replace(heading, '').replace(head ? /\s+#+$/ : marked, ''));
  if (!words.title) continue;
  const at = head ? head[1].length : lead;
  // Out of every level that is not outside this line: a heading ends the lines and the headings of its level under it.
  while (open.length && (head ? !open[open.length - 1].head || open[open.length - 1].at >= at : !open[open.length - 1].head && open[open.length - 1].at >= at)) open.pop();
  /** @type {Listed} */ const node = { ...words, ...quoted && [...words.title].length > longestTitle ? { note: words.title } : {}, kids: [] };
  (open[open.length - 1]?.node.kids ?? top).push(node); open.push({ head: Boolean(head), at, node }); count += 1;
 }
 return top;
}
/** @param {string} line */
const indent = line => /** @type {RegExpMatchArray} */ (line.match(/^\s*/))[0].replace(/\t/g, '    ').length;
