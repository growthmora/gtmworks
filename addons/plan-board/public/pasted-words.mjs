// What a paste brings in (#5311): words copied in a document, an email, a sheet or a page come with HTML that says which
// are headings, lists, tables and links, and the plain text beside it has lost that. Read by the app (app/copied-look.tsx,
// app/conversation-composer.tsx), a whiteboard and the Plan board's page. A document read here runs and loads nothing. This
// file imports nothing.

// While it is read, marks and kept white space are letters no text holds, so tidying a line never touches them.
const space = '\uE000', line = '\uE001';
const marks = { bold: ['\uE002', '\uE003', '**'], italic: ['\uE004', '\uE005', '_'], struck: ['\uE006', '\uE007', '~~'] };
const unread = new Set(['head', 'style', 'script', 'title', 'template', 'noscript', 'svg', 'math', 'img', 'iframe', 'object', 'select', 'button']);
const paragraphs = new Set(['p', 'blockquote', 'table', 'dl', 'figure']);
const lines = new Set(['address', 'article', 'aside', 'caption', 'dd', 'details', 'div', 'dt', 'figcaption', 'footer', 'form', 'header', 'main', 'nav', 'section', 'summary', 'tr']);

const tidy = words => words.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/^\s+|\s+$/g, '');
const oneLine = words => words.replace(/\s+/g, ' ').trim();
const styleOf = node => node.getAttribute('style') ?? '';
const under = (words, first, rest) => first + words.replace(/\n|\uE001/g, end => end + rest);

/** The words of a node. `as.plain`: with no marks but a list's; `found.kept` is set where the plain text has lost something. */
function read(node, as, found) {
  if (node.nodeType === 3) return as.pre ? node.data.replace(/\r?\n/g, line).replace(/ /g, space) : node.data.replace(/[\s\u00a0]+/g, ' ');
  if (node.nodeType !== 1) return '';
  const tag = node.localName, style = styleOf(node);
  // The mark a word processor writes before a list's words is read with the item.
  if (unread.has(tag) || /mso-list:\s*ignore|display:\s*none/i.test(style)) return '';
  const all = (more = as) => [...node.childNodes].map(child => read(child, more, found)).join('');
  if (tag === 'br') return as.pre ? line : '\n';
  if (tag === 'hr') return as.plain ? '\n\n' : '\n\n---\n\n';
  // Code as an editor or a page gives it. Alone it is the plain text already.
  if (tag === 'pre' || (tag === 'div' && /white-space:\s*pre\s*(?:;|$)/i.test(style))) {
    const code = all({ ...as, pre: true, plain: true }).replace(/^\uE001|\uE001$/g, '');
    return as.plain ? `\n\n${code}\n\n` : `\n\n\`\`\`${line}${code}${line}\`\`\`\n\n`;
  }
  if (as.pre) return lines.has(tag) ? `${all()}${line}` : all();
  if (tag === 'code' || tag === 'kbd' || tag === 'samp') return mark(all({ ...as, plain: true }), as, found, '`', '`');
  if (tag === 'a') return linked(node, all({ ...as, inLink: true }), as, found);
  if (/^h[1-6]$/.test(tag)) {
    const words = oneLine(all({ ...as, bold: true }));
    if (words && !as.plain) found.kept = true;
    return words ? `\n\n${as.plain ? '' : `${'#'.repeat(Number(tag[1]))} `}${words}\n\n` : '';
  }
  if (tag === 'ul' || tag === 'ol') return `\n${list(node, as, found)}\n`;
  if (tag === 'blockquote') { const words = tidy(all()); return words && !as.plain ? `\n\n${under(words, '> ', '> ')}\n\n` : `\n\n${words}\n\n`; }
  if (tag === 'table') return `\n\n${table(node, as, found) ?? all()}\n\n`;
  const item = /mso-list:\s*\S+\s+level(\d)/i.exec(style);
  if (item) {
    const said = [...node.querySelectorAll('[style]')].find(one => /mso-list:\s*ignore/i.test(styleOf(one)))?.textContent ?? '';
    found.kept = true;
    return `\n${space.repeat(2 * (Number(item[1]) - 1))}${/\d+[.)]/.exec(said)?.[0] ?? '-'}${space}${oneLine(all())}\n`;
  }
  const bold = /^(?:b|strong)$/.test(tag) ? !/font-weight:\s*(?:normal|[1-4]00)/i.test(style) : /font-weight:\s*(?:bold|[6-9]00)/i.test(style);
  const italic = /^(?:i|em)$/.test(tag) ? !/font-style:\s*normal/i.test(style) : /font-style:\s*italic/i.test(style);
  const struck = /^(?:s|del|strike)$/.test(tag) || /text-decoration[^;]*line-through/i.test(style);
  const now = { ...as, bold: as.bold || bold, italic: as.italic || italic, struck: as.struck || struck };
  let words = all(now);
  for (const look of ['struck', 'italic', 'bold']) if (now[look] && !as[look]) words = mark(words, as, found, ...marks[look]);
  return paragraphs.has(tag) ? `\n\n${words}\n\n` : lines.has(tag) ? `\n${words}\n` : words;
}
// A mark goes round words of one line, the spaces at their ends outside it.
function mark(words, as, found, open, close) {
  if (as.plain || /[\n\uE001]/.test(words) || !words.trim()) return words;
  found.kept = true;
  return words.replace(/^(\s*)(.*?)(\s*)$/, (_, before, said, after) => `${before}${open}${said}${close}${after}`);
}
// The number of a note, raised beside a word, is a link into the page it was copied from.
function linked(node, inner, as, found) {
  const words = oneLine(inner), address = (node.getAttribute('href') ?? '').trim();
  if (!words || !/^(?:https?:\/\/|mailto:)[^\s<>"]+$/i.test(address) || node.closest('sup') || node.querySelector('sup')) return inner;
  const bare = one => one.replace(/^(?:https?:\/\/|mailto:)/i, '').replace(/\/$/, '');
  if (bare(words) === bare(address)) return inner;
  found.kept = true;
  const mail = address.replace(/^mailto:/i, '').replace(/\?.*$/, '');
  const ends = /^(\s*).*?(\s*)$/s.exec(inner) ?? ['', '', ''];
  return ends[1] + (as.plain ? `${words} (${/^mailto:/i.test(address) ? mail : address})`
    : `[${words.replace(/[[\]]/g, '\\$&')}](${address.replace(/\(/g, '%28').replace(/\)/g, '%29')})`) + ends[2];
}
// A list in a list is written under its item, or beside it, as some documents write it.
function list(node, as, found) {
  let at = Number(node.getAttribute('start') ?? 1) || 1;
  const items = [];
  for (const child of node.children) {
    if (/^[uo]l$/.test(child.localName)) { items.push(under(list(child, as, found), space + space, space + space)); continue; }
    const box = child.querySelector(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > p > input[type=checkbox]');
    let words = tidy(read(child, as, found)).replace(/\n{2,}/g, '\n');
    const drawn = /^[☐☑☒✓]\s*/.exec(words);
    const todo = child.getAttribute('role') === 'checkbox' ? child.getAttribute('aria-checked') === 'true' : box ? box.hasAttribute('checked') : drawn ? drawn[0][0] !== '☐' : null;
    if (drawn) words = words.slice(drawn[0].length);
    if (!words) continue;
    found.kept = true;
    items.push(under(words, `${node.localName === 'ol' ? `${at++}.` : '-'} ${todo === null ? '' : todo ? '[x] ' : '[ ] '}`, space + space));
  }
  return items.join('\n');
}
// A table of words. One that only lays a page out, or is one column, is its lines.
function table(node, as, found) {
  const rows = [...node.rows].map(row => [...row.cells].map(cell => oneLine(tidy(read(cell, { ...as, bold: true }, found)).replaceAll(line, ' ').replaceAll(space, ' ')))).filter(row => row.some(Boolean));
  const width = Math.max(0, ...rows.map(row => row.length));
  if (width < 2 || node.querySelector('table')) return null;
  if (as.plain || as.cells) return rows.map(row => row.join('\t')).join(line).replaceAll('\t', '\uE008');
  found.kept = true;
  const drawn = row => `| ${Array.from({ length: width }, (_, at) => (row[at] ?? '').replaceAll('|', '\\|')).join(' | ')} |`;
  return [drawn(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(drawn)].join('\n');
}

const documentOf = data => new DOMParser().parseFromString(data?.getData('text/html') ?? '', 'text/html').body;
// Words written as Markdown already, as an Agent's answer is copied.
const written = /^#{1,6} \S|\*\*\S|\]\((?:https?:|mailto:)|^\s*```|^\|.*\|\s*$/m;

/**
 * The words a paste brings, as `markdown`; as `words`, with their lists' marks and their links' addresses alone; or as an
 * `outline`, Markdown whose tables stay cells. The clipboard's own text where that says all there is.
 * @param {DataTransfer|null} data @param {'markdown'|'words'|'outline'} [how] @returns {string}
 */
export function pastedWords(data, how = 'markdown') {
  const text = data?.getData('text/plain') ?? '';
  if (written.test(text) || !data?.getData('text/html')) return text;
  const found = { kept: false };
  let words = tidy([...documentOf(data).childNodes].map(node => read(node, { plain: how === 'words', cells: how === 'outline' }, found)).join(''));
  if (!found.kept) return text;
  // Items a word processor wrote as paragraphs are one list.
  words = words.replace(/(?<=^\uE000*(?:-|\d+[.)])\uE000.*)\n+(?=\uE000*(?:-|\d+[.)])\uE000)/gm, '\n');
  // Bold that goes on from one piece to the next is bold once.
  for (const [open, close, said] of Object.values(marks)) words = words.replace(new RegExp(`${close}( *)${open}`, 'g'), '$1').replaceAll(open, said).replaceAll(close, said);
  return words.replaceAll(space, ' ').replaceAll(line, '\n').replaceAll('\uE008', '\t');
}

/** Several lines pasted, as Markdown; one line is a name, as it is. @param {DataTransfer|null} data */
export function pastedLines(data) {
  const text = data?.getData('text/plain') ?? '';
  return text.trim().includes('\n') ? pastedWords(data) : text;
}

/** Whether the files of a paste are only a picture of the words that came with it, as a sheet's cells bring. @param {DataTransfer|null} data */
export const pictureOfWords = data => data?.files.length === 1 && data.files[0].type.startsWith('image/') && !!data.getData('text/plain').trim() && !!documentOf(data).textContent?.trim();

/**
 * A paste into a box that says how it keeps words, in `data-pasted`: `markdown`, `lines` (Markdown where there are several
 * lines, a name where there is one) or `words`. One that changes nothing, or that the box has no room for, is the browser's own.
 * @param {ClipboardEvent} event
 */
export function pasteWords(event) {
  const box = event.target, data = event.clipboardData, how = box?.dataset?.pasted;
  if (!how || event.defaultPrevented || !data || box.readOnly || box.disabled) return;
  const text = data.getData('text/plain'), words = how === 'lines' ? pastedLines(data) : pastedWords(data, how === 'words' ? how : 'markdown');
  const room = box.maxLength < 0 ? Infinity : box.maxLength - box.value.length + (box.selectionEnd - box.selectionStart);
  if (words === text || words.length > room) return;
  event.preventDefault();
  box.ownerDocument.execCommand('insertText', false, words);
}
