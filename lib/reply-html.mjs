// What Copy puts beside a reply's Markdown (#5307): the same words as HTML, so an email, a document or a sheet they are
// pasted in takes their headings, lists, tables, links and bold, not the marks. A field of plain text, gtmworks's own
// among them, takes the Markdown as before. It is made of the parts the screen draws (./reply-markdown.mjs), so it holds
// no HTML an Agent wrote, no link but to the web or an address, and nothing of the page's look.
import { blockWords, inlineWords, parseReply, pasteSafe, plainOf } from './reply-markdown.mjs';
import { lineDirection } from './card-description.mjs';
import { csvTable, filePreviewKind } from './file-preview.mjs';

/** @typedef {import('./reply-markdown.mjs').Block} Block @typedef {import('./reply-markdown.mjs').Inline} Inline */
const marks=/** @type {Record<string,string>} */({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'});
const safe=(/** @type {string} */words)=>words.replace(/[&<>"]/g,mark=>marks[mark]);
/** @param {Inline[]} parts @returns {string} */
const inline=parts=>parts.map(part=>{
 switch(part.kind) {
  case 'text': return safe(part.text);
  case 'break': return '<br>';
  case 'code': return `<code>${safe(part.text)}</code>`;
  case 'link': return `<a href="${safe(part.href)}">${inline(part.children)}</a>`;
  // A file's path is the Agent's own folder: elsewhere it leads nowhere, so its words stand alone.
  case 'file': return inline(part.children);
  default: return `<${part.kind}>${inline(part.children)}</${part.kind}>`;
 }
}).join('');
const way=(/** @type {string} */words)=>{ const main=lineDirection(words); return main?` dir="${main}"`:''; };
// A table keeps its lines, and a cell a spreadsheet would run is the words it shows, as the table's own Copy has it.
/** @typedef {{words:string,html:string,faces:string}} Cell */
/** @param {Cell[][]} rows the first is the head where `head` says so @param {boolean} head @param {('start'|'end')[]} [align] */
function table(rows,head,align=[]) {
 const facing=way(rows.flat().map(cell=>cell.words).join(' ')), end=facing.includes('rtl')?'left':'right';
 const row=(/** @type {Cell[]} */cells,/** @type {'th'|'td'} */tag)=>`<tr>${cells.map(({words,html,faces},at)=>`<${tag}${faces}${align[at]==='end'?` align="${end}"`:''}>${pasteSafe(words)===words?'':'\''}${html}</${tag}>`).join('')}</tr>`;
 return `<table${facing} border="1" cellpadding="6" style="border-collapse:collapse">${head?`<thead>${row(rows[0],'th')}</thead>`:''}<tbody>${rows.slice(head?1:0).map(cells=>row(cells,'td')).join('')}</tbody></table>`;
}
/** A reply's parts as HTML. @param {Block[]} parts @returns {string} */
export const blocksHtml=parts=>parts.map(part=>{
 const facing=way(blockWords(part));
 switch(part.kind) {
  case 'heading': return `<h${part.level}${facing}>${inline(part.inline)}</h${part.level}>`;
  case 'paragraph': return `<p${facing}>${inline(part.inline)}</p>`;
  case 'quote': return `<blockquote${facing}>${blocksHtml(part.blocks)}</blockquote>`;
  case 'code': return `<pre dir="ltr"><code>${safe(part.copy)}</code></pre>`;
  case 'table': { const cell=(/** @type {Inline[]} */inside)=>({words:plainOf(inside),html:inline(inside),faces:way(inlineWords(inside))}); return table([part.head,...part.rows].map(row=>row.map(cell)),true,part.align); }
  case 'list': { const tag=part.ordered?'ol':'ul';
   return `<${tag}${facing}${part.ordered&&part.start!==1?` start="${part.start}"`:''}>${part.items.map(item=>`<li${way(blockWords({...part,items:[item]}))}>${item.done===undefined?'':item.done?'☑ ':'☐ '}${inline(item.inline)}${blocksHtml(item.blocks)}</li>`).join('')}</${tag}>`; }
 }
}).join('');

/** A reply's words as HTML. @param {string} text */
export const replyHtml=text=>blocksHtml(parseReply(text));

/** A text file's words as HTML where its preview draws more than its words: a Markdown file's and a CSV's; '' for any other. @param {string} name @param {string} text */
export function fileHtml(name,text) {
 if(/\.(?:md|markdown)$/i.test(name)) return replyHtml(text);
 if(filePreviewKind(name,'')!=='table') return '';
 const {head,rows}=csvTable(text,Number.MAX_SAFE_INTEGER);
 return table([...head?[head]:[],...rows].map(row=>row.map(words=>({words,html:safe(words),faces:way(words)}))),!!head);
}
