import { readOrder } from './read-order.js';
import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { drawBoardMenu } from './board-menu.js';
import { initials } from './card.js';
import { sentenceOf } from './activity-words.js';
import { held } from './state.js';
import { busyOf, hold, region } from './settled.js';

// The board's Activity panel (#1381, #1376, #1701): its entries read in pages, each told as a sentence.
// Its list is busy while a page of it is read (#2890).
region('activity', () => document.getElementById('activity-list'));
const activityReads = readOrder();
export async function readActivity(more = false) {
  // Another tab, or the panel read anew, is a new question.
  const mine = activityReads.anew(), done = hold('activity');
  const before = more && held.activity?.length ? held.activity[held.activity.length - 1].id : null;
  try {
    const read = await api('GET', `boards/${boardId}/activity?${held.activityTab === 'comments' ? 'only=comments&' : ''}${before ? `before=${before}` : ''}`);
    if (!activityReads.draw(mine)) return;
    // Read anew while the panel is open, as each change of the board has it read, the newest page keeps the older ones
    // already loaded below it when it still meets them, so a person reading back is not put back at the start.
    const older = more ? [] : olderThan(read);
    if (!older.length) held.activityMore = read.length === 50;
    held.activity = more ? [...(held.activity ?? []), ...read] : [...read, ...older];
  } catch { if (!activityReads.older(mine)) held.menuSaid = t('loadFailed'); }
  finally { done(); }
  if (held.menuPanel === 'activity') drawBoardMenu();
}
/** The held entries older than the page just read, or none when the two do not meet. @param {{id:number}[]} read */
function olderThan(read) {
  const last = read.at(-1), entries = held.activity ?? [];
  return last && entries.some(entry => entry.id === last.id) ? entries.filter(entry => entry.id < last.id) : [];
}
export function drawActivity(body) {
  body.append(el('div', { class: 'tabs', role: 'tablist', 'aria-label': t('activityTitle') }, ['all', 'comments'].map(one => el('button', { type: 'button', role: 'tab', id: `activity-${one}`,
    'aria-selected': String(held.activityTab === one), 'aria-controls': 'activity-list', text: t(one === 'all' ? 'activityAll' : 'activityComments'),
    onclick: () => { if (held.activityTab === one) return; held.activityTab = one; held.activity = null; readActivity(); drawBoardMenu(); document.getElementById(`activity-${one}`)?.focus(); } }))));
  const time = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
  const list = el('ol', { class: 'activity', id: 'activity-list', role: 'tabpanel', 'aria-labelledby': `activity-${held.activityTab}`, 'aria-busy': busyOf('activity') });
  // The person's face at the row's start; the sentence names them anyway.
  if (!held.activity) list.append(el('li', { class: 'empty', text: '…' }));
  else if (!held.activity.length) list.append(el('li', { class: 'empty', text: t(held.activityTab === 'comments' ? 'noComments' : 'noActivity') }));
  else for (const entry of held.activity) list.append(el('li', { 'data-kind': entry.kind },
    el('span', { class: 'activity-face', 'aria-hidden': 'true', text: initials(entry.person?.name ?? '') }),
    el('div', { class: 'activity-words' }, el('p', { dir: 'auto', text: sentenceOf(entry) }), el('time', { datetime: entry.at, text: time.format(new Date(entry.at)) }))));
  body.append(list);
  if (held.activityMore) body.append(el('button', { type: 'button', id: 'activity-more', text: t('loadMore'), onclick: () => readActivity(true) }));
}

// Archived items: archived Plan cards or lists, searched by name; each restored, a card deleted for good, or many at once.
