import { api, el, failedWith, t } from './shared.js';
import { boardId } from './board.js';
import { drawBoardMenu, morePanels, showPanel } from './board-menu.js';
import { visiting } from './who.js';
import { held } from './state.js';

// Board collections (#1383, spec #1365 story 23), from the board menu: the Company's collections, this board in each or
// not, a Member who makes boards putting it in one, taking it out, or making a new one with it in. The boards page
// filters by one, and makes, renames and deletes them (../../pages.mjs). A Guest sees none.
const companyRole = document.body.dataset.role;
const changes = !visiting && companyRole !== 'viewer' && companyRole !== 'guest';
let collections = null;

async function readCollections() {
  try { collections = await api('GET', 'collections'); } catch { held.menuSaid = t('loadFailed'); }
  if (held.menuPanel === 'collections') drawBoardMenu();
}
/** This board put in a collection, or taken out. */
async function collect(collection, inIt) {
  const was = collection.boards;
  collection.boards = inIt ? [...was, boardId] : was.filter(one => one !== boardId);
  held.menuSaid = '';
  drawBoardMenu();
  try { await api(inIt ? 'PUT' : 'DELETE', `collections/${collection.id}/boards/${boardId}`); }
  catch (error) { collection.boards = was; held.menuSaid = failedWith(error); drawBoardMenu(); }
}
function drawCollections(body) {
  if (!collections) { body.append(el('p', { class: 'empty', text: '…' })); return; }
  body.append(el('p', { class: 'note', text: t('collectionsMenuSaid') }));
  body.append(collections.length ? el('ul', { class: 'picks collection-picks' }, collections.map(one => el('li', {},
    el('label', { class: 'toggle' }, el('input', { type: 'checkbox', id: `collection-${one.id}`, checked: one.boards.includes(boardId), disabled: !changes,
      onchange: event => collect(one, event.target.checked) }), el('bdi', { text: one.name })))))
    : el('p', { class: 'empty', text: t('noCollections') }));
  if (!changes) return;
  const name = el('input', { type: 'text', id: 'new-collection-name', dir: 'auto', maxlength: '100', placeholder: t('collectionName'), 'aria-label': t('collectionName') });
  const make = async () => {
    const named = name.value.replace(/\s+/g, ' ').trim();
    if (!named) return name.focus();
    try {
      const made = await api('POST', 'collections', { name: named });
      collections.push(made);
      await collect(made, true);
    } catch (error) { held.menuSaid = failedWith(error); drawBoardMenu(); }
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); make(); } });
  body.append(el('div', { class: 'row make-collection' }, name, el('button', { type: 'button', id: 'make-collection', text: t('makeCollection'), onclick: make })));
}

morePanels.push({
  name: 'collections', title: 'collections', draw: drawCollections, open: readCollections,
  item: () => visiting || companyRole === 'guest' ? null : el('button', { type: 'button', id: 'menu-collections', text: t('collections'), onclick: () => { collections = null; showPanel('collections'); } }),
});
