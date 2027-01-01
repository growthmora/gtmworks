import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { moreActions, reasons, redraw, ruleListeners } from './automation.js';
import { insideInput, word } from './rule-editor.js';
import { contentRefused, isolated, reviewersOf } from './content-parts.js';
import { nameReviewer } from './content.js';
import { readOrder } from './read-order.js';
import { held } from './state.js';

/** When this area starts: its action joins the rule editor's once the panel is (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['automation', 'rule-kinds'] };

// "Send to review" in the rule editor (#5841): the card's content submitted to the board's reviewer, with who checked it.
// A board without a reviewer has nobody to send it to, so the editor asks for one before the rule is saved, as the
// ready-made sets do (rule-sets.js). What the action does, and when it sends nothing: ../../store/content.mjs contentSent.

/** Who may review the board's content, read when a picker first asks, and again after the rules are (a member added since, or a read that failed); null until then. @type {{id:string,name:string}[]|null} */
let choices = null, asking = false, stale = true;
const memberReads = readOrder();
async function ask() {
  if (asking) return;
  asking = true; stale = false;
  try {
    const taken = await memberReads.take(() => api('GET', `boards/${boardId}/members`));
    if (taken) choices = reviewersOf(taken.answer.members);
  } catch { choices ??= []; held.autoSaid = t('loadFailed'); } finally { asking = false; }
  redraw();
}
/** The board's reviewer picked from those who may be one: `set` has the person's id, or '' for none. @param {string} id @param {string} now @param {(person:string)=>void} set */
export function reviewerPicker(id, now, set) {
  if (stale) queueMicrotask(ask);
  return el('label', { class: 'rule-field', for: id }, el('span', { text: t('contentReviewer') }),
    el('select', { id, disabled: !choices, onchange: event => set(event.target.value) }, el('option', { value: '', selected: !now, text: choices ? t('ruleReviewerPick') : '…' }),
      (choices ?? []).map(one => el('option', { value: one.id, selected: one.id === now, text: one.name }))));
}

/** Who is picked in each draft's editor and not named yet: the arrows pass over people, so only the button names one. @type {WeakMap<object,string>} */
const picked = new WeakMap();
/** The reviewer picked in the editor, and the button that names them. */
function namer(id) {
  const draft = held.ruleDraft, now = picked.get(draft) ?? '';
  const press = el('button', { type: 'button', class: 'btn', id: id('reviewer-name'), disabled: !now, text: t('ruleReviewerName'), onclick: () => name(picked.get(draft), id('reviewer-name')) });
  return el('div', { class: 'rule-reviewer' }, reviewerPicker(id('reviewer'), now, person => { picked.set(draft, person); press.disabled = !person; }), press);
}
/** The reviewer named from the editor: the rule is saved with one to send to. */
async function name(person, id) {
  const refused = await nameReviewer(person);
  held.autoSaid = refused ? contentRefused(refused) : t('ruleReviewerNamed', isolated(held.board.content.reviewer?.name ?? '…'));
  redraw();
  (document.getElementById(id) ?? document.getElementById('rule-save'))?.focus();
}
/** Its action and its refusals join the editor's once the panel is there. */
export const start = () => {
  ruleListeners.push(() => { stale = true; });
  Object.assign(reasons, { contentNoReviewer: 'ruleSendNoReviewer', contentNotChecked: 'contentNotChecked', contentReviewerInvalid: 'contentReviewerInvalid', contentReviewerNamed: 'contentReviewerNamed' });
  moreActions.push({
    kind: 'submitContent', cat: 'content', of: action => action.do === 'submitContent',
    fresh: () => ({ do: 'submitContent', checkedBy: '' }),
    said: action => action.checkedBy ? t('ruleSendToReviewBy', isolated(action.checkedBy)) : t('ruleSendToReview'),
    draw: (row, action, id) => {
      const reviewer = held.board.content?.reviewer;
      row.append(el('span', { class: 'words' }, word(t('automationSendToReview')),
        insideInput(id('checked'), t('contentCheckedBy'), action.checkedBy ?? '', said => { action.checkedBy = said; }, { type: 'text', maxlength: '200', dir: 'auto', placeholder: t('ruleCheckedByEmpty') }),
        el('span', { class: 'note rule-send-note', id: id('reviewer-said'), text: reviewer ? t('ruleSendTo', isolated(reviewer.name)) : t('ruleSendNoReviewer') }),
        !reviewer && namer(id)));
    },
  });
};
