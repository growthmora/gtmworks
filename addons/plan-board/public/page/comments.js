import { api, el, say, t } from './shared.js';
import { write } from './board.js';
import { draw } from './lists.js';
import { cardOf, colourWords, day, initials, myself, personOf, redrawFront, reminderWords, repeatWords, when } from './card.js';
import { drawMarkdown } from './description.js';
import { valueWords } from './activity-words.js';
import { visiting } from './who.js';
import { held } from './state.js';

// A Plan card's comments, its history and watching it (#1376, #1701).
const reactionSet = JSON.parse(document.getElementById('reactions')?.textContent || '[]');
const { mentions: mentionsBox } = globalThis.planBoardMarkdown;
/** The open card's history as last read, and what its comments' controls hold. */
let cardHistory = null, historyFailed = false, historyTurn = 0, details = false;
let editingComment = null, deletingComment = null, reactingTo = null, scrollToComment = false;
let composerEditor = null, editEditor = null;
export const historyBox = el('section', { class: 'card-history', 'aria-labelledby': 'card-activity' });
const commentAddress = id => `c/${held.opened}#comment-${id}`;
const linkedComment = () => /^#comment-([0-9a-f-]{36})$/i.exec(location.hash)?.[1].toLowerCase() ?? null;
// An archived card (#1379) takes no comment: it is changed by nothing but being sent back or deleted.
const mayComment = () => Boolean(held.board?.you?.mayComment) && Boolean(held.opened && cardOf(held.opened));
const nameOf = person => person?.name ?? t('someone');

/** The history of a card just opened (or none, the card closed): read, with a box to comment in when the person may. */
export function startHistory(id) {
  historyTurn++;
  cardHistory = null; historyFailed = false; editingComment = null; deletingComment = null; reactingTo = null; editEditor = null;
  // The box is the card's: what is typed in it is posted on it, whichever card is open when it is sent.
  composerEditor = id && mayComment() ? commentEditor({ label: t('writeComment'), save: text => postComment(id, text) }) : null;
  scrollToComment = Boolean(linkedComment());
  // The card just opened shows that its history is on its way, and its own box, never the last card's.
  if (id) { drawHistory(); readHistory(); } else historyBox.replaceChildren();
}
export function readHistory() {
  const id = held.opened;
  if (!id || visiting) { drawHistory(); return; }
  const turn = ++historyTurn;
  api('GET', `cards/${id}/history`).then(read => {
    if (turn !== historyTurn || held.opened !== id) return;
    // A read that brings nothing new draws nothing: drawing the same history again under a press would lose it.
    if (!historyFailed && JSON.stringify(read) === JSON.stringify(cardHistory)) return;
    cardHistory = read; historyFailed = false;
    drawHistory();
  }, () => { if (turn !== historyTurn) return; historyFailed = true; drawHistory(); });
}

/** What an entry of the card's activity says, after its author's name. */
function describe(entry) {
  const before = entry.before ?? {}, after = entry.after ?? {};
  const listName = id => { const list = held.board.lists.find(one => one.id === id) ?? held.board.archivedLists.find(one => one.id === id); return list ? list.name : t('aList'); };
  const labelOf = said => said.name || colourWords(said.colour);
  switch (entry.kind) {
    case 'card.created': return t(after.copiedFrom ? 'historyCopied' : after.emailed ? 'historyEmailed' : 'historyCreated', listName(after.list));
    case 'card.moved': return before.list === after.list ? t('historyMovedInList', listName(after.list)) : t('historyMoved', listName(before.list), listName(after.list));
    case 'card.renamed': return t('historyRenamed', before.name ?? '');
    case 'card.archived': return t('historyArchived');
    case 'card.member_added': return after.person === entry.person.id ? t('historyJoined') : t('historyMemberAdded', personOf(after.person).name);
    case 'card.member_removed': return before.person === entry.person.id ? t('historyLeft') : t('historyMemberRemoved', personOf(before.person).name);
    case 'card.label_added': return t('historyLabelAdded', labelOf(after));
    case 'card.label_removed': return t('historyLabelRemoved', labelOf(before));
    case 'card.start_changed': return after.start ? t('historyStartSet', day(after.start)) : t('historyStartRemoved');
    case 'card.due_changed': return after.due ? t('historyDueSet', when(after.due)) : t('historyDueRemoved');
    case 'card.completed': return t(after.complete ? 'historyComplete' : 'historyIncomplete');
    case 'card.repeat_changed': return after.repeat ? t('historyRepeatSet', repeatWords[after.repeat]) : t('historyRepeatRemoved');
    case 'card.reminder_changed': return after.reminder !== undefined && after.reminder !== null ? t('historyReminderSet', reminderWords[after.reminder]) : t('historyReminderRemoved');
    case 'card.repeated': return t('historyRepeated', when(after.due));
    // A value of a Custom Field (#1386), as it was set.
    case 'card.field_set': case 'card.field_changed': case 'card.field_cleared': {
      const name = after.name ?? before.name ?? '…';
      if ((after.kind ?? before.kind) === 'checkbox') return t(entry.kind === 'card.field_cleared' ? 'historyFieldUnchecked' : 'historyFieldChecked', name);
      if (entry.kind === 'card.field_cleared') return t('historyFieldCleared', name);
      return t(entry.kind === 'card.field_set' ? 'historyFieldSet' : 'historyFieldChanged', name, valueWords({ kind: after.kind }, after.value, { option: after.option }));
    }
    default: return t('historyChanged');
  }
}

/** The card's history drawn in its box, which stays the same element while the card is drawn again. */
function drawHistory() {
  if (!held.opened) return;
  // A visitor to a public board reads its cards, not their comments (#1644).
  if (visiting) { historyBox.replaceChildren(); return; }
  const focusedIn = historyBox.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = focusedIn?.dataset.focus ?? null;
  const keptAt = focusedIn && typeof focusedIn.selectionStart === 'number' ? [focusedIn.selectionStart, focusedIn.selectionEnd, focusedIn.selectionDirection] : null;
  const head = el('div', { class: 'history-head' }, el('h3', { id: 'card-activity', text: t('activity') }),
    el('button', { type: 'button', class: 'details', 'data-focus': 'details', 'aria-pressed': String(details), text: t(details ? 'hideDetails' : 'showDetails'),
      onclick: () => { details = !details; drawHistory(); } }));
  const items = el('ol', { class: 'history-items', 'aria-label': t('activity') });
  // A read that failed is tried again from here, as the socket may stay open and bring nothing for this card.
  if (historyFailed) items.append(el('li', { class: 'empty' }, el('span', { text: t('historyFailed') }), ' ',
    el('button', { type: 'button', class: 'link', 'data-focus': 'history-again', text: t('tryAgain'), onclick: () => readHistory() })));
  else if (!cardHistory && !visiting) items.append(el('li', { class: 'empty', text: '…' }));
  else if (cardHistory) {
    const shown = [...cardHistory.comments.map(comment => ({ at: comment.madeAt, comment })), ...(details ? cardHistory.activity.map(entry => ({ at: entry.at, entry })) : [])]
      .sort((one, other) => other.at.localeCompare(one.at));
    for (const one of shown) items.append(one.comment ? drawComment(one.comment) : drawEntry(one.entry));
    if (!shown.length) items.append(el('li', { class: 'empty', text: t(details ? 'noCardActivity' : 'noComments') }));
  }
  historyBox.replaceChildren(head, composerEditor?.element ?? (visiting ? null : el('p', { class: 'note', text: t('commentsClosed') })), items);
  // Focus stays where it was: in the same box being typed in, or on the control drawn in the place of the one pressed.
  if (focusedIn?.isConnected) { focusedIn.focus(); if (keptAt) focusedIn.setSelectionRange(...keptAt); }
  else if (focusedIn) (focusKey && historyBox.querySelector(`[data-focus="${focusKey}"]`) || historyBox.querySelector('.details'))?.focus();
  // A comment's address opens the card at that comment.
  const linked = linkedComment();
  if (cardHistory && linked && scrollToComment) {
    scrollToComment = false;
    const item = historyBox.querySelector(`[data-comment="${linked}"]`);
    if (item) item.scrollIntoView({ block: 'center' }); else say(t('linkedCommentGone'));
  }
}

function face(person) { return el('span', { class: 'face', 'aria-hidden': 'true', title: nameOf(person) }, initials(nameOf(person))); }
function drawEntry(entry) {
  return el('li', { class: 'history-item entry' }, face(entry.person),
    el('p', {}, el('bdi', { class: 'who', text: nameOf(entry.person) }), ' ', describe(entry), ' ', el('time', { class: 'muted', datetime: entry.at, text: when(entry.at) })));
}
/** One comment: its author and time (its address), its text, its reactions, and what the person may do with it. */
function drawComment(comment) {
  const mine = comment.person.id === myself;
  const id = comment.id;
  const meta = el('p', { class: 'meta' }, el('bdi', { class: 'who', text: nameOf(comment.person) }), ' ',
    el('a', { class: 'time', href: commentAddress(id), 'data-focus': `time-${id}`, title: t('commentLink') }, el('time', { datetime: comment.madeAt, text: when(comment.madeAt) })),
    comment.editedAt ? el('span', { class: 'muted', text: ` (${t('edited')})` }) : null);
  const parts = [meta];
  if (editingComment === id && editEditor) parts.push(editEditor.element);
  else parts.push(el('div', { class: 'comment-text markdown', dir: 'auto' }, drawMarkdown(comment.body, comment.mentions)));
  // Its reactions: each emoji with how many, pressed when the person's own; and the picker of the set.
  const reactions = el('div', { class: 'reactions' }, comment.reactions.map(reaction => {
    const own = reaction.people.some(person => person.id === myself);
    const who = reaction.people.map(nameOf).join(', ');
    return el('button', { type: 'button', class: 'reaction', 'data-focus': `reaction-${id}-${reaction.emoji}`, 'aria-pressed': String(own), disabled: !mayComment(), title: who,
      'aria-label': t('reactionLabel', reaction.emoji, String(reaction.people.length), who), onclick: () => react(comment, reaction.emoji, !own) }, `${reaction.emoji} ${reaction.people.length}`);
  }), mayComment() ? el('button', { type: 'button', class: 'reaction add', 'data-focus': `react-${id}`, 'aria-expanded': String(reactingTo === id), 'aria-label': t('addReaction'), title: t('addReaction'), text: '☺+',
    onclick: () => { reactingTo = reactingTo === id ? null : id; drawHistory(); historyBox.querySelector(reactingTo ? `[data-comment="${id}"] .picker button` : `[data-focus="react-${id}"]`)?.focus(); } }) : null);
  parts.push(reactions);
  if (reactingTo === id) parts.push(el('div', { class: 'picker', role: 'group', 'aria-label': t('addReaction'),
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); reactingTo = null; drawHistory(); historyBox.querySelector(`[data-focus="react-${id}"]`)?.focus(); } } },
  reactionSet.map(emoji => el('button', { type: 'button', 'data-focus': `pick-${id}-${emoji}`, 'aria-label': emoji, text: emoji, onclick: () => {
    reactingTo = null;
    const own = comment.reactions.some(reaction => reaction.emoji === emoji && reaction.people.some(person => person.id === myself));
    react(comment, emoji, !own);
    historyBox.querySelector(`[data-focus="react-${id}"]`)?.focus();
  } }))));
  if (deletingComment === id) {
    parts.push(el('div', { class: 'confirm', role: 'alertdialog', 'aria-label': t('deleteComment') }, el('p', { text: t('deleteCommentSaid') }),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'danger', 'data-focus': `confirm-${id}`, text: t('deleteComment'), onclick: () => deleteComment(comment) }),
        el('button', { type: 'button', 'data-focus': `keep-${id}`, text: t('cancel'), onclick: () => { deletingComment = null; drawHistory(); historyBox.querySelector(`[data-focus="delete-${id}"]`)?.focus(); } }))));
  } else if (editingComment !== id) {
    const action = (text, focus, onclick, extra = {}) => el('button', { type: 'button', class: 'link', 'data-focus': focus, text, onclick, ...extra });
    parts.push(el('div', { class: 'comment-actions' },
      mayComment() && action(t('reply'), `reply-${id}`, () => reply(comment)),
      action(t('copyCommentLink'), `copy-${id}`, () => copyCommentLink(id)),
      mine && mayComment() && action(t('edit'), `edit-${id}`, () => editComment(comment)),
      mine && mayComment() && action(t('delete'), `delete-${id}`, () => { deletingComment = id; drawHistory(); historyBox.querySelector(`[data-focus="confirm-${id}"]`)?.focus(); })));
  }
  return el('li', { class: `history-item comment${linkedComment() === id ? ' linked' : ''}`, id: `comment-${id}`, 'data-comment': id }, face(comment.person), el('div', { class: 'comment-body' }, parts));
}

/** A comment's Markdown as elements: never HTML of the person's. A mention is the person's name as it is now. */
/**
 * A box to write a comment in: Markdown with a formatting bar, and @ offering the board's members. A mention is shown
 * as @ and the person's name while typed, and kept as their id when saved. Ctrl+Enter (⌘+Enter) saves; Escape leaves
 * an edit, or closes the list of people.
 */
function commentEditor({ body = '', label, save, saved, cancel }) {
  const mentioned = mentionsBox(id => personOf(id).name);
  const handle = mentioned.handle;
  const typed = mentioned.written(body);
  const listId = `mentions-${Math.random().toString(36).slice(2)}`;
  const area = el('textarea', { class: 'comment-input', dir: 'auto', rows: cancel ? '3' : '2', maxlength: '16384', 'aria-label': label, placeholder: t('writeComment'),
    'aria-autocomplete': 'list', 'aria-controls': listId, 'aria-expanded': 'false' });
  area.value = typed;
  const people = el('ul', { class: 'mention-list', id: listId, role: 'listbox', 'aria-label': t('mentionSomeone'), hidden: true });
  let offered = [], active = 0, asked = null;
  /** The @ being typed before the caret, and the board's members whose names hold what follows it. */
  const offer = () => {
    const before = area.value.slice(0, area.selectionStart);
    const at = /(?:^|\s)@([^@\n]{0,40})$/.exec(before);
    const query = at?.[1].toLocaleLowerCase() ?? null;
    offered = query === null ? [] : held.board.members.map(id => personOf(id)).filter(person => person.name !== '?' && person.name.toLocaleLowerCase().includes(query.trim())).slice(0, 8);
    if (query !== null && /\s$/.test(query) && !offered.some(person => person.name.toLocaleLowerCase().startsWith(query.trim()) && query.trim())) offered = [];
    asked = query === null ? null : before.length - query.length - 1;
    active = Math.min(active, Math.max(offered.length - 1, 0));
    people.hidden = !offered.length;
    area.setAttribute('aria-expanded', String(offered.length > 0));
    people.replaceChildren(...offered.map((person, index) => el('li', { role: 'option', id: `${listId}-${index}`, 'aria-selected': String(index === active), 'data-person': person.id,
      onpointerdown: event => { event.preventDefault(); pick(person); } }, el('span', { class: 'face', 'aria-hidden': 'true' }, initials(person.name)), el('bdi', { text: person.name }))));
    if (offered.length) area.setAttribute('aria-activedescendant', `${listId}-${active}`); else area.removeAttribute('aria-activedescendant');
  };
  const pick = person => {
    const end = area.selectionStart;
    const start = asked ?? end;
    area.setRangeText(`@${handle(person)} `, start, end, 'end');
    offered = []; offer();
    area.focus();
  };
  /** Wraps what is selected in a mark, or starts each selected line with one. */
  const format = (mark, lines = false) => {
    const { selectionStart: start, selectionEnd: end, value } = area;
    if (lines) {
      const from = value.lastIndexOf('\n', start - 1) + 1;
      const chosen = value.slice(from, end).split('\n').map((line, index) => `${mark === '1. ' ? `${index + 1}. ` : mark}${line}`).join('\n');
      area.setRangeText(chosen, from, end, 'select');
    } else if (mark === 'link') {
      const text = value.slice(start, end) || t('linkText');
      area.setRangeText(`[${text}](https://)`, start, end, 'end');
      area.setSelectionRange(start + text.length + 3, start + text.length + 11);
    } else {
      const text = value.slice(start, end);
      area.setRangeText(`${mark}${text}${mark}`, start, end, 'select');
      if (!text) area.setSelectionRange(start + mark.length, start + mark.length);
    }
    area.focus();
  };
  const tool = (text, name, onclick) => el('button', { type: 'button', class: 'tool', 'aria-label': name, title: name, text, onclick });
  const tools = el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('formatting') },
    tool('B', t('bold'), () => format('**')), tool('I', t('italic'), () => format('_')), tool('S', t('strikethrough'), () => format('~~')),
    tool('</>', t('code'), () => format('`')), tool('🔗', t('link'), () => format('link')), tool('•', t('bulletedList'), () => format('- ', true)),
    tool('1.', t('numberedList'), () => format('1. ', true)), tool('❝', t('quote'), () => format('> ', true)),
    tool('@', t('mentionSomeone'), () => { area.setRangeText(`${area.selectionStart && !/\s/.test(area.value[area.selectionStart - 1]) ? ' ' : ''}@`, area.selectionStart, area.selectionEnd, 'end'); area.focus(); offer(); }));
  let saving = false;
  // A new comment is sent with Comment, an edit kept with Save; neither is offered while the box is empty.
  const saveButton = el('button', { type: 'button', class: 'primary', text: t(cancel ? 'save' : 'postComment'), disabled: !body.trim(), onclick: () => submit() });
  const offerSave = () => { saveButton.disabled = saving || !area.value.trim(); };
  const stored = () => mentioned.kept(area.value);
  const submit = async () => {
    if (saving || !area.value.trim()) return;
    // What is typed (or a mention picked) while it is saved is kept: the box empties, or the edit closes, only
    // when it still holds what was sent.
    const sent = area.value, sentBody = stored();
    saving = true; offerSave();
    const done = await save(sentBody);
    saving = false;
    if (done && area.value === sent && stored() === sentBody) {
      if (saved) saved();
      else { area.value = ''; mentioned.clear(); fit(); }
    }
    offerSave();
  };
  const fit = () => { if (!area.isConnected) return; area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight, 320)}px`; };
  area.addEventListener('input', () => { fit(); offer(); offerSave(); });
  area.addEventListener('click', offer);
  area.addEventListener('focus', fit);
  area.addEventListener('blur', () => { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); });
  area.addEventListener('keydown', event => {
    if (offered.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); active = (active + (event.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length; offer(); return; }
    if (offered.length && (event.key === 'Enter' || event.key === 'Tab') && !event.isComposing) { event.preventDefault(); pick(offered[active]); return; }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (offered.length) { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); }
      else if (cancel) cancel();
      else area.blur();
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); }
  });
  queueMicrotask(fit);
  const element = el('div', { class: 'comment-editor' }, tools, area, people,
    el('div', { class: 'row' }, saveButton, cancel ? el('button', { type: 'button', text: t('cancel'), onclick: () => cancel() }) : null));
  return { element, area,
    /** Opens with a mention of a person at its start, the caret after it. */
    mention(person) {
      const said = `@${handle(person)} `;
      if (!area.value.startsWith(said)) area.value = `${said}${area.value}`;
      area.focus(); area.setSelectionRange(area.value.length, area.value.length); fit();
    } };
}

/** A card front's count of comments, one more or one fewer, drawn again (#1378). */
function countComments(id, by) {
  const found = cardOf(id);
  if (!found) return;
  found.card.comments = Math.max(0, (found.card.comments ?? 0) + by);
  redrawFront(found.card);
}
/** A new comment: on the card's history at once once saved. */
async function postComment(id, text) {
  const made = await write('POST', `cards/${id}/comments`, { body: text });
  if (!made) return false;
  // A read of the history begun before this write may not hold it: it is let go when it comes.
  historyTurn++;
  if (cardHistory?.card === id && !cardHistory.comments.some(one => one.id === made.id)) { cardHistory.comments.unshift(made); drawHistory(); }
  // Its card's front counts it (#1378).
  countComments(id, 1);
  return true;
}
function editComment(comment) {
  editingComment = comment.id;
  deletingComment = null;
  // Closed only while it is still the edit open: a save answered after another edit was opened leaves that one be.
  const stop = () => {
    if (editEditor !== editor) return;
    editingComment = null; editEditor = null; drawHistory(); historyBox.querySelector(`[data-focus="edit-${comment.id}"]`)?.focus();
  };
  const editor = commentEditor({ body: comment.body, label: t('editComment'), cancel: stop, saved: stop, save: async text => {
    const made = await write('PATCH', `comments/${comment.id}`, { body: text });
    if (!made) return false;
    replaceComment(made);
    return true;
  } });
  editEditor = editor;
  drawHistory();
  editEditor.area.focus();
  editEditor.area.setSelectionRange(editEditor.area.value.length, editEditor.area.value.length);
}
async function deleteComment(comment) {
  deletingComment = null;
  // The card whose comment it was, as it is now: another may be open by the time the answer comes.
  const owner = cardHistory?.card;
  const gone = await write('DELETE', `comments/${comment.id}`);
  if (gone) historyTurn++;
  if (gone && owner) countComments(owner, -1);
  if (gone && cardHistory?.card === owner) cardHistory.comments = cardHistory.comments.filter(one => one.id !== comment.id);
  drawHistory();
  historyBox.querySelector('.comment-input, .details')?.focus();
}
async function react(comment, emoji, on) {
  const made = await write('PUT', `comments/${comment.id}/reactions`, { emoji, on });
  if (made) replaceComment(made);
}
function replaceComment(made) {
  if (!cardHistory) return;
  historyTurn++;
  cardHistory.comments = cardHistory.comments.map(one => one.id === made.id ? made : one);
  drawHistory();
}
/** Reply: the comment box opens mentioning the comment's author, when they are still on the board. */
function reply(comment) {
  if (!composerEditor) return;
  if (held.board.members.includes(comment.person.id)) composerEditor.mention({ id: comment.person.id, name: personOf(comment.person.id).name });
  else composerEditor.area.focus();
}
/** A comment's address, as gtmworks shows it (the frame's, not the Add-on's own), copied. */
async function copyCommentLink(id) {
  const link = new URL(commentAddress(id), document.baseURI).href.replace('/plan/addon/', '/plan/');
  try { await navigator.clipboard.writeText(link); say(t('commentLinkCopied')); } catch { say(link); }
}
/** The open card watched, or no longer: the person's own. */
export function watchCard(card) {
  card.watching = !card.watching;
  draw();
  const watching = card.watching;
  write('PUT', () => `cards/${card.id}/watch`, { watching });
}

// ---------- dragging a list or a Plan card ----------

/** What this area sets going once every area of the page is read: its listeners and its first drawing. */
export function start() {
  addEventListener('hashchange', () => { scrollToComment = true; drawHistory(); dispatchEvent(new Event('planboard:address')); });
}
