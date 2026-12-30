import { el, t } from './shared.js';
import { when } from './activity-words.js';
import { boardId } from './board.js';
import { calledApart } from './faces.js';

// "Manage this board" on an Agent's row of the Share dialog (#5563, store/managing.mjs): what it allows and what it does
// not, read before the board's Admin turns it on, and who gave it and when once it is on. The dialog (sharing.js) draws it
// and sends its change with the dialog's others, so a refusal is said where theirs are.
/** The Agent whose permission is open to read, one at a time. */
let opened = null;
const allowed = ['managingLists', 'managingRules', 'managingShown'], kept = ['managingNotPeople', 'managingNotOthers', 'managingNotLists'];
const listed = (title, words) => [el('p', { class: 'managing-title', text: t(title) }), el('ul', {}, words.map(one => el('li', { text: t(one) })))];

/**
 * An Agent's permission under its row: whether it is on, and opened, what it is and the button that gives it or takes it back.
 * @param {{id:string,role:string,manages:boolean,managing?:{by:string|null,at:string}}} one
 * @param {{write:(method:string,path:string,body:unknown)=>Promise<unknown>,again:()=>void}} dialog
 */
export function managingOf(one, { write, again }) {
  const shown = opened === one.id, name = calledApart(one), panel = `managing-panel-${one.id}`;
  return el('div', { class: 'managing' },
    el('button', { type: 'button', class: 'managing-open', id: `managing-${one.id}`, 'aria-expanded': String(shown), 'aria-controls': shown ? panel : null, 'data-manages': String(one.manages),
      onclick: () => { opened = shown ? null : one.id; again(); } }, el('span', { text: t('managing') }), el('span', { class: 'managing-state', text: t(one.manages ? 'settingOn' : 'settingOff') })),
    shown && el('section', { class: 'managing-panel', id: panel, 'aria-labelledby': `managing-${one.id}` },
      el('p', { text: t('managingSaid', name) }), ...listed('managingAllows', allowed), ...listed('managingRefuses', kept),
      one.manages && one.managing && el('p', { class: 'note', text: one.managing.by ? t('managingGiven', one.managing.by, when(one.managing.at)) : t('managingGivenOn', when(one.managing.at)) }),
      one.manages && el('p', { class: 'note', text: t('managingEnds') }),
      one.role === 'member' ? el('button', { type: 'button', class: one.manages ? '' : 'primary', id: `managing-set-${one.id}`, text: t(one.manages ? 'managingTakeBack' : 'managingGive', name),
        onclick: () => write('PUT', `boards/${boardId}/members/${one.id}/manages`, { on: !one.manages }) })
        : el('p', { class: 'note', text: t('managesMembersOnly') })));
}
