// Words selected on a page and copied, as another app takes them. A browser puts the page's own look beside them, so a
// dark page's words came out near white on an email's white, on black blocks, with its icons. What goes with them here
// is what they are: headings, lists, tables, links and bold, and nothing of how the page draws them. The words
// themselves are the browser's own. Read by the Plan board's page (page/shortcuts.js) and by gtmworks's pages
// (app/copied-look.tsx). This file imports nothing.

/** A table copied keeps its lines, which its cells are read by in an email. */
const lines = ' border="1" cellpadding="6" style="border-collapse:collapse"';
const marks = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const asHtml = words => words.replace(/[&<>"]/g, mark => marks[mark]);

// What an element is elsewhere, by its tag here; any other is words alone, or a line of its own where it is drawn as one.
const kept = new Map([...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'strong', 'em', 'del', 'u', 'a'].map(tag => [tag, tag]), ['b', 'strong'], ['i', 'em'], ['s', 'del']]);
// Around the words selected, these go with them: rows are nothing without their table, and bold words are bold.
const around = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'tr', 'strong', 'b', 'em', 'i', 'del', 's', 'a', 'pre', 'code']);
const tagOf = node => node.tagName.toLowerCase();
// Read from the node itself: one the page around the Plan board's frame was handed first is no instance of this page's
// classes (page/shared.js, within).
const isText = node => node.nodeType === 3;
const isHtml = node => node.nodeType === 1 && node.namespaceURI === 'http://www.w3.org/1999/xhtml';
// A Task's description draws each paragraph, each quoted line and each item of a list as a row of its own: what it is in
// `data-t`, how deep in `data-l` (app/card-description.tsx). A heading drawn by its role, as a description's is, counts
// from the titles of the window it stands in: one up.
const rows = { p: 'p', quote: 'blockquote' }, items = { ul: 'ul', ol: 'ol', todo: 'ul' };
const tagElsewhere = node => (node.getAttribute('role') === 'heading' ? `h${Math.min(6, Math.max(2, Number(node.getAttribute('aria-level')) - 1))}` : rows[node.dataset.t] ?? kept.get(tagOf(node)));

function wrapped(node, inner) {
  const tag = tagElsewhere(node);
  const look = getComputedStyle(node);
  if (!inner && tag !== 'td' && tag !== 'th') return '';
  const way = node.hasAttribute('dir') ? ` dir="${look.direction}"` : '';
  // A row's words are the row's own line.
  if (!tag) return /^(?:inline|contents)/.test(look.display) || node.parentElement?.dataset.t ? inner : `<div${way}>${inner}</div>`;
  if (tag === 'a' && !/^(?:https?|mailto):/.test(node.href)) return inner;
  const more = tag === 'a' ? ` href="${asHtml(node.href)}"` : tag === 'ol' && node.start !== 1 ? ` start="${node.start}"` : tag === 'table' ? lines : '';
  return `<${tag}${way}${more}>${inner}</${tag}>`;
}
// Not drawn, not for selecting, or there for a screen reader alone.
function unseen(node) {
  const look = getComputedStyle(node);
  return look.display === 'none' || look.visibility === 'hidden' || (look.userSelect ?? look.webkitUserSelect) === 'none' || (look.position === 'absolute' && node.offsetWidth <= 1);
}
function piece(node, range) {
  if (!range.intersectsNode(node)) return '';
  if (isText(node)) {
    const words = asHtml(node.data.slice(node === range.startContainer ? range.startOffset : 0, node === range.endContainer ? range.endOffset : undefined));
    const at = node.parentElement;
    // Lines the page draws by the words' own line breaks, as a comment's, are lines elsewhere too.
    return at && !at.closest('pre') && /^(?:pre|break-spaces)/.test(getComputedStyle(at).whiteSpace) ? words.replace(/\n/g, '<br>') : words;
  }
  // A drawing is the page's own, as an icon is.
  if (!isHtml(node)) return '';
  if (tagOf(node) === 'br') return '<br>';
  // A picture with words for it is content; one without is the page's own.
  if (tagOf(node) === 'img') return node.alt && !unseen(node) ? `<img src="${asHtml(node.src)}" alt="${asHtml(node.alt)}" width="${node.width}">` : '';
  if (unseen(node)) return '';
  return wrapped(node, inside(node, range));
}
// What an element holds; items drawn as rows are one list again, one in another where it is deeper.
function inside(node, range) {
  let html = ''; const open = [];
  const shut = () => { html += `</li></${open.pop().tag}>`; };
  for (const child of node.childNodes) {
    const tag = isHtml(child) && items[child.dataset.t], words = tag ? range.intersectsNode(child) && inside(child, range) : piece(child, range);
    if (!words) continue;
    const deep = tag ? Number(child.dataset.l) : -1;
    while (open.length && (open.at(-1).deep > deep || (open.at(-1).deep === deep && open.at(-1).tag !== tag))) shut();
    if (!tag) { html += words; continue; }
    if (open.at(-1)?.deep === deep) html += '</li>'; else { html += `<${tag} dir="${child.dir}">`; open.push({ tag, deep }); }
    html += `<li>${child.dataset.t === 'todo' ? child.dataset.c === '1' ? '☑ ' : '☐ ' : ''}${words}`;
  }
  while (open.length) shut();
  return html;
}

/** What the words of a range are, as HTML. @param {Range} range */
export function rangeHtml(range) {
  const root = range.commonAncestorContainer;
  let html = isText(root) ? piece(root, range) : inside(root, range);
  for (let at = isText(root) ? root.parentElement : root; at?.tagName && around.has(tagOf(at)); at = at.parentElement) html = wrapped(at, html);
  return html;
}

/** Answers a copy of words selected on the page. A field's own copy, and one a part of the page answered, stay theirs. @param {ClipboardEvent} event */
export function copyWords(event) {
  const picked = getSelection();
  if (event.defaultPrevented || !event.clipboardData || !picked || picked.isCollapsed || event.target?.closest?.('input, textarea, [contenteditable]')) return;
  const html = Array.from({ length: picked.rangeCount }, (_, at) => rangeHtml(picked.getRangeAt(at))).join('');
  if (!html) return;
  event.clipboardData.setData('text/plain', String(picked).replace(/\u00a0/g, ' '));
  event.clipboardData.setData('text/html', html);
  event.preventDefault();
}
