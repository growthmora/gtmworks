import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { drawBoardMenu, morePanels, showPanel } from './board-menu.js';
import { visiting } from './who.js';

/** When this area starts: its panel ends the board menu before the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels' };

// Report abuse (#2450, spec #2350, the reference's `#report`): the board menu's last row, for anyone with a person who
// reads the board, a Viewer and a Guest included. Its panel asks what is wrong (a reason and the person's own words) and
// sends it to the queue the Company's Administrators read inside gtmworks (store/abuse-reports.mjs; never mailed, Omar,
// 2026-12-11), then says it was sent. Nothing of the queue is shown here.
/** The reasons, in the panel's order, and the words each is said by (as ../../abuse-reports-page.mjs says them). */
const reasons = [['spam', 'reportReasonSpam'], ['harassment', 'reportReasonHarassment'], ['inappropriate', 'reportReasonInappropriate'], ['private', 'reportReasonPrivate'], ['other', 'reportReasonOther']];
/** The most characters a report's text has (store/abuse-reports.mjs). */
const longest = 2000;
/** What is being written, kept while the menu is drawn again by a change from elsewhere, and whether it is on its way or sent. */
const draft = { reason: 'spam', text: '', sending: false, sent: false, problem: '' };

async function send() {
  const text = draft.text.trim();
  if (!text) { draft.problem = t('reportMissing'); drawBoardMenu(); document.getElementById('abuse-report-text')?.focus(); return; }
  draft.sending = true; draft.problem = '';
  drawBoardMenu();
  try {
    await api('POST', `boards/${boardId}/abuse-reports`, { reason: draft.reason, text });
    Object.assign(draft, { text: '', sending: false, sent: true });
  } catch (error) {
    draft.sending = false;
    draft.problem = t(error?.reason === 'reportTooLong' ? 'reportTooLong' : 'reportFailed', String(longest));
  }
  drawBoardMenu();
  document.getElementById(draft.sent ? 'abuse-report-sent' : 'abuse-report-text')?.focus();
}

function drawReport(body) {
  body.classList.add('abuse-report-panel');
  if (draft.sent) {
    body.append(el('p', { class: 'note abuse-report-sent', id: 'abuse-report-sent', role: 'status', tabindex: '-1', text: t('reportSent') }),
      el('button', { type: 'button', class: 'wide', id: 'abuse-report-again', text: t('reportAnother'), onclick: () => { draft.sent = false; drawBoardMenu(); document.getElementById('abuse-report-text')?.focus(); } }));
    return;
  }
  const text = el('textarea', { id: 'abuse-report-text', rows: '5', dir: 'auto', maxlength: String(longest), disabled: draft.sending, 'aria-describedby': 'abuse-report-problem' });
  text.value = draft.text;
  text.addEventListener('input', () => { draft.text = text.value; if (draft.problem) { draft.problem = ''; document.getElementById('abuse-report-problem').textContent = ''; } });
  body.append(el('p', { class: 'note', text: t('reportSub') }),
    el('fieldset', { class: 'setting abuse-reasons', id: 'abuse-report-reasons' }, el('legend', { text: t('reportReason') }),
      reasons.map(([value, word]) => el('label', {}, el('input', { type: 'radio', name: 'abuse-report-reason', id: `abuse-report-${value}`, value, checked: draft.reason === value, disabled: draft.sending,
        onchange: () => { draft.reason = value; } }), el('span', { text: t(word) })))),
    el('label', { for: 'abuse-report-text', text: t('whatsWrong') }), text,
    el('p', { class: 'note abuse-report-problem', id: 'abuse-report-problem', role: 'alert', text: draft.problem }),
    el('button', { type: 'button', class: 'primary', id: 'abuse-report-send', disabled: draft.sending, text: t(draft.sending ? 'reportSending' : 'reportSend'), onclick: send }));
}

export function start() {
  if (visiting) return;
  morePanels.push({
    name: 'report', title: 'reportAbuse',
    item: () => el('button', { type: 'button', id: 'menu-report', text: t('reportAbuse'), onclick: () => showPanel('report') }),
    // Opened again, a sent report gives way to a new one; what is being written stays.
    open: () => { draft.sent = false; draft.problem = ''; },
    draw: drawReport,
  });
}
