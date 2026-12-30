import { readOrder } from './read-order.js';
import { api, canChange, el, outLink, t } from './shared.js';

// A search of the install's photo library (#1382, #1775), as a board's Background panel and a Plan card's Cover popover
// both offer it: the photos the gate finds with the install owner's key, each shown with whom it is by, as the library
// asks. A chosen photo is known by its id alone, which the gate reads from the library before the Add-on keeps it
// (contract.mjs photoHeaders). `draw` gives the section's nodes as they now are, `open` its photos once, the library's
// newest before anything is searched.
/**
 * @param {{id:string,redraw:()=>void,may?:boolean,chosen:()=>string|null,choose:(photo:any)=>void}} asked
 * `id` names the section's search box, list and photos; `redraw` draws the panel or popover again when what it shows
 * changes; `may` is whether the person may choose one, who may change the page unless said; `chosen` is the id of the photo shown now, if any; `choose` keeps the photo chosen.
 */
export function photoLibrary({ id, redraw, may = canChange, chosen, choose }) {
  const photos = { query: '', typed: '', found: [], page: 0, more: false, busy: false, failed: false };
  const photoReads = readOrder();
  const search = async (more = false) => {
    const mine = photoReads.anew();
    photos.busy = true; photos.failed = false;
    if (!more) { photos.found = []; photos.page = 0; }
    redraw();
    try {
      const read = await api('GET', `photos?q=${encodeURIComponent(photos.query)}&page=${photos.page + 1}`);
      if (!photoReads.draw(mine)) return;
      photos.found = [...photos.found, ...read.photos.filter(one => !photos.found.some(known => known.id === one.id))];
      photos.page += 1; photos.more = read.more;
    } catch { if (!photoReads.older(mine)) photos.failed = true; }
    finally { if (!photoReads.older(mine)) { photos.busy = false; redraw(); } }
  };
  const open = () => { if (may && !photos.page && !photos.busy) search(); };
  const draw = () => {
    // What is typed and not yet searched stays when the section is drawn again; the card's popover and the board's menu
    // give the search back its focus and caret.
    const field = el('input', { type: 'search', id: `${id}-search`, value: photos.typed, placeholder: t('searchPhotos'), 'aria-label': t('searchPhotos'), dir: 'auto',
      oninput: () => { photos.typed = field.value; } });
    const form = el('form', { class: 'photo-search', role: 'search', onsubmit: event => { event.preventDefault(); photos.query = photos.typed = field.value; search(); } },
      field, el('button', { type: 'submit', id: `${id}-search-button`, 'data-focus': `${id}-search-button`, text: t('search') }));
    const grid = el('ul', { class: 'photos', id: `${id}-results`, 'aria-label': t('photos') }, photos.found.map(photo => el('li', { class: 'photo' },
      el('button', { type: 'button', role: 'radio', 'aria-checked': String(photo.id === chosen()), id: `${id}-${photo.id}`, 'data-focus': `${id}-${photo.id}`,
        'aria-label': t('usePhotoBy', photo.by), onclick: () => choose(photo) },
        el('img', { src: photo.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })),
      el('p', { class: 'photo-by' }, el('bdi', {}, outLink(photo.byLink, photo.by))))));
    return [
      el('p', { class: 'field-name', text: t('photos') }), form,
      photos.busy && !photos.found.length ? el('p', { class: 'empty', text: t('photosSearching') }) : null,
      photos.failed ? el('p', { class: 'empty', role: 'status', text: t('photosFailed') }) : null,
      photos.page && !photos.found.length && !photos.busy && !photos.failed ? el('p', { class: 'empty', text: t('noPhotos') }) : null,
      photos.found.length ? grid : null,
      photos.found.length ? el('p', { class: 'photo-credit', text: t('photosFrom') }) : null,
      photos.more ? el('button', { type: 'button', class: 'wide', id: `${id}-more`, 'data-focus': `${id}-more`, disabled: photos.busy, text: t('morePhotos'), onclick: () => search(true) }) : null,
    ].filter(Boolean);
  };
  return { draw, open };
}
