import { readOrder } from './read-order.js';
import { api, cutShort, el, notice, say, t } from './shared.js';
import { mostSavedSearches, savedSearchOf } from '../saved-searches.mjs';

// Saved searches on the search page (#1865): the person saves the search the page is on, its words and the page's
// filters as its address holds them (../saved-searches.mjs), and sees their saved searches, each a link that opens the
// search page on it, with a button to delete it. They are the person's own (store/saved-searches.mjs).
const save = document.getElementById('search-save');
const isSaved = document.getElementById('search-is-saved');
const section = document.getElementById('saved-searches');
const list = document.getElementById('saved-searches-list');
const input = document.getElementById('search-page-q');
/** The search the page is on, as a saved search keeps it. */
const current = savedSearchOf(new URLSearchParams(location.search));
/** The person's saved searches, as last read, and whether the first read has answered: until then nothing is saved, so
 * the first read's answer can never take back a save it did not see. */
let saved = [], read = false;
const savedReads = readOrder();

/**
 * The button, or "This is a saved search" when the search the page is on is saved; neither while the box is empty or
 * holds other words than the search the page is on, which Search would search first.
 */
function drawSave() {
  const searching = Boolean(current.words) && input.value.trim() === current.words;
  const kept = saved.some(one => one.query === current.query);
  save.hidden = !read || !searching || kept;
  isSaved.hidden = !searching || !kept;
}
/** The saved searches, each a link to the search page on it and its delete button. */
function drawList() {
  section.hidden = !saved.length;
  list.replaceChildren(...saved.map(one => el('li', { class: 'saved-search', 'data-saved': one.id },
    el('a', { href: `search?${one.query}`, 'aria-current': one.query === current.query ? 'page' : null }, el('bdi', { text: one.words })),
    el('button', { type: 'button', class: 'saved-search-delete', 'aria-label': t('savedSearchDelete', one.words), text: '×', onclick: () => remove(one) }))));
  drawSave();
}
async function remove(one) {
  try { await api('DELETE', `saved-searches/${one.id}`); }
  catch { notice(t('savedSearchDeleteFailed')); return; }
  savedReads.fence();
  saved = saved.filter(other => other.id !== one.id);
  drawList();
  // The focus, which was on the button now gone, goes back to the box.
  input.focus();
}

if (save && section) {
  input.addEventListener('input', drawSave);
  save.addEventListener('click', async () => {
    let answer;
    try { answer = await api('POST', 'saved-searches', { query: current.query }); }
    catch (error) { notice(t(error?.reason === 'tooManySavedSearches' ? 'savedSearchTooMany' : 'savedSearchSaveFailed', String(mostSavedSearches))); return; }
    // Saved with its answer cut (#3618): the person's saved searches are read back, this one among them.
    if (cutShort(answer)) {
      let taken;
      try { taken = await savedReads.take(() => api('GET', 'saved-searches')); } catch { notice(t('changeCutShort')); return; }
      if (taken) saved = taken.answer;
      drawList(); say(t('savedSearchSaved')); isSaved.focus(); return;
    }
    const { already, ...one } = answer;
    if (!saved.some(other => other.id === one.id)) saved = [...saved, one];
    drawList();
    say(t(already ? 'savedSearchIsSaved' : 'savedSearchSaved'));
    // The button is gone: the focus goes to what took its place.
    isSaved.focus();
  });
  savedReads.ask(() => api('GET', 'saved-searches'), got => { saved = got; read = true; drawList(); }, () => { read = true; drawSave(); });
}
