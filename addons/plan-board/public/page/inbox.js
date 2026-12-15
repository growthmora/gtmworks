import { api, el, failedWith, say, t } from './shared.js';
import { icon } from './plan-icons.js';
import { reading, region } from './settled.js';
import { readOrder } from './read-order.js';

// The Inbox's "More" menu and its sources (#2596, spec #2350; the Drawer's panel is drawer.js): the "More" button at the
// head of the Drawer opens a popover of three things - Email to your Drawer (the person's own address, which turns each mail
// sent to it from their own email into a card at the top of their Drawer, store/inbox.mjs), Archived cards (the Drawer's
// archived cards, each sent back by the change every Plan card has) and Add a web page - and the empty Drawer draws the
// ways to put a card in it: email and a web page, the Plan board's own. A source that nothing turns into a Drawer card
// is not drawn (Omar, 2026-12-12, #2940): Slack, Google Chat and the mobile app come back with the ticket that builds them.

/** gtmworks's Connect apps, outside the frame: the Company's apps in Settings (an app automation's link, app-automations.js). */
export const connectApps = () => new URL('../../settings?section=apps', document.baseURI).href;
/** A card's name as the Drawer shows it: a mirror's is its card's, or that its card is hidden (lists.js); the Drawer's own list uses it too. */
export const nameOf = card => card.mirrorOf ? (card.mirror?.hidden !== false ? t('mirrorHidden') : card.mirror.name) : card.name;
const panelTitles = { menu: 'inboxMoreTitle', email: 'inboxEmailMenu', archived: 'inboxArchivedMenu', web: 'inboxWebMenu' };

/** What the Drawer's panel gives: `read` draws it again, `list` is its one list's id once read. */
let drawer = null;
let box = null, button = null;
/** The panel shown ('menu', 'email', 'archived', 'web'), or null while the popover is closed. */
let mode = null;
/** What each panel last read: the address, and the archived cards; null while being read. */
let address = null, addressFailed = '', archive = null, archiveFailed = false;
let said = '';
/** The archived cards being sent back. */
const sending = new Set();
/** An address being made again. */
let renewing = false;

function close(focus = true) {
  mode = null;
  draw();
  if (focus) button.focus();
}
/** Opens the popover at a panel. @param {'menu'|'email'|'archived'|'web'} which */
function openMore(which = 'menu') {
  mode = which;
  said = '';
  if (which === 'email') readAddress();
  if (which === 'archived') readArchive();
  draw();
  (box.querySelector('[data-first]') ?? box.querySelector('button'))?.focus();
}

/**
 * The order of each panel's reads (#3082, ADR 0064): a read takes its number as it is asked, and an answer older than one
 * drawn is not drawn. The address made again (Make a new address) is the newest answer of the address: a read asked before
 * it, which may hold the old address, never replaces it; and once a read drawn first may hold the old one, it is read again.
 */
const addressReads = readOrder(), archiveReads = readOrder();
// The popover is busy while the panel it shows reads (#2890).
const readAddress = () => reading('inbox', async () => {
  const mine = addressReads.next();
  address = null;
  addressFailed = '';
  let read = null, failed = '';
  try { read = (await api('GET', 'me/inbox/email')).address; }
  catch (error) { failed = error?.reason === 'noReceiving' ? t('inboxEmailOff') : t('inboxEmailFailed'); }
  if (!addressReads.draw(mine)) return;
  address = read; addressFailed = failed;
  if (mode === 'email') draw();
});
const readArchive = () => reading('inbox', async () => {
  const mine = archiveReads.next();
  archive = null;
  archiveFailed = false;
  let read = null, failed = false;
  try { read = (await api('GET', 'me/inbox/archived')).cards; }
  catch { failed = true; }
  if (!archiveReads.draw(mine)) return;
  archive = read; archiveFailed = failed;
  if (mode === 'archived') draw();
});

/** Email to your Drawer: the address, copied or made again. */
function drawEmail(body) {
  if (addressFailed) { body.append(el('p', { class: 'note', role: 'status', text: addressFailed })); return; }
  if (!address) { body.append(el('p', { class: 'empty', text: t('inboxLoading') })); return; }
  const field = el('input', { type: 'text', id: 'inbox-email-address', readonly: true, dir: 'ltr', value: address, 'aria-describedby': 'inbox-email-said' });
  field.addEventListener('focus', () => field.select());
  body.append(el('label', { for: 'inbox-email-address', text: t('inboxEmailAddress') }), field,
    el('p', { class: 'note', id: 'inbox-email-said', text: t('inboxEmailSaid') }),
    el('div', { class: 'row' },
      el('button', { type: 'button', id: 'copy-inbox-email', text: t('inboxEmailCopy'), onclick: async () => {
        let copied = true;
        try { await navigator.clipboard.writeText(address); } catch { copied = false; }
        if (mode !== 'email') return;
        if (copied) said = t('inboxEmailCopied');
        draw();
        // No clipboard: the address is selected for the person to copy, in the field drawn now.
        if (!copied) box.querySelector('#inbox-email-address')?.select();
      } }),
      el('button', { type: 'button', id: 'renew-inbox-email', text: t('inboxEmailRenew'), onclick: async () => {
        // One renewal at a time, and the address shown is the one the last renewal made: a second click while one is on its way is ignored.
        if (renewing) return;
        renewing = true;
        let now = said;
        const mine = addressReads.next();
        // A read of the address drawn while the renewal was on its way may hold the old one: the address is read again.
        try { const made = (await api('PUT', 'me/inbox/email', { renew: true })).address; if (addressReads.drawNewest(mine)) address = made; else void readAddress(); now = t('inboxEmailRenewed'); }
        catch { now = t('inboxEmailFailed'); }
        renewing = false;
        // Drawn only while the person is still at this panel: another panel's form keeps what they typed.
        if (mode === 'email') { said = now; draw(); }
      } })));
}

/** The Drawer's archived cards, each with the button that sends it back. */
function drawArchived(body) {
  if (archiveFailed) { body.append(el('p', { class: 'note', role: 'status', text: t('inboxArchivedFailed') })); return; }
  if (!archive) { body.append(el('p', { class: 'empty', text: t('inboxLoading') })); return; }
  if (!archive.length) { body.append(el('p', { class: 'empty', id: 'inbox-archived-empty', text: t('inboxArchivedEmpty') })); return; }
  body.append(el('ul', { class: 'inbox-archived', id: 'inbox-archived', 'aria-label': t('inboxArchivedMenu') }, archive.map(card => {
    const name = nameOf(card);
    return el('li', { 'data-card': card.id },
      el('span', { class: 'inbox-archived-name', dir: 'auto', text: name }),
      el('button', { type: 'button', 'aria-label': t('inboxArchivedSendNamed', name), text: t('inboxArchivedSend'), onclick: async () => {
        // Not disabled, which would take the focus off it: a card being sent is sent once.
        if (sending.has(card.id)) return;
        sending.add(card.id);
        try { await api('PATCH', `cards/${card.id}`, { archived: false }); }
        catch (error) { sending.delete(card.id); if (mode === 'archived') { said = failedWith(error); draw(); } return; }
        // Sent back: the Drawer shows it whether or not the list of archived cards is at hand (it is read again when the panel is reopened).
        sending.delete(card.id);
        if (archive) archive = archive.filter(one => one.id !== card.id);
        say(t('inboxArchivedSent', name));
        drawer.read();
        if (mode === 'archived') { said = t('inboxArchivedSent', name); draw(); }
      } }));
  })));
}

/** Add a web page: its address, and a name if the person gives one, as a card at the top of the Drawer. */
function drawWeb(body) {
  const link = el('input', { type: 'url', id: 'inbox-web-link', name: 'link', required: true, dir: 'ltr', maxlength: '2048', autocomplete: 'off' });
  const name = el('input', { type: 'text', id: 'inbox-web-name', name: 'name', dir: 'auto', maxlength: '512', autocomplete: 'off' });
  const note = el('p', { class: 'note', role: 'status', text: said });
  const submit = el('button', { type: 'submit', class: 'primary', text: t('inboxWebAdd') });
  // No native validation: a bad address is told in the app's own words, in the person's language.
  body.append(el('form', { class: 'inbox-web', novalidate: true, onsubmit: async event => {
    event.preventDefault();
    let url;
    try { url = new URL(link.value.trim()); } catch { url = null; }
    if (!url || !/^https?:$/.test(url.protocol)) { note.textContent = t('inboxWebInvalid'); link.focus(); return; }
    const called = name.value.trim();
    submit.disabled = true;
    try {
      const list = await drawer.list();
      const made = await api('POST', `lists/${list}/cards`, { name: called || url.href, at: 'top' });
      // A name of the person's own keeps the address with the card, in its description. The card is made by now: when the
      // description fails the person is told, and the form is not left to add the card a second time.
      let described = true;
      if (called) await api('PATCH', `cards/${made.id}`, { description: url.href, opened: made.description ?? '' }).catch(error => { described = false; said = failedWith(error); });
      if (described) said = t('inboxWebAdded', called || url.href);
      say(said);
      await drawer.read();
      // Drawn again only while the person is still at this form.
      if (mode === 'web') { draw(); box.querySelector('#inbox-web-link')?.focus(); }
    } catch (error) { note.textContent = failedWith(error); submit.disabled = false; }
  } },
  el('label', { for: 'inbox-web-link', text: t('inboxWebLink') }), link,
  el('label', { for: 'inbox-web-name', text: t('inboxWebName') }), name,
  el('div', { class: 'row' }, submit), note));
}

function drawMenu(body) {
  const item = (id, iconName, key, which) => el('button', { type: 'button', class: 'inbox-more-item', id, 'data-first': which === 'email' ? '' : undefined, onclick: () => openMore(which) },
    icon(iconName), el('span', { text: t(key) }));
  body.append(el('div', { class: 'inbox-more-items' },
    item('inbox-menu-email', 'mail', 'inboxEmailMenu', 'email'),
    item('inbox-menu-archived', 'archive', 'inboxArchivedMenu', 'archived'),
    item('inbox-menu-web', 'link', 'inboxWebMenu', 'web')));
}

/** The popover drawn, or hidden. */
function draw() {
  box.hidden = mode === null;
  button.setAttribute('aria-expanded', String(mode !== null));
  if (mode === null) { box.replaceChildren(); return; }
  // A control drawn again keeps the focus in the popover, so Escape and the keyboard still reach it.
  const kept = box.contains(document.activeElement) ? document.activeElement : null;
  const keptId = kept?.id;
  const body = el('div', { class: `inbox-more-body inbox-more-${mode}` });
  ({ menu: drawMenu, email: drawEmail, archived: drawArchived, web: drawWeb }[mode])(body);
  if (said && mode !== 'web') body.append(el('p', { class: 'note', role: 'status', id: 'inbox-more-said', text: said }));
  box.setAttribute('aria-label', t(panelTitles[mode]));
  box.replaceChildren(
    el('div', { class: 'inbox-filter-head' },
      mode === 'menu' ? null : el('button', { type: 'button', class: 'pane-icon', 'aria-label': t('back'), onclick: () => { mode = 'menu'; said = ''; draw(); box.querySelector('[data-first]')?.focus(); } }, icon('chevLeft')),
      el('h3', { text: t(panelTitles[mode]) }),
      el('button', { type: 'button', class: 'pane-icon', 'aria-label': t('close'), onclick: () => close() }, icon('close'))),
    body);
  if (kept && !kept.isConnected) {
    // The same control again by its id, or else the next card's button, or the popover's back button.
    const again = (keptId && box.querySelector(`#${CSS.escape(keptId)}`)) || box.querySelector('.inbox-archived button') || box.querySelector('button');
    again?.focus();
  }
}

/**
 * The "More" button and its popover, put in the Drawer's head.
 * @param {HTMLElement} panel the Drawer's panel @param {HTMLElement} head its head, which the button joins
 * @param {{read:()=>Promise<void>,list:()=>Promise<string>}} given what the Drawer gives: read it again, and its list
 */
export function startMore(panel, head, given) {
  drawer = given;
  button = el('button', { type: 'button', class: 'pane-icon', id: 'inbox-more', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': t('inboxMore'), title: t('inboxMore') }, icon('more'));
  box = el('div', { class: 'inbox-filter inbox-more', id: 'inbox-more-box', role: 'dialog', hidden: true });
  region('inbox', () => box);
  head.append(button);
  panel.append(box);
  button.addEventListener('click', event => { event.stopPropagation(); if (mode === null) openMore('menu'); else close(false); });
  document.addEventListener('pointerdown', event => { if (mode !== null && !box.contains(event.target) && !button.contains(event.target)) close(false); });
  // Escape closes it from inside it, or from the page when a redraw left the focus there.
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && mode !== null && (box.contains(event.target) || event.target === document.body)) { event.stopPropagation(); close(); } });
}

/** The empty Drawer's ways to put a card in it, each one that works: email and a web page, which open their panel. */
export function sourcesRing() {
  const tile = (tag, attributes, iconName, key, badge) => el(tag, { class: 'inbox-source', ...attributes },
    el('span', { class: 'inbox-source-icon' }, icon(iconName, 20)), el('span', { class: 'inbox-source-name', text: t(key) }),
    badge ? el('span', { class: 'inbox-new', text: t('inboxNew') }) : null);
  return el('div', { class: 'inbox-sources' },
    el('p', { class: 'inbox-sources-lead', text: t('inboxSourcesLead') }),
    el('ul', { 'aria-label': t('inboxSources') }, [
      tile('button', { type: 'button', id: 'inbox-source-email', onclick: () => openMore('email') }, 'mail', 'inboxSourceEmail', true),
      tile('button', { type: 'button', id: 'inbox-source-web', onclick: () => openMore('web') }, 'link', 'inboxSourceWeb'),
    ].map(item => el('li', {}, item))));
}
