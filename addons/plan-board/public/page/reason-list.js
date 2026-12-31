import { api, el, say, t } from './shared.js';
import { readOrder } from './read-order.js';
import { reading, region } from './settled.js';
import { contentRefused, isolated } from './content-parts.js';
import { icon } from './plan-icons.js';
import { icon as signs } from '../auto-icons.mjs';

// A board's reasons for an answer, changed by its Admin or its reviewer (#5838), from the board's menu (content.js) and
// from Review content itself (content-feed.js). Each change is sent by itself (../../store/content-reasons.mjs), so two
// people's changes are both kept; one refused because the list changed meanwhile shows the list as it is now, with the
// words the person wrote still in their box.
/** @typedef {{id:string,words:string}} Reason */
/**
 * The list, drawn and kept in one element. @param {string} board
 * @param {{reasons?:Reason[]|null,changed?:(reasons:Reason[],own:string|null)=>void}} [options] `reasons` as known already, read when missing; `changed` hears each
 * list the server answers, and the id of the reason this person themself renamed or removed, null for any other change
 */
export function reasonList(board, { reasons = null, changed = () => {} } = {}) {
  /** @type {Reason[]|null} */
  let now = reasons;
  /** The reason being renamed: its id, the words it was read with, and what is typed. @type {{id:string,was:string,words:string}|null} */
  let naming = null;
  let adding = '';
  const reads = readOrder();
  /** The change being sent, which the next one waits for. @type {Promise<unknown>|null} */
  let busy = null;
  /** What held the keyboard when the change was sent: it is given back only to a person who has not moved on meanwhile. */
  let from = '';
  const problem = el('p', { class: 'content-problem', role: 'alert', id: 'content-reason-problem' });
  const list = el('div', { class: 'content-reason-rows' });
  const box = el('div', { class: 'content-reason-editor' }, el('p', { class: 'note', text: t('contentReasonsSaid') }), list, problem);
  const at = focus => list.querySelector(`[data-focus="${CSS.escape(focus)}"]`);
  const give = focus => { const on = document.activeElement; if (!list.contains(on) || on.dataset.focus === from) at(focus)?.focus(); };
  const take = (answered, own = null) => { if (Array.isArray(answered?.reasons)) { now = answered.reasons; changed(answered.reasons, own); } };

  /** One change sent; the list as it is after it, or why it was refused. @returns {Promise<boolean>} whether it was made */
  async function send(method, body) {
    while (busy) await busy;
    let done = () => {};
    busy = new Promise(resolve => { done = () => resolve(null); });
    from = document.activeElement?.dataset?.focus ?? ''; problem.textContent = ''; draw();
    try {
      take(await api(method, `boards/${board}/content-reasons`, body), body.was === undefined ? null : body.reason);
      say(t('contentReasonSaved'));
      return true;
    } catch (error) {
      take(error?.answered);
      const gone = naming && now && !now.some(one => one.id === naming.id);
      // The reason someone removed meanwhile has no box any more: what was typed for it stands in the box of a new one.
      if (gone) { adding ||= naming.words; naming = null; } else if (naming && now) naming.was = now.find(one => one.id === naming.id)?.words ?? naming.was;
      problem.textContent = contentRefused(error);
      return false;
    } finally { busy = null; done(); draw(); give(from); }
  }
  const row = (reason, index) => {
    if (naming?.id === reason.id) {
      const stop = () => { naming = null; problem.textContent = ''; draw(); at(`rename-${reason.id}`)?.focus(); };
      return el('li', { 'data-reason': reason.id }, el('form', { class: 'content-reason-form', onsubmit: async event => {
        event.preventDefault();
        const asked = naming;
        if (await send('PATCH', { reason: reason.id, words: asked.words, was: asked.was })) { if (naming === asked) naming = null; draw(); give(`rename-${reason.id}`); } else give('content-reason-name');
      } }, field(naming.words, t('contentReasonRename', isolated(reason.words)), 'content-reason-name', words => { naming.words = words; }, stop),
      el('button', { type: 'submit', class: 'primary', 'data-focus': 'content-reason-save', text: t('save') }), el('button', { type: 'button', 'data-focus': 'content-reason-cancel', text: t('cancel'), onclick: stop })));
    }
    const act = (focus, word, ic, off, onclick) => el('button', { type: 'button', class: `content-reason-act ${focus}`, 'data-focus': `${focus}-${reason.id}`, 'aria-label': t(word, isolated(reason.words)), title: t(word, isolated(reason.words)), disabled: Boolean(busy) || off, onclick }, ic ? icon(ic) : signs('pencil'));
    const move = before => send('PATCH', { reason: reason.id, before });
    return el('li', { 'data-reason': reason.id }, el('bdi', { class: 'content-reason-words', text: reason.words }), el('span', { class: 'content-reason-acts' },
      act('up', 'contentReasonUp', 'chevDown', index === 0, async () => { await move(now[index - 1].id); follow('up', 'down', reason.id); }),
      act('down', 'contentReasonDown', 'chevDown', index === now.length - 1, async () => { await move(now[index + 2]?.id ?? null); follow('down', 'up', reason.id); }),
      act('rename', 'contentReasonRename', null, false, () => { naming = { id: reason.id, was: reason.words, words: reason.words }; problem.textContent = ''; draw(); at('content-reason-name')?.select(); }),
      act('remove', 'contentReasonRemove', 'close', false, async () => {
        const next = now[index + 1] ?? now[index - 1];
        if (await send('DELETE', { reason: reason.id, was: reason.words })) give(next && at(`remove-${next.id}`) ? `remove-${next.id}` : 'content-reason-new');
      })));
  };
  /** After a move, the arrow pressed keeps the keyboard, or the other one where the reason has reached an end. */
  const follow = (pressed, other, id) => { const same = at(`${pressed}-${id}`); give(`${same?.disabled ? other : pressed}-${id}`); };
  const field = (words, label, focus, typed, stop) => Object.assign(el('input', { type: 'text', id: focus, 'data-focus': focus, dir: 'auto', maxlength: '60', autocomplete: 'off', 'aria-label': label, 'aria-describedby': 'content-reason-problem', placeholder: label,
    oninput: event => typed(event.target.value), onkeydown: event => { if (event.key === 'Escape' && stop) { event.preventDefault(); event.stopPropagation(); stop(); } } }), { value: words });
  /** Drawn again under a person's hands: the box or button they are at keeps the keyboard, and a box its selection. */
  function draw() {
    const on = list.contains(document.activeElement) ? /** @type {HTMLInputElement} */ (document.activeElement) : null, place = on?.tagName === 'INPUT' ? [on.selectionStart, on.selectionEnd] : null;
    drawRows();
    const again = on && at(on.dataset.focus);
    again?.focus();
    if (again && place) again.setSelectionRange(...place);
  }
  function drawRows() {
    if (!now) { list.replaceChildren(el('p', { class: 'empty', text: '…' })); return; }
    list.replaceChildren(now.length ? el('ol', { class: 'content-reason-kept', 'aria-label': t('contentReasonsTitle') }, now.map(row)) : el('p', { class: 'note', text: t('contentReasonsNone') }),
      now.length < 30 ? el('form', { class: 'content-reason-form', onsubmit: async event => {
        event.preventDefault();
        // The box is free for the next one at once; one refused comes back to it, before what was typed since.
        const words = adding;
        adding = '';
        if (!await send('POST', { words })) { adding = [words, adding].filter(Boolean).join(' '); draw(); }
        give('content-reason-new');
      } }, field(adding, t('contentReasonNew'), 'content-reason-new', words => { adding = words; }), el('button', { type: 'submit', 'data-focus': 'content-reason-add', text: t('contentReasonAdd') })) : el('p', { class: 'note', text: t('contentReasonsMany') }));
  }
  draw();
  region('content-reasons', () => box);
  if (!now) reading('content-reasons', async () => {
    try {
      const read = await reads.take(() => api('GET', `boards/${board}/content-reasons`));
      if (read) { take(read.answer); draw(); }
    } catch (error) { problem.textContent = contentRefused(error); list.replaceChildren(); }
  });
  return box;
}
