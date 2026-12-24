import { readOrder } from './read-order.js';
import { api, boardPage, cutShort, el, failedWith, t } from './shared.js';
import { boardId } from './board.js';
import { drawBoardMenu, morePanels, showPanel } from './board-menu.js';
import { visiting } from './who.js';
import { held } from './state.js';

/** When this area is read: its panel is in the board menu as it is read, after the calendar link's (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['calendar'] };

// Email-to-board (#1396, spec #1365 stories 20 and 98), from the board menu, worded as the REA reading records it: the
// person's own address for emailing Plan cards into this board ("Anyone with this email can add cards as you"), the list
// and position (top or bottom) the cards land in, a new address (the old one stops at once), and the address sent to
// their own email. Offered while the install receives email (the gate says so, data-receiving); to a Member or an Admin
// of the board, who add cards to it, and to anyone else who reads it as disabled, as the reading records; sending it to
// them only while the install sends email.
const receiving = boardPage.dataset.receiving === 'true';
/** The person's address as the API answers it, undefined until read; and whether the install sends email. */
let address, sending = false, changing = false;
const adds = () => ['admin', 'member'].includes(held.board?.you?.role);

const addressReads = readOrder();
async function readAddress() {
  address = undefined;
  if (!adds()) return;
  try {
    // An address renewed while this read was on its way is the newer one, and stays.
    const taken = await addressReads.take(() => Promise.all([api('GET', `boards/${boardId}/email`), api('GET', 'email').catch(() => ({ sending: false }))]));
    if (!taken) return;
    const [read, settings] = taken.answer;
    address = read; sending = Boolean(settings.sending);
  } catch { held.menuSaid = t('boardEmailFailed'); }
  if (held.menuPanel === 'email') drawBoardMenu();
}
async function change(method, path, body, said) {
  if (changing) return;
  changing = true;
  held.menuSaid = '';
  drawBoardMenu();
  try {
    let answer = await api(method, path, body);
    held.menuSaid = said;
    // Saved with its answer cut (#3618): the address is read back as the store holds it, the renewed one too; unread,
    // it is said saved.
    addressReads.fence();
    if (cutShort(answer)) answer = (await addressReads.take(() => api('GET', `boards/${boardId}/email`)).catch(() => { held.menuSaid = t('changeCutShort'); }))?.answer ?? {};
    if (answer.address) address = answer;
  }
  catch (error) { held.menuSaid = error?.status >= 500 || !error?.status ? t('boardEmailFailed') : failedWith(error); }
  changing = false;
  drawBoardMenu();
}
function drawEmail(body) {
  body.classList.add('board-email-panel');
  if (!adds()) { body.append(el('p', { class: 'note', id: 'board-email-disabled', text: t('boardEmailNoComment') })); return; }
  if (!address) { body.append(el('p', { class: 'empty', text: t('boardEmailLoading') })); return; }
  const field = el('input', { type: 'text', id: 'board-email-address', readonly: true, dir: 'ltr', value: address.address, 'aria-describedby': 'board-email-said' });
  field.addEventListener('focus', () => field.select());
  const lists = held.board.lists;
  const chosen = lists.some(one => one.id === address.list) ? address.list : lists[0]?.id ?? '';
  body.append(el('label', { for: 'board-email-address', text: t('boardEmailAddress') }), field,
    el('p', { class: 'note', id: 'board-email-said', text: t('boardEmailSaid') }),
    el('div', { class: 'row' }, el('button', { type: 'button', id: 'copy-board-email', text: t('copyLink'), onclick: async () => {
      try { await navigator.clipboard.writeText(address.address); held.menuSaid = t('linkCopied'); } catch { field.select(); }
      drawBoardMenu();
    } })),
    el('p', { class: 'note', text: t('boardEmailList') }),
    el('label', { for: 'board-email-list', text: t('list') }),
    el('select', { id: 'board-email-list', disabled: changing || !lists.length, onchange: event => change('PUT', `boards/${boardId}/email`, { list: event.target.value }, '') },
      lists.map(list => el('option', { value: list.id, selected: list.id === chosen, dir: 'auto', text: list.name }))),
    el('label', { for: 'board-email-position', text: t('position') }),
    el('select', { id: 'board-email-position', disabled: changing, onchange: event => change('PUT', `boards/${boardId}/email`, { position: event.target.value }, '') },
      el('option', { value: 'top', selected: address.position === 'top', text: t('boardEmailTop') }),
      el('option', { value: 'bottom', selected: address.position === 'bottom', text: t('boardEmailBottom') })),
    el('div', { class: 'row' },
      el('button', { type: 'button', id: 'renew-board-email', disabled: changing, text: t('boardEmailRenew'), onclick: () => change('PUT', `boards/${boardId}/email`, { renew: true }, t('boardEmailRenewed')) }),
      sending ? el('button', { type: 'button', id: 'send-board-email', disabled: changing, text: t('boardEmailSend'), onclick: () => change('POST', `boards/${boardId}/email/send`, undefined, t('boardEmailSent')) }) : null));
}

morePanels.push({
  name: 'email', title: 'boardEmailMenu', draw: drawEmail, open: readAddress,
  item: () => receiving && !visiting && held.board?.you && !held.board?.closed
    ? el('button', { type: 'button', id: 'menu-email', text: t('boardEmailMenu'), onclick: () => showPanel('email') }) : null,
});
