import { linkOf } from './clean.mjs';

// An indented list or a Markdown list, read as a branch (#5050): each line a node, its level by how far it is indented, by
// its bullet or number, or by its Markdown heading.
/** @typedef {{title:string,link?:string,kids:Listed[]}} Listed */
const marked = /^(?:[-*+•‣◦▪–—]|\(?\d{1,3}[.)]|\(?[a-zA-Z\u0660-\u0669][.)])\s+(?:\[[ xX]\]\s+)?/;
const heading = /^(#{1,6})\s+/;

/** A line's words with Markdown's own marks taken off, and its link when it holds one. @param {string} line @returns {{title:string,link?:string}} */
function wordsOf(line) {
 let link; const title = line.replace(/!?\[([^\]]*)\]\(\s*<?([^\s)>]+)>?[^)]*\)/g, (_, /** @type {string} */ words, /** @type {string} */ to) => { link ??= linkOf(to) ?? undefined; return words || to; })
  .replace(/(\*\*|__)(\S(?:.*?\S)?)\1/g, '$2').replace(/(^|[\s(])[*_](\S(?:[^*_]*\S)?)[*_](?=$|[\s).,;:!?])/g, '$1$2').replace(/`([^`]+)`/g, '$1').replace(/~~(.+?)~~/g, '$1').trim();
 if (!link && /^https?:\/\/\S+$/i.test(title)) link = linkOf(title) ?? undefined;
 return link ? { title, link } : { title };
}

/** The branches a pasted text writes, the first `most` nodes of it. @param {string} text @returns {Listed[]} */
export function listed(text, most = 500) {
 /** @type {Listed[]} */ const top = [];
 /** The open levels, from the outside in: `at` is a heading's own level, or how far a line is indented under it. @type {{head:boolean,at:number,kids:Listed[]}[]} */
 let open = []; let count = 0;
 for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
  if (!raw.trim() || /^\s*(?:-{3,}|\*{3,}|_{3,}|```.*)\s*$/.test(raw)) continue;
  if (count >= most) break;
  const lead = /** @type {RegExpMatchArray} */ (raw.match(/^\s*/))[0].replace(/\t/g, '    ').length; const line = raw.trim();
  const head = line.match(heading);
  const words = wordsOf(line.replace(heading, '').replace(head ? /\s+#+$/ : marked, ''));
  if (!words.title) continue;
  const at = head ? head[1].length : lead;
  // Out of every level that is not outside this line: a heading ends the lines and the headings of its level under it.
  while (open.length && (head ? !open[open.length - 1].head || open[open.length - 1].at >= at : !open[open.length - 1].head && open[open.length - 1].at >= at)) open.pop();
  const node = { ...words, kids: [] };
  (open[open.length - 1]?.kids ?? top).push(node); open.push({ head: Boolean(head), at, kids: node.kids }); count += 1;
 }
 return top;
}
