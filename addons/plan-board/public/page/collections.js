import { readOrder } from './read-order.js';
import { api, cutShort, el, failedWith, madeOf, t } from './shared.js';
import { boardId } from './board.js';
import { drawBoardMenu, morePanels, showPanel } from './board-menu.js';
import { visiting } from './who.js';
import { held } from './state.js';

/** When this area is read: its panel is in the board menu as it is read, after the templates' (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['templates'] };

// Board collections (#1383, spec #1365 story 23), from the board menu: the Company's collections, this board in each or
// not, a Member who makes boards putting it in one, taking it out, or making a new one with it in. The boards page
// filters by one, and makes, renames and deletes them (../../pages.mjs). A Guest sees none.
const companyRole = document.body.dataset.role;
const changes = !visiting && companyRole !== 'viewer' && companyRole !== 'guest';
let collections = null;
let making = false;

const collectionReads = readOrder();
async function readCollections() {
  try { const taken = await collectionReads.take(() => api('GET', 'collections')); if (!taken) return; collections = taken.answer; } catch { held.menuSaid = t('loadFailed'); }
  if (held.menuPanel === 'collections') drawBoardMenu();
}
/** The collections whose change for this board is on its way: each takes no other until it is answered. */
const pending = new Set();
/** This board put in a collection, or taken out: shown at once, and back as it was if refused. */
async function collect(collection, inIt) {
  if (pending.has(collection.id)) return;
  pending.add(collection.id);
  // A list asked before this change does not hold it.
  collectionReads.fence();
  const was = collection.boards;
  collection.boards = inIt ? [...was, boardId] : was.filter(one => one !== boardId);
  held.menuSaid = '';
  drawBoardMenu();
  try { await api(inIt ? 'PUT' : 'DELETE', `collections/${collection.id}/boards/${boardId}`); }
  catch (error) { collection.boards = was; held.menuSaid = failedWith(error); }
  pending.delete(collection.id);
  drawBoardMenu();
}
function drawCollections(body) {
  if (!collections) { body.append(el('p', { class: 'empty', text: '…' })); return; }
  body.append(collections.length ? el('ul', { class: 'picks collection-picks' }, collections.map(one => el('li', {},
    el('label', { class: 'toggle' }, el('input', { type: 'checkbox', id: `collection-${one.id}`, checked: one.boards.includes(boardId), disabled: !changes || pending.has(one.id),
      onchange: event => collect(one, event.target.checked) }), el('bdi', { text: one.name })))))
    : el('p', { class: 'empty', text: t('noCollections') }));
  if (!changes) return;
  const name = el('input', { type: 'text', id: 'new-collection-name', dir: 'auto', maxlength: '100', placeholder: t('collectionName'), 'aria-label': t('collectionName') });
  // The new collection is made with this board in it, whatever the panel shows meanwhile; the panel then reads them again.
  const make = async () => {
    const named = name.value.replace(/\s+/g, ' ').trim();
    if (!named || making) return name.focus();
    making = true;
    held.menuSaid = '';
    try {
      const made = await api('POST', 'collections', { name: named });
      // Saved with its answer cut (#3618): the collection is the one its 201 named in its header; unnamed, this board
      // is not put in it, and the panel's read below shows it as the store holds it.
      const id = cutShort(made) ? madeOf(made) : made.id;
      if (id) await api('PUT', `collections/${id}/boards/${boardId}`);
      else held.menuSaid = t('changeCutShort');
    } catch (error) { held.menuSaid = failedWith(error); }
    making = false;
    await readCollections();
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); make(); } });
  body.append(el('div', { class: 'row make-collection' }, name, el('button', { type: 'button', id: 'make-collection', text: t('makeCollection'), onclick: make })));
}

morePanels.push({
  name: 'collections', title: 'collections', draw: drawCollections, open: readCollections,
  item: () => visiting || companyRole === 'guest' ? null : el('button', { type: 'button', id: 'menu-collections', text: t('collections'), onclick: () => { collections = null; showPanel('collections'); } }),
});
