import { el, notice, onLeaving, say, showOptions, t } from './shared.js';
import { icon } from '../card-icons.js';
import { write } from './board.js';
import { draw } from './lists.js';
import { cardOf, cardWindow, drawCard, initials, saveCard } from './card.js';
import { held, personNamed } from './state.js';
import { finishDictation, micFor, recordingIn, stopDictation, writingIn } from './dictation.js';
import { linkMention, linkOption, linksFound } from './mention-links.js';
import { holds } from '../folded.mjs';
import { begunFirst, named } from '../meant.mjs';
import { keyOf } from '../key-of.mjs';
import { pictureOfWords } from '../pasted-words.mjs';
import { calledApart } from './faces.js';
import { keepWords, keptWords } from './kept-words.js';

// A Plan card's description (#1373, #1701): its Markdown drawn as elements, and its editor, with the list `/`, `@` and
// `:` open, and images pasted, dropped or chosen.
const { read: readMarkdown, direction, emoji } = globalThis.planBoardMarkdown;
/** What is being written in each card's description, by the card's id. */
const drafts = new Map();
// The images on their way to each card, so a card closed and opened again still waits for them before it saves.
const uploading = new Map();
// Each card's latest description sent, so a save that fails after a later one was sent brings back nothing.
const sent = new Map();
// The board each card's draft was started on (#1674): its save and its images name it, so nothing is written on a board
// the card has moved to since, where other people may read it.
const startedOn = new Map();
// The images on their way to each card, as their writes, and the images each card's draft put on it, by their ids (#1674):
// those the person leaves without saving are discarded once every one on its way has come back.
const sending = new Map();
const draftImages = new Map();
// The text each card's draft was opened on, as the Add-on last answered it (#3421): its save names it, and one over a newer
// text is refused with that text, which the editor then shows above the person's own, kept to save again.
const openedOn = new Map();
const newerShown = new Map();
/**
 * A card's last save of this page's own that failed: the text it held and the text it was written over, as the Add-on
 * still holds it. A draft opened on that save's text, while it was on its way, was opened on the text it was written over.
 */
const lostSaves = new Map();
const savedBase = (id, text) => { const lost = lostSaves.get(id); return lost && lost.text === text ? lost.over : text; };
/** What is being written, held for this page and kept in the browser past it (kept-words.js). */
function drafted(id, text) {
  drafts.set(id, text);
  keepWords(`description:${id}`, { text, from: openedOn.get(id) ?? '', board: startedOn.get(id) ?? null });
}
const kept = new Set();
/**
 * A card's description half written when the page went, brought back the first time this page draws the card. An image
 * that was on its way then never came, so the line that held its place goes; words already saved are let go.
 */
function broughtBack(card) {
  if (kept.has(card.id)) return;
  kept.add(card.id);
  const words = keptWords(`description:${card.id}`);
  if (!words) return;
  const text = words.text.replace(/!\[[^\]\n]*\]\(uploading-\d+\)/g, '');
  if (text.trim() === (card.description ?? '').trim()) { keepWords(`description:${card.id}`, null); return; }
  // Changed since by somebody else: the newer text is shown above the person's own, as after a save refused for it.
  if (typeof words.from === 'string' && words.from !== card.description) newerShown.set(card.id, card.description);
  drafts.set(card.id, text); startedOn.set(card.id, words.board ?? null); openedOn.set(card.id, card.description);
}
let uploaded = 0;
/** The open card's description editor while it is open: kept whole across the card being drawn again. */
Object.assign(held, { describing: null });
const largestImage = 10 * 1024 * 1024;
export const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

/** A description's Markdown drawn as elements. */
/**
 * Markdown drawn as elements: a description, or a comment with the people it mentions as the Add-on read them (#1376),
 * and the Agents (#1384), each named as gtmworks has it now, and the Plan cards and boards it mentions (#2455).
 */
export function drawMarkdown(markdown, known = [], agents = []) {
  const inline = (pieces, linked = false) => pieces.map(piece => {
    switch (piece.kind) {
      case 'text': return piece.text;
      case 'break': return el('br');
      case 'strong': return el('strong', {}, inline(piece.inline, linked));
      case 'em': return el('em', {}, inline(piece.inline, linked));
      case 'del': return el('del', {}, inline(piece.inline, linked));
      case 'code': return el('code', { text: piece.text });
      case 'link': return el('a', { href: piece.href, target: '_blank', rel: 'noopener noreferrer' }, inline(piece.inline, true));
      // An image opens whole from its own link, but inside a link, which it is then part of.
      case 'image': { const image = el('img', { src: piece.src, alt: piece.alt, loading: 'lazy' });
        return linked ? image : el('a', { href: piece.src, target: '_blank', rel: 'noopener noreferrer', class: 'image' }, image); }
      // A mention names one of the board's people as the board knows them now.
      case 'mention': { const person = personNamed(piece.person) ?? known.find(one => one.id === piece.person);
        // Only one of the board's people is a mention; any other reads as the Markdown it is.
        return person ? el('bdi', { class: 'mention', 'data-person': piece.person, text: `@${person.name}` }) : `[@${piece.name}](mention:${piece.person})`; }
      // An Agent's mention names it as gtmworks has it now, or as it was written once the Agent is gone.
      case 'agent': { const agent = agents.find(one => one?.id === piece.agent && one.name);
        return el('bdi', { class: 'mention agent', 'data-agent': piece.agent, text: `@${agent ? agent.name : piece.name}` }); }
      // A Plan card or a board (#2455): a link that opens it, named as this reader may see it, else words with no title.
      case 'card': case 'board': return linkMention(piece);
      default: return null;
    }
  });
  const block = part => {
    switch (part.kind) {
      case 'heading': return el('p', { class: `heading h${part.level}`, role: 'heading', 'aria-level': String(3 + part.level), dir: 'auto' }, inline(part.inline));
      case 'paragraph': return el('p', { dir: 'auto' }, inline(part.inline));
      // A list reads in the direction of its own words, its marks on the side it starts from.
      case 'list': return el(part.ordered ? 'ol' : 'ul', { dir: direction(part), start: part.ordered && part.start !== 1 ? String(part.start) : undefined }, part.items.map(item => el('li', {}, item.map(block))));
      case 'quote': return el('blockquote', { dir: direction(part) }, part.blocks.map(block));
      case 'code': return el('pre', { dir: 'ltr' }, el('code', { text: part.text }));
      case 'rule': return el('hr');
      // A table reads from the side of its own words, in a box that scrolls sideways when it is wider than the card.
      case 'table': { const tableRow = (cells, tag) => el('tr', {}, cells.map(cell => el(tag, { dir: 'auto' }, inline(cell))));
        return el('div', { class: 'table-box', dir: direction(part) }, el('table', {}, el('thead', {}, tableRow(part.head, 'th')), el('tbody', {}, part.rows.map(cells => tableRow(cells, 'td'))))); }
      default: return null;
    }
  };
  return readMarkdown(markdown).map(block);
}

/** The cards whose long description the person unfolded, while the page is open. */
const unfolded = new Set();
/** A description longer than about a screenful of the card: 12 lines or 700 characters. */
export const isLong = text => text.length > 700 || text.split('\n').length > 12;

/** A card's description (#1373), written in its editor only where the card may be changed: never once archived (#1379). */
export function drawDescription(card, editable) {
  const section = el('section', { class: 'card-description card-section', 'aria-labelledby': 'card-description' });
  const head = el('div', { class: 'description-head card-section-head' }, icon('desc', 20), el('h3', { id: 'card-description', text: t('description') }));
  section.append(head);
  if (editable && !drafts.has(card.id)) broughtBack(card);
  if (editable && drafts.has(card.id)) { section.append(editorFor(card).root); return section; }
  if (card.description) {
    if (editable) head.append(el('button', { type: 'button', class: 'edit-description', 'data-focus': 'description-edit', text: t('edit'), onclick: () => startDescribing(card) }));
    // Pressing the description opens it for writing, but for a link or an image in it, or text being selected.
    // A long one folds behind Show more (#3703, TRELLO-GAPS b/card), so the checklists and files below stay near.
    const long = isLong(card.description), open = !long || unfolded.has(card.id);
    section.append(el('div', { class: `markdown${open ? '' : ' is-folded'}`, id: `description-text-${card.id}`, onclick: event => {
      if (editable && !event.target.closest('a') && !String(getSelection()).trim()) startDescribing(card);
    },
    // A link the fold hides unfolds it when it takes the focus, in place so the focus stays on it (#3703's review).
    onfocusin: event => {
      const text = event.currentTarget, fold = text.nextElementSibling;
      if (!text.classList.contains('is-folded')) return;
      unfolded.add(card.id); text.classList.remove('is-folded');
      if (fold?.matches('.description-fold')) { fold.setAttribute('aria-expanded', 'true'); fold.textContent = t('showLess'); }
    } }, drawMarkdown(card.description)));
    if (long) section.append(el('button', { type: 'button', class: 'card-back-button description-fold', 'data-focus': 'description-fold', 'aria-expanded': String(open),
      'aria-controls': `description-text-${card.id}`, text: open ? t('showLess') : t('showMore'),
      onclick: () => { if (unfolded.has(card.id)) unfolded.delete(card.id); else unfolded.add(card.id); drawCard(); } }));
  } else if (editable) section.append(el('button', { type: 'button', class: 'add-description', 'data-focus': 'description-edit', text: t('addDescription'), onclick: () => startDescribing(card) }));
  else section.append(el('p', { class: 'empty', text: t('noDescription') }));
  return section;
}
function startDescribing(card) {
  if (!drafts.has(card.id)) { drafts.set(card.id, card.description); startedOn.set(card.id, held.board?.id ?? null); openedOn.set(card.id, card.description); }
  drawCard();
  const area = held.describing?.area;
  if (area) { area.focus(); area.setSelectionRange(area.value.length, area.value.length); }
}
/** Saves the description once what was said is written in it. Words that did not come leave it open, saying why. */
async function saveOnceHeard(editor) {
  if (editor.hearing) return;
  editor.hearing = true;
  editor.offerSave();
  const heard = await finishDictation(editor.area);
  editor.hearing = false;
  editor.offerSave();
  if (heard && held.describing === editor) stopDescribing(true);
}
/** Leaves the editor: its text saved as the card's description, or let go. */
function stopDescribing(save) {
  if (!held.describing) return;
  const { card: id, area } = held.describing;
  if (save && uploading.get(id) > 0) { say(t('imagesUploading')); return; }
  // Saved while it is spoken, or while the words are being written: they are in it before it is saved, as in a comment.
  if (save && (recordingIn(area) || writingIn(area))) { void saveOnceHeard(held.describing); return; }
  if (recordingIn(area)) void stopDictation(false);
  drafts.delete(id);
  const onBoard = startedOn.get(id) ?? undefined;
  startedOn.delete(id);
  const opened = openedOn.get(id);
  openedOn.delete(id);
  newerShown.delete(id);
  held.describing = null;
  const found = cardOf(id);
  const description = area.value.trim() ? area.value.replace(/\r\n?/g, '\n') : '';
  // Left without saving, or with nothing to save: the images it put on the card and its description does not name go.
  // Its words stay in the browser until the Add-on has them.
  if (!save || found?.card.description === description) { keepWords(`description:${id}`, null); discardImages(id); }
  if (save && found) {
    const before = found.card.description;
    if (description !== before) {
      found.card.description = description;
      // The card front's badge follows at once.
      draw();
      // Not saved, the text written is kept as the card's draft again, unless it was sent again or a new draft was
      // started meanwhile.
      const mine = (sent.get(id) ?? 0) + 1;
      sent.set(id, mine);
      let newer = null;
      // A description changed since the draft was opened is not saved over (#3421): the newer text is drawn, and the
      // person's own kept in the editor to save again.
      const answered = error => {
        if (error?.reason !== 'descriptionChanged' || typeof error.answered?.description !== 'string') return false;
        newer = error.answered.description;
        say(t('descriptionChangedSince'));
        return true;
      };
      saveCard(found.card, '', 'PATCH', { description, opened: savedBase(id, opened ?? before), ...onBoard ? { onBoard } : {} }, { draw: false, answered }).then(made => {
        // Saved: an image put on the card and taken out of the text before the save goes too.
        if (made) { if (!drafts.has(id)) keepWords(`description:${id}`, null); lostSaves.delete(id); discardImages(id); return; }
        // Not saved: the text it was written over is still the Add-on's, for a later draft opened on this one's.
        const over = savedBase(id, opened ?? before);
        if (newer === null) lostSaves.set(id, { text: description, over });
        // Sent again, or a new draft started, since: what the later save or draft holds is not put over.
        if (sent.get(id) !== mine || drafts.has(id)) return;
        if (newer !== null) {
          const now = cardOf(id)?.card;
          if (now) now.description = newer;
          startedOn.set(id, onBoard ?? null);
          openedOn.set(id, newer);
          drafted(id, area.value);
          newerShown.set(id, newer);
          draw();
          if (held.opened === id) drawCard();
          return;
        }
        // The card as the board holds it now (#3082): a read since the save was sent may hold a new one.
        const now = cardOf(id)?.card;
        if (now?.description === description) now.description = before;
        startedOn.set(id, onBoard ?? null);
        // Still the text it was opened on: a read since does not make the draft newer than what it was written over.
        openedOn.set(id, over);
        drafted(id, area.value);
        draw();
        if (held.opened === id) drawCard();
      });
    }
  }
  drawCard();
  cardWindow.querySelector('[data-focus="description-edit"]')?.focus();
}
/**
 * The images the person put on a card from a draft that is done with, discarded (#1674): left without saving, or saved
 * with an image taken out of the text. Once every image on its way there has come back, unless a new draft was started
 * meanwhile; the Add-on keeps every image its saved description names.
 */
function discardImages(id) {
  if (!draftImages.has(id) && !sending.has(id)) return;
  void Promise.allSettled([...sending.get(id) ?? []]).then(() => {
    const files = draftImages.get(id);
    if (drafts.has(id) || !files?.size) return;
    draftImages.delete(id);
    // At most 100 a request, as the Add-on takes them; a batch that fails is kept for the next draft done with.
    const all = [...files];
    for (let at = 0; at < all.length; at += 100) {
      const batch = all.slice(at, at + 100);
      void write('POST', `cards/${id}/files/discard`, { files: batch }).then(done => {
        if (!done) for (const file of batch) draftImages.set(id, (draftImages.get(id) ?? new Set()).add(file));
      });
    }
  });
}

/** The commands `/` offers, in the order they are listed. */
const commands = [
  ['heading1', 'commandHeading1'], ['heading2', 'commandHeading2'], ['heading3', 'commandHeading3'], ['bulleted', 'commandBulleted'],
  ['numbered', 'commandNumbered'], ['quote', 'commandQuote'], ['code', 'commandCode'], ['divider', 'commandDivider'],
  ['link', 'commandLink'], ['mention', 'commandMention'], ['emoji', 'commandEmoji'], ['image', 'commandImage'],
].map(([name, word]) => ({ name, word: t(word) }));

/** The open card's description editor, made once and kept while it is open. */
function editorFor(card) {
  if (held.describing?.card === card.id) return held.describing;
  const id = card.id;
  const restored = drafts.get(id) !== card.description;
  const area = el('textarea', { class: 'description-input', 'data-pasted': 'markdown', dir: 'auto', rows: '8', maxlength: '16384', 'data-focus': 'description', 'aria-label': t('description'),
    placeholder: t('descriptionPlaceholder'), 'aria-autocomplete': 'list', 'aria-controls': 'description-suggestions' });
  area.value = drafts.get(id) ?? '';
  const suggestions = el('ul', { id: 'description-suggestions', class: 'suggestions', role: 'listbox', hidden: true });
  const chooser = el('input', { type: 'file', accept: imageTypes.join(','), multiple: true, hidden: true, tabindex: '-1',
    onchange: () => { upload([...chooser.files]); chooser.value = ''; } });
  const save = el('button', { type: 'button', class: 'primary', 'data-focus': 'description-save', text: t('save'), onclick: () => stopDescribing(true) });
  const tool = (word, text, act) => el('button', { type: 'button', 'aria-label': t(word), title: t(word), text,
    // The press leaves the caret where it was in the text.
    onpointerdown: event => event.preventDefault(), onclick: act });
  // Text styles and More formatting (#3703, TRELLO-GAPS b/card): menus of the toolbar, each item one press.
  const menu = (word, text, items) => {
    const list = el('div', { class: 'tool-menu', role: 'menu', 'aria-label': t(word), hidden: true,
      onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); list.hidden = true; opener.setAttribute('aria-expanded', 'false'); opener.focus(); } } },
    items.map(([itemWord, act]) => el('button', { type: 'button', role: 'menuitem', text: t(itemWord), onpointerdown: event => event.preventDefault(),
      onclick: () => { list.hidden = true; opener.setAttribute('aria-expanded', 'false'); act(); } })));
    const opener = el('button', { type: 'button', 'aria-label': t(word), title: t(word), 'aria-haspopup': 'menu', 'aria-expanded': 'false', text,
      onpointerdown: event => event.preventDefault(),
      onclick: () => { for (const other of toolbar.querySelectorAll('.tool-menu')) if (other !== list) { other.hidden = true; other.previousElementSibling?.setAttribute('aria-expanded', 'false'); } list.hidden = !list.hidden; opener.setAttribute('aria-expanded', String(!list.hidden)); if (!list.hidden) list.querySelector('button')?.focus(); } });
    return el('span', { class: 'tool-menu-place' }, opener, list);
  };
  const help = el('div', { class: 'formatting-help hint', id: `formatting-help-${id}`, hidden: true, role: 'note' },
    el('p', { text: t('formattingHelpSaid') }),
    el('ul', {}, ['helpBold', 'helpItalic', 'helpStrike', 'helpCode', 'helpHeading', 'helpList', 'helpQuote', 'helpLink', 'helpCommands'].map(word => el('li', { text: t(word) }))));
  const toolbar = el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('formatting') },
    menu('textStyles', 'Aa', [['styleNormal', () => prefix('')], ['commandHeading1', () => run('heading1')], ['commandHeading2', () => run('heading2')], ['commandHeading3', () => run('heading3')]]),
    tool('bold', 'B', () => wrap('**', t('boldText'))), Object.assign(tool('italic', 'I', () => wrap('_', t('italicText'))), { className: 'italic-tool' }),
    menu('moreFormatting', '⋯', [['strikethrough', () => wrap('~~', t('strikeText'))], ['inlineCode', () => wrap('`', t('codeText'))], ['clearFormatting', () => clear()]]),
    tool('commandBulleted', '•', () => run('bulleted')), tool('commandNumbered', '1.', () => run('numbered')),
    tool('commandLink', '🔗', () => run('link')), tool('commandMention', '@', () => run('mention')), tool('commandEmoji', '☺', () => run('emoji')),
    tool('commandImage', '🖼', () => run('image')),
    el('button', { type: 'button', class: 'help-tool', 'aria-label': t('formattingHelp'), title: t('formattingHelp'), 'aria-expanded': 'false', 'aria-controls': `formatting-help-${id}`, text: '?',
      onclick: event => { help.hidden = !help.hidden; event.currentTarget.setAttribute('aria-expanded', String(!help.hidden)); } }));
  const root = el('div', { class: 'description-editor' }, toolbar, help, el('div', { class: 'suggest-at' }, area, suggestions), chooser,
    restored ? el('p', { class: 'hint draft', text: t('draftKept') }) : null,
    newerShown.has(id) ? el('div', { class: 'hint newer-description', role: 'status' }, el('p', { text: t('descriptionNewer') }),
      el('div', { class: 'markdown' }, drawMarkdown(newerShown.get(id)))) : null,
    el('div', { class: 'row' }, save, el('button', { type: 'button', text: t('cancel'), onclick: () => stopDescribing(false) }), micFor(area, 'card')));
  const editor = { card: id, area, root, suggest: null, settle: null, hearing: false,
    offerSave: () => { save.disabled = editor.hearing || uploading.get(id) > 0; if (editor.hearing) save.setAttribute('aria-busy', 'true'); else save.removeAttribute('aria-busy'); } };
  editor.offerSave();
  held.describing = editor;

  /** What is typed is kept, and what is typed before the caret may open a list of suggestions. */
  const changed = () => { drafted(id, area.value); lookup(); };
  /** The text from `from` to `to` replaced, as typing it would (so Undo takes it back), and what to select after. */
  const put = (from, to, text, selectFrom = from + text.length, selectTo = selectFrom) => {
    area.focus();
    area.setSelectionRange(from, to);
    if (!(text ? document.execCommand('insertText', false, text) : from === to || document.execCommand('delete'))) area.setRangeText(text, from, to, 'end');
    area.setSelectionRange(selectFrom, selectTo);
    changed();
  };
  const wrap = (mark, placeholder) => {
    const { selectionStart: from, selectionEnd: to } = area;
    const inner = area.value.slice(from, to) || placeholder;
    put(from, to, `${mark}${inner}${mark}`, from + mark.length, from + mark.length + inner.length);
  };
  /** The caret's line begun with `mark` in place of the mark it had (a heading's, a list's, a quote's). */
  const prefix = mark => {
    const caret = area.selectionStart;
    const start = area.value.lastIndexOf('\n', caret - 1) + 1;
    const had = /^(?:#{1,6} |[-*+] |\d{1,9}[.)] |> )?/.exec(area.value.slice(start))[0];
    put(start, start + had.length, mark, Math.max(start + mark.length, caret - had.length + mark.length));
  };
  /** Clear formatting: the selection, or else the caret's line, without its marks (bold, italic, strikethrough, code, a heading's, a list's, a quote's). */
  const clear = () => {
    let { selectionStart: from, selectionEnd: to } = area;
    if (from === to) { from = area.value.lastIndexOf('\n', from - 1) + 1; const end = area.value.indexOf('\n', to); to = end === -1 ? area.value.length : end; }
    // A code span loses its backticks and keeps what it holds as it is: marks inside it are its text (#3703's review).
    const plain = area.value.slice(from, to).split('\n').map(line => line.replace(/^(?:#{1,6} |[-*+] |\d{1,9}[.)] |> )/, '')).join('\n')
      .split(/(`[^`\n]+`)/).map((part, n) => n % 2 ? part.slice(1, -1)
        : part.replace(/(\*\*|__|~~)(.+?)\1/g, '$2').replace(/(^|[^\w*])[*_](?!\s)(.+?)[*_](?=$|[^\w*])/g, '$1$2')).join('');
    put(from, to, plain, from, from + plain.length);
  };
  /** A block on lines of its own, a blank line before it. */
  const block = (text, inside = text.length) => {
    const { selectionStart: from, selectionEnd: to, value } = area;
    const before = from === 0 ? '' : value.slice(0, from).endsWith('\n\n') ? '' : value[from - 1] === '\n' ? '\n' : '\n\n';
    const after = to === value.length || value[to] === '\n' ? '' : '\n';
    put(from, to, `${before}${text}${after}`, from + before.length + inside);
  };
  let emojiAsked = -1;
  const run = name => {
    const { selectionStart: from, selectionEnd: to, value } = area;
    const selected = value.slice(from, to);
    switch (name) {
      case 'heading1': return prefix('# ');
      case 'heading2': return prefix('## ');
      case 'heading3': return prefix('### ');
      case 'bulleted': return prefix('- ');
      case 'numbered': return prefix('1. ');
      case 'quote': return prefix('> ');
      case 'code': return block(`\`\`\`\n${selected}\n\`\`\``, 4 + selected.length);
      case 'divider': return block('---\n');
      case 'link': { const text = selected || t('linkText'); return put(from, to, `[${text}](https://)`, from + text.length + 3, from + text.length + 11); }
      // A mention or an emoji begins as its mark, and the list of people or emoji opens on it.
      case 'mention': return put(from, to, `${from > 0 && !/\s/.test(value[from - 1]) ? ' ' : ''}@`);
      case 'emoji': { const space = from > 0 && !/\s/.test(value[from - 1]) ? ' ' : ''; emojiAsked = from + space.length; return put(from, to, `${space}:`); }
      case 'image': return chooser.click();
    }
  };

  // ---------- the list `/`, `@` and `:` open ----------
  const shown = () => editor.suggest && editor.suggest.items.length > 0;
  function lookup() {
    const caret = area.selectionStart;
    const before = area.value.slice(0, caret);
    let found;
    if (caret !== area.selectionEnd) editor.suggest = null;
    else if ((found = /(?:^|\s)\/([\p{L}\p{N}]{0,20})$/u.exec(before))) {
      const query = found[1].toLocaleLowerCase();
      editor.suggest = { kind: 'command', from: caret - found[1].length - 1, items: named(commands, query, (one, words) => one.word.toLocaleLowerCase().includes(words) || one.name.startsWith(words)) };
    } else if ((found = /(?:^|\s)@([^\n@[\]()]{0,40})$/u.exec(before))) {
      // A card's or a board's name has spaces, so the @ reads on past them, as the comment box's does (#2455).
      const query = found[1];
      const from = caret - found[1].length - 1;
      editor.suggest = { kind: 'mention', from, items: begunFirst(named(held.board.people, query, (one, words) => holds(one.name, words)), query, one => one.name ?? '').slice(0, 8) };
      // The cards and boards whose names hold it (#2455) come after the people, once the search has answered.
      linksFound(found[1]).then(links => {
        if (!links?.length || editor.suggest?.kind !== 'mention' || editor.suggest.from !== from || area.selectionStart !== caret) return;
        editor.suggest.items = [...editor.suggest.items.filter(one => !one.kind), ...links];
        showSuggestions();
      });
    } else if ((found = /(?:^|\s):([a-z0-9_+-]{0,30})$/i.exec(before)) && (found[1].length >= 2 || emojiAsked === caret - found[1].length - 1)) {
      const query = found[1].toLowerCase();
      editor.suggest = { kind: 'emoji', from: caret - found[1].length - 1, items: [...emoji.filter(one => one.name.startsWith(query)), ...emoji.filter(one => !one.name.startsWith(query) && one.name.includes(query))].slice(0, 8) };
    } else editor.suggest = null;
    if (editor.suggest) editor.suggest.index = 0;
    showSuggestions();
  }
  function showSuggestions() {
    const open = shown();
    suggestions.hidden = !open;
    if (!open) { area.removeAttribute('aria-activedescendant'); suggestions.replaceChildren(); return; }
    const { kind, items, index } = editor.suggest;
    suggestions.setAttribute('aria-label', t(kind === 'command' ? 'commands' : kind === 'mention' ? 'boardMembers' : 'commandEmoji'));
    suggestions.replaceChildren(...items.map((item, at) => el('li', { id: `suggestion-${at}`, role: 'option', 'aria-selected': String(at === index),
      onpointerdown: event => event.preventDefault(), onclick: () => { editor.suggest.index = at; pick(); } },
    kind === 'command' ? item.word
      : kind === 'mention' && item.kind ? linkOption(item)
      : kind === 'mention' ? [el('span', { class: 'face', 'aria-hidden': 'true' }, initials(item.name)), el('bdi', { text: calledApart(item) })]
        : [el('span', { class: 'emoji', 'aria-hidden': 'true', text: item.character }), el('span', { dir: 'ltr', text: `:${item.name}:` })])));
    area.setAttribute('aria-activedescendant', `suggestion-${index}`);
    showOptions(suggestions, index);
  }
  function pick() {
    const { kind, from, items, index } = editor.suggest;
    const item = items[index];
    const caret = area.selectionStart;
    editor.suggest = null;
    emojiAsked = -1;
    if (kind === 'command') { put(from, caret, ''); run(item.name); return; }
    // A mention keeps the person's id with the name they had, so it still names them if they change it.
    // A card or a board (#2455) is kept by its id too; the Add-on keeps no title of it in the text.
    if (kind === 'mention' && item.kind) { put(from, caret, `[@${(item.name ?? '').replace(/[[\]]/g, '') || item.kind}](${item.kind}:${item.id}) `); return; }
    if (kind === 'mention') { put(from, caret, `[@${item.name.replace(/[[\]]/g, '')}](mention:${item.id}) `); return; }
    put(from, caret, item.character);
  }

  // ---------- images: pasted, dropped or chosen ----------
  /** Puts an image's address, or nothing if it was not saved, where the line saying it was on its way is. */
  editor.settle = (waiting, now) => {
    editor.offerSave();
    const at = area.value.indexOf(waiting);
    if (at === -1) return;
    // Written where the person is not, it takes nothing of theirs: not the focus, nor what they are typing elsewhere.
    if (document.activeElement !== area) { area.setRangeText(now, at, at + waiting.length, 'preserve'); drafted(id, area.value); return; }
    const caret = [area.selectionStart, area.selectionEnd];
    put(at, at + waiting.length, now);
    const moved = position => position >= at + waiting.length ? position - waiting.length + now.length : position;
    area.setSelectionRange(moved(caret[0]), moved(caret[1]));
  };
  function upload(files) {
    for (const file of files) {
      if (!imageTypes.includes(file.type)) { notice(t('imageOnly')); continue; }
      if (file.size > largestImage) { notice(t('imageTooLarge')); continue; }
      // Where it goes is held by a line saying it is on its way, which its address replaces once it is saved.
      const name = (file.name || 'image').replace(/[[\]\r\n]/g, ' ');
      const waiting = `![${t('uploadingImage', name)}](uploading-${++uploaded})`;
      const { selectionStart: from, selectionEnd: to } = area;
      put(from, to, waiting);
      uploading.set(id, (uploading.get(id) ?? 0) + 1);
      save.disabled = true;
      // Sent as an attachment is (#1719): kept in the install's storage by the gate, its name in the upload header, on the
      // board the draft was started on (#1674).
      const onBoard = startedOn.get(id);
      const going = write('POST', `cards/${id}/files${onBoard ? `?board=${onBoard}` : ''}`, file, { headers: { 'Content-Type': file.type, 'X-Plan-Board-Upload': encodeURIComponent(file.name || 'image') } });
      const waits = sending.get(id) ?? new Set();
      sending.set(id, waits.add(going));
      void going.finally(() => { waits.delete(going); if (!waits.size) sending.delete(id); });
      going.then(made => {
        uploading.set(id, uploading.get(id) - 1);
        const now = made ? `![${name}](${made.address})` : '';
        if (made) draftImages.set(id, (draftImages.get(id) ?? new Set()).add(made.id));
        // In the card's editor if it is open, else in the draft kept while the card was closed; text that was
        // saved or let go meanwhile is left as it is.
        if (held.describing?.card === id) held.describing.settle(waiting, now);
        else if (drafts.has(id)) drafted(id, drafts.get(id).replace(waiting, () => now));
      });
    }
  }
  area.addEventListener('paste', event => {
    const files = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'));
    if (!files.length || pictureOfWords(event.clipboardData)) return;
    event.preventDefault();
    upload(files);
  });
  area.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  area.addEventListener('drop', event => {
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length) return;
    event.preventDefault();
    upload(files);
  });

  area.addEventListener('input', changed);
  area.addEventListener('click', lookup);
  area.addEventListener('keyup', event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) lookup(); });
  onLeaving(area, { leave: () => { editor.suggest = null; showSuggestions(); }, stay: showSuggestions });
  area.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    if (shown()) {
      const { items } = editor.suggest;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        editor.suggest.index = (editor.suggest.index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        showSuggestions();
        return;
      }
      if ((event.key === 'Enter' && !mod) || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); pick(); return; }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); editor.suggest = null; emojiAsked = -1; showSuggestions(); return; }
    }
    // Escape leaves the description as it was, and the card stays open.
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stopDescribing(false); return; }
    if (mod && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); stopDescribing(true); return; }
    if (mod && !event.shiftKey && !event.altKey && 'bi'.includes(keyOf(event))) { event.preventDefault(); if (keyOf(event) === 'b') wrap('**', t('boldText')); else wrap('_', t('italicText')); }
  });
  return editor;
}

