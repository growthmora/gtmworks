import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { icon } from '../auto-icons.mjs';

// Send feedback (#2595, spec #2350; kept in gtmworks, no email, as decided for #2450): the Automation panel's own dialog.
// An Admin writes what Automation should do better and sends it; it is kept for the Company's Administrators
// (store/feedback.mjs), and the dialog thanks them. It stands over the board, not in the panel, so the panel drawn again
// while it is open leaves it as it is; Escape or Close ends it, and the keyboard goes back to the item that opened it.
/** The most characters one piece of feedback has (store/feedback.mjs). */
const longest = 2000;
let opener = null;
/** Whether a piece of feedback is on its way: the dialog then stays, so the person sees it sent or why it was not. */
let sending = false;

/** The dialog's blanket, if open. */
const blanket = () => document.getElementById('automation-feedback-blanket');
/** The dialog closed, the keyboard back on "Send feedback". */
export function closeFeedback() {
  if (sending) return;
  blanket()?.remove();
  const again = document.getElementById('automation-feedback-item') ?? opener;
  opener = null;
  if (again?.isConnected) again.focus();
}
/** Tab stays inside the dialog while it is open. */
function keep(event, dialog) {
  if (event.key === 'Escape') { event.stopPropagation(); closeFeedback(); return; }
  if (event.key !== 'Tab') return;
  const stops = [...dialog.querySelectorAll('textarea, button:not([disabled])')];
  if (!stops.length) return;
  const first = stops[0], last = stops.at(-1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}
/** The thanks, in the place of the form. */
function thanks(dialog) {
  dialog.replaceChildren(el('div', { class: 'au-dialog-head' }, el('h2', { id: 'automation-feedback-title', text: t('feedbackThanksTitle') }),
    el('button', { type: 'button', class: 'ibtn', 'aria-label': t('close'), title: t('close'), onclick: closeFeedback }, icon('close'))),
  el('p', { class: 'au-dialog-thanks', id: 'automation-feedback-thanks', role: 'status', text: t('feedbackThanks') }),
  el('div', { class: 'au-dialog-foot' }, el('button', { type: 'button', class: 'btn btn-primary', id: 'automation-feedback-done', text: t('close'), onclick: closeFeedback })));
  document.getElementById('automation-feedback-done')?.focus();
}
/** The feedback dialog opened over the board, its text box ready. */
export function openFeedback() {
  if (blanket()) return;
  opener = document.activeElement;
  const text = el('textarea', { id: 'automation-feedback-text', class: 'textarea', dir: 'auto', maxlength: String(longest), rows: '6' });
  const send = el('button', { type: 'button', class: 'btn btn-primary', id: 'automation-feedback-send', text: t('feedbackSend'), disabled: true });
  const problem = el('p', { class: 'note', id: 'automation-feedback-problem', role: 'alert' });
  text.addEventListener('input', () => { send.disabled = !text.value.trim(); problem.textContent = ''; });
  send.addEventListener('click', async () => {
    if (send.disabled) return;
    send.disabled = true;
    send.textContent = t('feedbackSending');
    sending = true;
    try { await api('POST', `boards/${boardId}/automation-feedback`, { text: text.value.trim() }); sending = false; thanks(dialog); }
    catch (error) {
      sending = false;
      problem.textContent = error.reason === 'feedbackTooLong' ? t('feedbackTooLong', String(longest)) : t('feedbackFailed');
      send.textContent = t('feedbackSend');
      send.disabled = !text.value.trim();
    }
  });
  const dialog = el('section', { class: 'au-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'automation-feedback-title' },
    el('div', { class: 'au-dialog-head' }, el('h2', { id: 'automation-feedback-title', text: t('feedbackTitle') }),
      el('button', { type: 'button', class: 'ibtn', id: 'automation-feedback-close', 'aria-label': t('close'), title: t('close'), onclick: closeFeedback }, icon('close'))),
    el('div', { class: 'rule-field' }, el('label', { for: 'automation-feedback-text' }, el('span', { text: t('feedbackLabel') })), text), problem,
    el('div', { class: 'au-dialog-foot' }, send));
  dialog.addEventListener('keydown', event => keep(event, dialog));
  const veil = el('div', { class: 'au-blanket', id: 'automation-feedback-blanket', onmousedown: event => { if (event.target === veil) closeFeedback(); } }, dialog);
  document.body.append(veil);
  text.focus();
}
