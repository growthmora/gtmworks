import { readOrder } from './read-order.js';
import { api, el, onLeaving, showOptions, t } from './shared.js';
import { cardOf, initials, myself, personOf } from './card.js';
import { agentFace, calledApart } from './faces.js';
import { visiting } from './who.js';
import { held, personNamed } from './state.js';
import { icon } from '../card-icons.js';
import { linkName, linkOption, linksFound } from './mention-links.js';
import { showShare } from './sharing.js';
import { folded, holds } from '../folded.mjs';
import { begunFirst, meant } from '../meant.mjs';
import { finishDictation, micFor, recordingIn, writingIn } from './dictation.js';
import { keepWords, keptWords } from './kept-words.js';

// A comment's box (#1376, #1384), split from comments.js (#3703): its formatting bar, its @ list (the board's people, the
// Agents picked for the writer, @card and @board, and the cards and boards they read) and how it sends.
const { mentions: mentionsBox } = globalThis.planBoardMarkdown;
/**
 * The Agents picked for the person (#1384), which the @ list offers: read once, when a comment box is first opened
 * (#3492), so a board's open sends nothing it does not draw; none for a visitor. A read that failed is asked again by the
 * next box opened. `waiting`: the open lists drawn before the Agents came, each offered again with them (#4455).
 */
let offeredAgents = [], agentsAsked = false, agentsRead = false;
const waiting = new Set();
/** The Agents the @ list offers, as last read. */
export const agentsOffered = () => offeredAgents;
function offerAgents(again) {
  if (visiting) return;
  if (!agentsRead) waiting.add(again);
  if (agentsAsked) return;
  agentsAsked = true;
  readOrder().ask(() => api('GET', 'me/agents'), read => {
    offeredAgents = Array.isArray(read) ? read : []; agentsRead = true;
    for (const offer of waiting) offer();
    waiting.clear();
  }, () => { agentsAsked = false; });
}
/**
 * A box to write a comment in: Markdown with a formatting bar, and @ offering the board's members and the Agents picked
 * for the person (#1384). A mention is shown as @ and the name while typed, and kept as the person's or Agent's id when saved. Ctrl+Enter (⌘+Enter) saves; Escape leaves
 * an edit, or closes the list of people. `known`: the people an edited comment mentions already, named as it names them
 * when the board does not (#4452). `place`: where a new comment's words are kept past the page (kept-words.js).
 */
export function commentEditor({ body = '', label, save, saved, cancel, left, known = [], place = '' }) {
  offerAgents(() => { if (!people.hidden) offerMore(); });
  const kept = place ? keptWords(place) : null;
  const mentioned = mentionsBox(key => key.startsWith('agent:') ? offeredAgents.find(one => `agent:${one.id}` === key)?.name ?? t('anAgent')
    : /^(card|board):/.test(key) ? linkName(key) : personNamed(key)?.name ?? known.find(one => one.id === key)?.name ?? personOf(key).name);
  const handle = mentioned.handle;
  const typed = mentioned.written(kept?.text ?? body);
  // The mentions this box holds already, as it writes them: what follows one is the comment's own words.
  const written = new Set();
  const listId = `mentions-${Math.random().toString(36).slice(2)}`;
  const area = el('textarea', { class: 'comment-input', 'data-pasted': 'markdown', dir: 'auto', rows: cancel ? '3' : '2', maxlength: '16384', 'aria-label': label, placeholder: t('writeComment'),
    'aria-autocomplete': 'list', 'aria-controls': listId, 'aria-expanded': 'false' });
  area.value = typed;
  const people = el('ul', { class: 'mention-list', id: listId, role: 'listbox', 'aria-label': t('mentionSomeone'), hidden: true });
  let offered = [], active = 0, asked = null, links = { query: null, found: [] };
  /**
   * Whether the words after an @ have gone on past the name it mentions, picked or typed whole, with nobody's longer name
   * begun: the list would stay open over the comment with its last line chosen, and Enter opened Share.
   */
  const mentionOver = after => {
    const said = folded(after), people = [...held.board.members.map(id => personOf(id)), ...offeredAgents].map(one => one.name);
    return [...written, ...people].some(name => said.startsWith(`${folded(name)} `)) && !people.some(name => folded(name).startsWith(said));
  };
  /**
   * The @ being typed before the caret, and the board's members, the person's Agents and, once the search has answered,
   * the Plan cards and boards they read (#2455) whose names hold what follows it.
   */
  const offer = () => {
    const before = area.value.slice(0, area.selectionStart);
    const at = /(?:^|\s)@([^@\n]{0,40})$/.exec(before);
    const query = at && !mentionOver(at[1]) ? at[1].toLocaleLowerCase() : null;
    const called = held.board.members.map(id => personOf(id)), linked = () => links.query === query.trim() ? links.found : [];
    const holdsIt = (one, words) => one.name !== '?' && holds(one.name, words);
    // The names of all three lists are one question, so it is read on the other keyboard only when none of them has it (#5334).
    const words = query === null ? null : meant(query, words => ['card', 'board'].some(group => group.startsWith(words.trim())) || [...called, ...offeredAgents, ...linked()].some(one => holdsIt(one, words)));
    const named = list => begunFirst(list.filter(one => holdsIt(one, words)), words, one => one.name);
    if (query !== null && query.trim() && links.query !== query.trim()) {
      links = { query: query.trim(), found: [] };
      const asking = links;
      linksFound(query).then(found => { if (found && links === asking) { asking.found = found; if (document.activeElement === area) offerMore(); } });
    }
    // @card and @board (#3703, TRELLO-GAPS b/card): every other person on the card, or on the board, mentioned at once.
    const groups = query === null ? [] : ['card', 'board'].filter(group => group.startsWith(words.trim()) && everyoneOn(group).length)
      .map(group => ({ group, id: group, name: `@${group}`, said: t(group === 'card' ? 'mentionEveryCard' : 'mentionEveryBoard', String(everyoneOn(group).length)) }));
    offered = query === null ? [] : [...groups, ...named(called).slice(0, 8),
      ...named(offeredAgents).slice(0, 4).map(agent => ({ ...agent, agent: true })),
      ...linked().filter(one => holdsIt(one, words))];
    // A space after a name closes the list once nothing longer is named so: the person or Agent was picked or typed whole.
    if (query !== null && /\s$/.test(query) && !offered.some(person => { const name = folded(person.name), said = folded(words); return name.startsWith(said) || (name.startsWith(said.trim()) && said.trim() && name !== said.trim()); })) offered = [];
    // The list ends with one line that opens the board's Share (#2940), to bring in a Company Member who is not on the
    // board: an option like the others, so the keyboard reaches it. A visitor's board has no Share.
    else if (query !== null && !visiting) offered.push({ share: true, id: 'share', name: t('mentionNotOnBoard') });
    asked = query === null ? null : before.length - query.length - 1;
    active = Math.min(active, Math.max(offered.length - 1, 0));
    people.hidden = !offered.length;
    area.setAttribute('aria-expanded', String(offered.length > 0));
    people.replaceChildren(...offered.map((one, index) => el('li', { role: 'option', id: `${listId}-${index}`, 'aria-selected': String(index === active),
      [one.share ? 'data-share' : one.group ? 'data-group' : one.kind ? `data-${one.kind}` : one.agent ? 'data-agent' : 'data-person']: one.id, class: one.share ? 'mention-share' : one.group ? 'mention-group' : null,
      onmousedown: event => event.preventDefault(), onclick: () => pick(one) },
    one.share ? [icon('share'), el('span', { text: one.name })] : one.group ? [icon('people'), el('bdi', { text: one.name }), el('span', { class: 'muted', text: ` ${one.said}` })] : one.kind ? linkOption(one) : [one.agent ? agentFace(one) : el('span', { class: 'face', 'aria-hidden': 'true' }, initials(one.name)), el('bdi', { text: calledApart(one) }),
      one.agent ? el('span', { class: 'muted', text: ` ${t('agentLabel')}` }) : null])));
    if (offered.length) { area.setAttribute('aria-activedescendant', `${listId}-${active}`); showOptions(people, active); } else area.removeAttribute('aria-activedescendant');
  };
  /** Offers again with what a read brought, the line chosen before still the one Enter takes, wherever it now stands. */
  const offerMore = () => {
    const chosen = offered[active]?.id;
    offer();
    const at = offered.findIndex(one => one.id === chosen);
    if (at >= 0 && at !== active) { active = at; offer(); }
  };
  const pick = person => {
    // The last line opens the board's Share over the open card, leaving what is typed as it is; closed, Share gives the
    // focus back to the comment.
    if (person.share) { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); area.removeAttribute('aria-activedescendant'); showShare(area); return; }
    const end = area.selectionStart;
    const start = asked ?? end;
    if (!person.group) written.add(handle(person));
    area.setRangeText(person.group ? everyoneOn(person.group).map(one => `@${handle(one)} `).join('') : `@${handle(person)} `, start, end, 'end');
    // Text put in by the editor itself fires no input: Comment is offered as for typed text (#3703's review).
    offered = []; offer(); offerSave();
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
    area.focus(); offerSave();
  };
  const tool = (text, name, onclick) => el('button', { type: 'button', class: 'tool', 'aria-label': name, title: name, text, onclick });
  const tools = el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('formatting') },
    tool('B', t('bold'), () => format('**')), tool('I', t('italic'), () => format('_')), tool('S', t('strikethrough'), () => format('~~')),
    tool('</>', t('code'), () => format('`')), tool('🔗', t('link'), () => format('link')), tool('•', t('bulletedList'), () => format('- ', true)),
    tool('1.', t('numberedList'), () => format('1. ', true)), tool('❝', t('quote'), () => format('> ', true)),
    tool('@', t('mentionSomeone'), () => { area.setRangeText(`${area.selectionStart && !/\s/.test(area.value[area.selectionStart - 1]) ? ' ' : ''}@`, area.selectionStart, area.selectionEnd, 'end'); area.focus(); offer(); offerSave(); }));
  let saving = false, waitingForWords = false;
  // A new comment is sent with Comment, an edit kept with Save; while it records, its Save is Stop and send. Neither is
  // offered while the box is empty, unless a recording's words are still to come.
  const saveText = () => t(recordingIn(area) ? 'dictationStopAndSend' : cancel ? 'save' : 'postComment');
  const saveButton = el('button', { type: 'button', class: 'primary', text: saveText(), disabled: !typed.trim(), onclick: () => pressSave() });
  const offerSave = () => {
    saveButton.textContent = saveText();
    saveButton.disabled = saving || waitingForWords || (!area.value.trim() && !recordingIn(area) && !writingIn(area));
    if (waitingForWords) saveButton.setAttribute('aria-busy', 'true'); else saveButton.removeAttribute('aria-busy');
    if (place) keepWords(place, area.value.trim() ? { text: stored(), ...draft?.words === stored() ? { key: draft.key } : {} } : null);
  };
  const stored = () => mentioned.kept(area.value);
  /**
   * The new comment this box is sending (#3522): its words and the request key made with its first attempt, kept while an
   * attempt at it may have been saved, so Comment pressed again on the same words writes it at most once. Other words, the
   * box emptied, or the comment saved or refused, and the next one is another comment with a key of its own.
   */
  // Words kept with their key were on their way when the page went, so they may have been saved.
  let draft = kept?.key ? { words: kept.text, key: kept.key, unsure: true } : null;
  const submit = async () => {
    if (saving || !area.value.trim()) return;
    // What is typed (or a mention picked) while it is saved is kept: the box empties, or the edit closes, only
    // when it still holds what was sent.
    const sent = area.value, sentBody = stored();
    if (draft?.words !== sentBody) draft = { words: sentBody, key: crypto.randomUUID(), unsure: false };
    const sending = draft;
    saving = true; offerSave();
    // The box is let go whatever the save does (#3613): a fault drawing its answer never leaves it saving for ever.
    let done = false;
    try { done = await save(sentBody, sending); } finally { saving = false; offerSave(); }
    if (draft === sending && !sending.unsure) draft = null;
    if (done && area.value === sent && stored() === sentBody) {
      // A new comment's box empties for the next one; an edit closes with its words.
      if (!cancel) { area.value = ''; mentioned.clear(); fit(); }
      saved?.();
    }
    offerSave();
  };
  /** Save pressed while recording or while its words are written: finish it and send what the box holds with its words. */
  const sendDictation = async () => {
    waitingForWords = true; offerSave();
    let ready = false;
    try { ready = await finishDictation(area); } finally { waitingForWords = false; offerSave(); }
    if (ready) await submit();
  };
  const pressSave = () => {
    if (saving || waitingForWords) return;
    if (recordingIn(area) || writingIn(area)) void sendDictation();
    else void submit();
  };
  const fit = () => { if (!area.isConnected) return; area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight, 320)}px`; };
  area.addEventListener('input', () => { if (!area.value.trim()) draft = null; fit(); offer(); offerSave(); });
  area.addEventListener('click', offer);
  area.addEventListener('focus', fit);
  onLeaving(area, { leave: () => { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); },
    stay: () => { if (!people.hidden) offerMore(); } });
  area.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); pressSave(); return; }
    if (offered.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); active = (active + (event.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length; offer(); return; }
    if (offered.length && (event.key === 'Enter' || event.key === 'Tab') && !event.isComposing) { event.preventDefault(); pick(offered[active]); return; }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (offered.length) { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); }
      else if (cancel) cancel();
      else if (!area.value.trim() && !body.trim()) left?.();
      else area.blur();
      return;
    }
  });
  queueMicrotask(fit);
  const element = el('div', { class: 'comment-editor' }, tools, area, people,
    el('div', { class: 'row' }, saveButton, cancel ? el('button', { type: 'button', text: t('cancel'), onclick: () => cancel() }) : null, micFor(area, 'comment', offerSave)));
  element.addEventListener('keydown', event => {
    if (event.target !== area && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); pressSave(); }
  });
  return { element, area,
    /** Opens with a mention of a person at its start, the caret after it. */
    mention(person) {
      const said = `@${handle(person)} `;
      if (!area.value.startsWith(said)) area.value = `${said}${area.value}`;
      area.focus(); area.setSelectionRange(area.value.length, area.value.length); fit(); offerSave();
    } };
}

/** The people @card or @board mentions: the open card's members, or the board's, but the writer and the Agents. */
function everyoneOn(group) {
  const ids = group === 'card' ? cardOf(held.opened)?.card.members ?? [] : held.board?.members ?? [];
  return ids.filter(id => id !== myself && held.board.members.includes(id)).map(id => personOf(id)).filter(one => one.name !== '?' && !one.agent);
}

