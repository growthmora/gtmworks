import { el, t } from './shared.js';

// A comment's reaction picker (#1376, #3703): the eight quick reactions, then "More emoji", the full grid of every emoji
// the editor offers by name (public/markdown.js), which a search by name narrows. The store accepts the same set
// (comments.mjs `reactions`).
const quick = JSON.parse(document.getElementById('reactions')?.textContent || '[]');
const named = globalThis.planBoardMarkdown?.emoji ?? [];
// One button per emoji, named by the first name it has and found by any: ✅ is both `check` and `white_check_mark`.
const namesOf = new Map();
for (const one of named) namesOf.set(one.character, [...namesOf.get(one.character) ?? [], one.name.replaceAll('_', ' ')]);
const grid = [...namesOf].map(([character, names]) => ({ character, name: names[0], names }));
/** Whether the open comment's picker shows the full grid, what its search holds and where its caret was. */
const kept = { full: false, search: '', at: null };
/** A name as the search reads it: `white_check_mark` and `white check mark` alike (#3703's review). @param {string} name */
const searched = name => name.toLowerCase().replaceAll('_', ' ').trim();

/**
 * The picker of comment `id`: `pick(emoji)` reacts with one, `close()` puts the picker away (Escape). `again()` draws the
 * comment's history again, as the grid opens or its search narrows. */
export function drawReactionPicker(id, pick, close, again) {
  // The quick row's 👍 and the grid's are two buttons, each with its own key, so a redraw gives the focus back to the one it was on.
  const button = where => emoji => el('button', { type: 'button', 'data-focus': `pick-${where}-${id}-${emoji.character ?? emoji}`, 'aria-label': emoji.name ?? emoji, title: emoji.name ?? emoji,
    text: emoji.character ?? emoji, onclick: () => { kept.full = false; kept.search = ''; pick(emoji.character ?? emoji); } });
  const shown = grid.filter(one => !kept.search || one.names.some(name => name.includes(searched(kept.search))));
  return el('div', { class: `picker${kept.full ? ' is-full' : ''}`, role: 'group', 'aria-label': t('addReaction'),
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); kept.full = false; kept.search = ''; close(); } } },
  el('div', { class: 'picker-quick' }, quick.map(button('quick')),
    el('button', { type: 'button', class: 'picker-more', 'data-focus': `more-emoji-${id}`, 'aria-expanded': String(kept.full), text: kept.full ? t('fewerEmoji') : t('moreEmoji'),
      onclick: () => { kept.full = !kept.full; kept.search = ''; again(kept.full ? `[data-focus="emoji-search-${id}"]` : `[data-focus="more-emoji-${id}"]`); } })),
  kept.full ? searchBox(id, again) : null,
  kept.full ? el('div', { class: 'picker-grid', role: 'group', 'aria-label': t('allEmoji') }, shown.length ? shown.map(button('grid')) : el('p', { class: 'muted', text: t('noEmojiFound') })) : null);
}
/** The grid's search, drawn again as it narrows the grid: its caret stays where the person typed (#3703's review). */
function searchBox(id, again) {
  const box = el('input', { type: 'search', class: 'picker-search', 'data-focus': `emoji-search-${id}`, 'aria-label': t('searchEmoji'), placeholder: t('searchEmoji'), value: kept.search,
    oninput: event => { kept.search = event.target.value; kept.at = [event.target.selectionStart, event.target.selectionEnd]; again(`[data-focus="emoji-search-${id}"]`); } });
  // `again` focuses the new box as it draws it; its caret is put back once it has the focus.
  const at = kept.at; kept.at = null;
  if (at) queueMicrotask(() => { if (document.activeElement === box) box.setSelectionRange(...at); });
  return box;
}
/** A picker closed some other way (another comment's opened, the card closed) starts from the quick row again. */
export const forgetPicker = () => { kept.full = false; kept.search = ''; kept.at = null; };
