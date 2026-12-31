import { el, notice, say, t } from './shared.js';
import { current } from './board.js';
import { cardWindow, redraw } from './card.js';
import { channelNamed, contentRefused, isVideo, mediaSrc, platformLogo } from './content-parts.js';
import { imageTypes } from './description.js';
import { uploadAll } from './attachments.js';
import { keepWords, keptUnder } from './kept-words.js';
import { held } from './state.js';
import { icon } from './plan-icons.js';
import { platforms } from '../platforms.mjs';

// The channels of a Plan card's Content section (#5840), as content.js draws them: each with its logo, its text and its own
// pictures and videos, read whole, in the present content as in an older version; and the editor of one, in the channel's
// own place. Each channel is written and saved alone, naming what it was opened on, so two people on two channels never
// write over each other, and two on one see each other's words before either replaces them. What is being written stays
// through others' changes, the card closing and the page reloading, until it is saved or cancelled.

const submittable = type => imageTypes.includes(type) || isVideo(type);
const find = focus => cardWindow.querySelector(`[data-focus="${focus}"]`);
/** A file as a small picture of itself: a video by its first moment. */
const pictureOf = file => isVideo(file.type) ? el('video', { src: mediaSrc(file), preload: 'metadata', muted: true, tabindex: '-1', 'aria-hidden': 'true' })
  : el('img', { src: `${mediaSrc(file)}?front`, alt: '', loading: 'lazy', decoding: 'async' });

/**
 * A channel to read: its logo and its name, its text as written, and its files in their order, each opened in the card's
 * viewer among the channel's own. `place` tells one version's controls from another's; `tool` stands beside the name.
 * @param {any} card @param {{name:string,platform?:string,text:string,attachments:string[]}} channel @param {string} place @param {Node|null} [tool]
 */
export function channelShown(card, channel, place, tool = null) {
  const open = id => { held.viewing = { attachment: id, among: channel.attachments, from: `content-file-${place}-` }; held.popover = null; redraw(); cardWindow.querySelector('.viewer')?.focus(); };
  return [el('div', { class: 'content-channel-head' }, el('h4', {}, channelNamed(channel)), tool),
    channel.text.trim() ? el('p', { class: 'content-channel-text', dir: 'auto', text: channel.text }) : el('p', { class: 'note', text: t('contentChannelNoText') }),
    channel.attachments.length ? el('ul', { class: 'content-files', 'aria-label': t('contentPictures') }, channel.attachments.map(id => {
      const file = card.attachments.find(one => one.id === id);
      return el('li', {}, file ? el('button', { type: 'button', class: 'content-file', 'data-focus': `content-file-${place}-${id}`, 'data-file': id, 'aria-label': t('openAttachment', file.name), title: file.name, onclick: () => open(id) },
        pictureOf(file), isVideo(file.type) ? el('span', { class: 'content-file-play', 'aria-hidden': 'true', text: '▶' }) : null)
        : el('span', { class: 'content-file is-gone', text: t('contentFileGone') }));
    })) : null];
}

// ---------- writing one ----------
/** The channels being written, each by its card and its id, or `new`: what is written, what it was opened on, and its form. */
const editors = new Map();
const placeOf = (card, channel) => `content:${card}:${channel}`;
const bare = ({ name, platform = null, text, attachments }) => ({ name, platform, text, attachments });
const keep = editor => keepWords(placeOf(editor.card, editor.channel), { text: editor.draft.text, draft: editor.draft, opened: editor.opened });
function letGo(editor) { editors.delete(placeOf(editor.card, editor.channel)); keepWords(placeOf(editor.card, editor.channel), null); }
/** Whether a channel of the card is being written now, one kept from before the page was left included. @param {string} card */
export const writingChannel = card => { restore(card); return [...editors.values()].some(one => one.card === card); };

/** The editor of a channel, or of a new one, opened with the keyboard in it. @param {string} card @param {any} [channel] */
export function writeChannel(card, channel = null) {
  const key = placeOf(card, channel?.id ?? 'new');
  if (!editors.has(key)) editors.set(key, editorOf(card, channel?.id ?? 'new', bare(channel ?? { name: '', text: '', attachments: [] }), channel && bare(channel)));
  redraw();
  find(channel ? `content-text-${channel.id}` : 'content-platform-new')?.focus();
}
const editorOf = (card, channel, draft, opened) => ({ card, channel, draft: { ...draft, attachments: [...draft.attachments] }, opened, theirs: null, problem: '', picking: false, removing: false, sending: 0, form: null, refresh: null });
/** What this browser kept of the card's channels when its page was left (kept-words.js), opened again once. */
const restored = new Set();
/** Opens them again as they were. @param {string} card */
function restore(card) {
  if (restored.has(card)) return;
  restored.add(card);
  for (const [place, words] of keptUnder(`content:${card}:`)) {
    const channel = place.slice(placeOf(card, '').length);
    if (!editors.has(place) && Array.isArray(words.draft?.attachments)) editors.set(place, editorOf(card, channel, words.draft, words.opened));
  }
}

/**
 * The present channels, each to read or being written, and the new one being added after them.
 * `save` sends one write of the section and answers with its refusal, or null once saved.
 * @param {any} card @param {any[]} channels @param {{may:boolean,saving:boolean,save:(card:any,method:string,path:string,body:unknown,said:string)=>Promise<any>}} how
 */
export function drawChannels(card, channels, { may, saving, save }) {
  if (may) restore(card.id);
  const row = channel => {
    const editor = may && editors.get(placeOf(card.id, channel.id));
    return el('li', { class: `content-channel${editor ? ' is-written' : ''}`, 'data-channel': channel.name }, editor ? formOf(card, editor, saving, save) : channelShown(card, channel, channel.id,
      may ? el('button', { type: 'button', class: 'card-back-button', 'data-focus': `content-edit-${channel.id}`, 'aria-label': t('contentChannelEdit', channel.name), onclick: () => writeChannel(card.id, channel) }, t('edit')) : null));
  };
  // The new one, and one somebody removed while it was written: its words are saved as a new channel's.
  const fresh = may ? [...editors.values()].filter(one => one.card === card.id && !channels.some(channel => channel.id === one.channel)) : [];
  return channels.length || fresh.length ? el('ul', { class: 'content-channels', 'aria-label': t('contentChannels') }, channels.map(row),
    fresh.map(one => el('li', { class: 'content-channel is-written' }, formOf(card, one, saving, save, true)))) : null;
}

/** One channel's editor: the same form for as long as it is written, so what is typed in it is never drawn anew under a person. */
function formOf(card, editor, saving, save, fresh = false) {
  editor.form ??= makeForm(editor, save);
  if (fresh && editor.opened) Object.assign(editor, { opened: null, theirs: null, removing: false, problem: t('contentChannelGone') });
  editor.refresh(card, saving);
  return editor.form;
}
function makeForm(editor, save) {
  const key = editor.channel, { draft } = editor;
  let card = null;
  const again = focus => { editor.refresh(current(card)); if (focus) editor.form.querySelector(`[data-focus="${focus}"]`)?.focus(); };
  const logo = el('span', { class: 'content-form-logo', 'aria-hidden': 'true' });
  const drawLogo = () => logo.replaceChildren(platformLogo(draft.platform) ?? '');
  const name = el('input', { type: 'text', id: `content-name-${key}`, 'data-focus': `content-name-${key}`, dir: 'auto', maxlength: '60', required: true, placeholder: t('contentChannelHint'), value: draft.name, oninput: event => { draft.name = event.target.value; keep(editor); } });
  const platform = el('select', { id: `content-platform-${key}`, 'data-focus': `content-platform-${key}`, onchange: event => {
    // A channel with no name of its own yet takes the platform's; one a person named keeps it.
    const word = one => platforms[one] ? t(platforms[one]) : '';
    if (!draft.name.trim() || draft.name === word(draft.platform)) { draft.name = word(event.target.value); name.value = draft.name; }
    draft.platform = event.target.value || null; drawLogo(); keep(editor);
  } }, el('option', { value: '', text: t('contentPlatformNone') }), Object.entries(platforms).map(([one, word]) => el('option', { value: one, selected: one === draft.platform, text: t(word) })));
  const text = Object.assign(el('textarea', { id: `content-text-${key}`, 'data-focus': `content-text-${key}`, dir: 'auto', rows: '6', oninput: event => { draft.text = event.target.value; keep(editor); } }), { value: draft.text });
  const problem = el('p', { class: 'error', role: 'alert' }), theirs = el('div', { class: 'content-theirs' }), files = el('div', { class: 'content-form-files' }), foot = el('div', { class: 'row content-form-foot' });
  const picker = el('input', { type: 'file', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true', accept: [...imageTypes, 'video/mp4'].join(','), multiple: true, onchange: async () => {
    const chosen = [...picker.files].filter(file => { if (submittable(file.type)) return true; notice(t('contentAttachmentKind', draft.name || t('contentChannel'), file.name)); return false; });
    picker.value = '';
    editor.sending++; again();
    // Each is the card's file as it lands, whatever becomes of this channel; it is the channel's once the channel is saved.
    const made = await uploadAll(card, chosen).finally(() => { editor.sending--; });
    if (editors.get(placeOf(editor.card, key)) !== editor) return;
    draft.attachments.push(...made.filter(Boolean)); keep(editor); again(); redraw();
  } });
  /** The editor closed, the keyboard on what opens the channel again, or adds one. */
  const leave = () => { letGo(editor); redraw(); (find(`content-edit-${key}`) ?? find('content-add-channel') ?? find('content-submit'))?.focus(); };
  const send = async (body, said) => {
    if (editor.sending) { say(t('imagesUploading')); return; }
    const fresh = !editor.opened, at = document.activeElement?.dataset.focus;
    editor.problem = ''; editor.form.inert = true;
    const refused = await save(card, fresh ? 'POST' : 'PATCH', `/channels${fresh ? '' : `/${editor.channel}`}`, fresh ? body : { ...body, opened: editor.opened }, said);
    editor.form.inert = false;
    if (!refused) { leave(); return; }
    editor.removing = false;
    // Somebody changed it since: theirs is shown, and saving again is over the words the person has now read.
    if (refused.reason === 'contentChannelChanged' && refused.answered?.now) { editor.theirs = refused.answered.now; editor.opened = bare(refused.answered.now); keep(editor); editor.problem = t('contentChannelNewer'); } else editor.problem = contentRefused(refused);
    again(at);
  };
  const tile = (file, id, ...tools) => el('li', { class: 'content-form-file', 'data-file': id }, el('span', { class: 'content-file' }, file ? pictureOf(file) : null), el('div', { class: 'content-form-file-tools' }, tools));
  const drawFiles = () => {
    const usable = card.attachments.filter(one => !one.url && submittable(one.type)), more = usable.filter(one => !draft.attachments.includes(one.id));
    // A file deleted from the card meanwhile leaves what is written too: it has nothing left to be taken out by.
    draft.attachments = draft.attachments.filter(id => usable.some(file => file.id === id));
    const move = (at, by) => { const [id] = draft.attachments.splice(at, 1); draft.attachments.splice(at + by, 0, id); keep(editor); const focus = side => `content-${side}-${key}-${id}`;
      again(focus(by < 0 ? (at + by ? 'earlier' : 'later') : at + by < draft.attachments.length - 1 ? 'later' : 'earlier')); };
    const act = (side, id, ic, words, off, onclick) => el('button', { type: 'button', class: 'content-file-act', 'data-focus': `content-${side}-${key}-${id}`, 'aria-label': words, title: words, disabled: off, onclick }, icon(ic));
    files.replaceChildren(el('p', { class: 'content-label', text: t('contentPictures') }),
      draft.attachments.length ? el('ol', { class: 'content-form-chosen' }, draft.attachments.map((id, at) => {
        const file = usable.find(one => one.id === id);
        return tile(file, id, act('earlier', id, 'chevLeft', t('contentFileEarlier', file.name), !at, () => move(at, -1)), act('later', id, 'chevRight', t('contentFileLater', file.name), at === draft.attachments.length - 1, () => move(at, 1)),
          act('out', id, 'close', t('contentFileOut', file.name), false, () => { draft.attachments.splice(at, 1); keep(editor); const next = draft.attachments[Math.min(at, draft.attachments.length - 1)]; again(next ? `content-out-${key}-${next}` : `content-upload-${key}`); }));
      })) : '',
      el('div', { class: 'row' }, picker, el('button', { type: 'button', class: 'card-back-button', 'data-focus': `content-upload-${key}`, disabled: editor.sending > 0, onclick: () => picker.click() }, t(editor.sending ? 'contentUploading' : 'contentUpload')),
        more.length ? el('button', { type: 'button', class: 'card-back-button', 'data-focus': `content-pick-${key}`, 'aria-expanded': String(editor.picking), onclick: () => { editor.picking = !editor.picking; again(`content-pick-${key}`); } }, t('contentFromCard')) : null),
      editor.picking && more.length ? el('ul', { class: 'content-form-more', 'aria-label': t('contentFromCard') }, more.map((file, at) => el('li', {}, el('button', { type: 'button', class: 'content-file', 'data-focus': `content-add-${key}-${file.id}`, 'data-file': file.id, 'aria-label': t('contentFileAdd', file.name), title: file.name,
        onclick: () => { draft.attachments.push(file.id); keep(editor); const next = more[at + 1] ?? more[at - 1]; again(next ? `content-add-${key}-${next.id}` : `content-out-${key}-${file.id}`); } }, pictureOf(file))))) : '');
  };
  const button = (focus, words, onclick, extra = '') => el('button', { type: 'button', class: `card-back-button${extra}`, 'data-focus': `${focus}-${key}`, onclick }, words);
  const drawFoot = saving => foot.replaceChildren(...editor.removing ? [el('p', { class: 'note', text: t('contentChannelRemoveSaid', editor.opened.name) }),
    button('content-remove-yes', t('remove'), () => send({ remove: true }, 'contentChannelRemoved'), ' danger'), button('content-remove-no', t('cancel'), () => { editor.removing = false; again(`content-remove-${key}`); })]
    : [el('button', { type: 'submit', class: 'card-back-button primary', 'data-focus': `content-save-${key}`, disabled: saving || editor.sending > 0, text: t('save') }), button('content-cancel', t('cancel'), leave),
      editor.opened ? button('content-remove', t('contentChannelRemove'), () => { editor.removing = true; again(`content-remove-no-${key}`); }) : '']);
  editor.refresh = (now, saving = false) => {
    card = now; drawLogo(); drawFiles(); drawFoot(saving);
    problem.textContent = editor.problem;
    theirs.replaceChildren(...editor.theirs ? channelShown(card, editor.theirs, `theirs-${key}`).filter(Boolean) : []);
  };
  return el('form', { class: 'content-editor', 'data-focus': `content-editor-${key}`, 'aria-label': editor.opened ? t('contentChannelEdit', editor.opened.name) : t('contentAddChannel'), onsubmit: event => { event.preventDefault(); if (!editor.removing) send(bare(draft), 'contentChannelSaved'); },
    // Its keys are its own: none is a shortcut of the card's, and Escape leaves the channel as it was, as it does the description.
    onkeydown: event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); if (editor.removing) { editor.removing = false; again(`content-remove-${key}`); } else leave(); } } },
  el('div', { class: 'content-form-fields' }, el('div', {}, el('label', { for: `content-platform-${key}`, text: t('contentPlatform') }), el('div', { class: 'content-form-platform' }, logo, platform)),
    el('div', {}, el('label', { for: `content-name-${key}`, text: t('contentChannel') }), name)),
  el('label', { for: `content-text-${key}`, text: t('contentText') }), text, files, problem, theirs, foot);
}
