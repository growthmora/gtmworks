import { el, t } from './shared.js';

// A comment's reaction picker (#1376, #3703): the eight quick reactions, then "More emoji", the full grid of every emoji
// the editor offers by name (public/markdown.js), which a search by name narrows. The store accepts the same set
// (comments.mjs `reactions`).
const quick = JSON.parse(document.getElementById('reactions')?.textContent || '[]');
const named = globalThis.planBoardMarkdown?.emoji ?? [];
// One button per emoji, the first name it has: ✅ is both `check` and `white_check_mark`.
const grid = [...new Map(named.map(one => [one.character, one.name])).entries()].map(([character, name]) => ({ character, name: name.replaceAll('_', ' ') }));
/** Whether the open comment's picker shows the full grid, and what its search holds. */
const kept = { full: false, search: '' };

/**
 * The picker of comment `id`: `pick(emoji)` reacts with one, `close()` puts the picker away (Escape). `again()` draws the
 * comment's history again, as the grid opens or its search narrows. */
export function drawReactionPicker(id, pick, close, again) {
  const button = emoji => el('button', { type: 'button', 'data-focus': `pick-${id}-${emoji.character ?? emoji}`, 'aria-label': emoji.name ?? emoji, title: emoji.name ?? emoji,
    text: emoji.character ?? emoji, onclick: () => { kept.full = false; kept.search = ''; pick(emoji.character ?? emoji); } });
  const shown = grid.filter(one => !kept.search || one.name.includes(kept.search.toLowerCase().trim()));
  return el('div', { class: `picker${kept.full ? ' is-full' : ''}`, role: 'group', 'aria-label': t('addReaction'),
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); kept.full = false; kept.search = ''; close(); } } },
  el('div', { class: 'picker-quick' }, quick.map(button),
    el('button', { type: 'button', class: 'picker-more', 'data-focus': `more-emoji-${id}`, 'aria-expanded': String(kept.full), text: kept.full ? t('fewerEmoji') : t('moreEmoji'),
      onclick: () => { kept.full = !kept.full; kept.search = ''; again(kept.full ? `[data-focus="emoji-search-${id}"]` : `[data-focus="more-emoji-${id}"]`); } })),
  kept.full ? el('input', { type: 'search', class: 'picker-search', 'data-focus': `emoji-search-${id}`, 'aria-label': t('searchEmoji'), placeholder: t('searchEmoji'), value: kept.search,
    oninput: event => { kept.search = event.target.value; again(`[data-focus="emoji-search-${id}"]`); } }) : null,
  kept.full ? el('div', { class: 'picker-grid', role: 'group', 'aria-label': t('allEmoji') }, shown.length ? shown.map(button) : el('p', { class: 'muted', text: t('noEmojiFound') })) : null);
}
/** A picker closed some other way (another comment's opened, the card closed) starts from the quick row again. */
export const forgetPicker = () => { kept.full = false; kept.search = ''; };
