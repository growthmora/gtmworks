import { api, el, locale, saveSettings, say, t } from './shared.js';
import { sentenceOf } from './activity-words.js';
import { chip, datesBadge } from './front-parts.js';
import { emailPanel } from './email-notifications.js';
import { reading, region } from './settled.js';
import { readOrder } from './read-order.js';

// A person's own pages (#1395, #2362): their Profile and Visibility, their cards and their activity, read from the
// Add-on's API and drawn here, each showing only what the person may see (store/home.mjs); and their settings' Theme,
// Language and Accessibility, colour-blind friendly mode saved for them alone, the email notifications they choose, and
// the keyboard shortcuts list. Their cards' filters and sort are kept in the page's address, so a link or a reload keeps
// them. The pages are drawn in Trello's settings frame, whose sidebar collapses to the page alone.
const mine = document.getElementById('mine');
const body = document.getElementById('mine-body');
// Its cards or its activity are busy while they are read (#2890).
region('mine', () => body);
const which = mine?.dataset.page;

// ---------- the settings frame ----------
// Trello's sidebar collapses to a chevron at the page's edge; on a phone the page alone opens, the sidebar behind the
// chevron. A press says which state it opens or closes, and puts the keyboard back on the chevron.
// The skip link moves the focus to the page alone, without leaving it: its address would drop the page's query (the Search page's terms and filters).
document.querySelector('.st-skip')?.addEventListener('click', event => { event.preventDefault(); mine?.focus(); });
const shell = document.getElementById('st-app');
const collapse = document.getElementById('st-collapse');
if (shell && collapse) {
  const phone = () => matchMedia('(max-width: 749px)').matches;
  const setCollapsed = value => {
    shell.classList.toggle('is-collapsed', value);
    collapse.setAttribute('aria-expanded', String(!value));
    const label = value ? collapse.dataset.expand : collapse.dataset.collapse;
    collapse.setAttribute('aria-label', label);
    collapse.setAttribute('title', label);
  };
  if (phone()) setCollapsed(true);
  collapse.addEventListener('click', () => { setCollapsed(!shell.classList.contains('is-collapsed')); collapse.focus(); });
}
/** A Plan card's address, or a board's, under the Add-on. */
const cardHref = id => `c/${id}`, boardHref = id => `b/${id}`;
/** A board as a person sees it named: their Drawer in their own words. */
const boardName = board => board.drawer ? t('drawer') : board.name;
const failed = () => body.replaceChildren(el('p', { class: 'error', role: 'alert', text: t('loadFailed') }));

// ---------- their cards ----------
/** Each filter and the sort: its name in the address and the API, its label, and its choices, the first all of them. */
const choices = {
  sort: ['sortCards', [['', 'sortByDue'], ['board', 'sortByBoard']]],
  complete: ['filterStatus', [['', 'statusAny'], ['complete', 'statusComplete'], ['open', 'statusOpen']]],
  due: ['filterDates', [['', 'datesAny'], ['overdue', 'overdue'], ['day', 'dueNextDay'], ['week', 'dueNextWeek'], ['month', 'dueNextMonth'], ['none', 'datesNone']]],
  active: ['filterActive', [['', 'activeAny'], ['day', 'activeDay'], ['week', 'activeWeek'], ['month', 'activeMonth'], ['year', 'activeYear']]],
};
/** How many cards are shown at first, and how many more each Show more adds. */
const shownAtOnce = 50;
const asked = new URLSearchParams(location.search);
const filters = Object.fromEntries(['q', 'board', 'sort', 'complete', 'due', 'active'].map(name => [name, asked.get(name) ?? '']));
let typing = 0, shown = shownAtOnce, read = null;
// The order of the cards' reads (#3082, ADR 0064): each is asked for the filters as they are then, a new question, so an
// answer to filters changed since is never drawn.
const cardReads = readOrder();

/** One filter: a labelled choice that reads the cards again once it changes. */
function select(name, label, options) {
  return el('span', { class: 'filter' }, el('label', { for: `filter-${name}`, text: t(label) }),
    el('select', { id: `filter-${name}`, name, onchange: event => { filters[name] = event.target.value; readCards(); } },
      options.map(([value, text]) => el('option', { value, selected: filters[name] === value, text }))));
}
const readCards = () => reading('mine', async () => {
  const mine = cardReads.anew();
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  history.replaceState(null, '', `${location.pathname}${query.size ? `?${query}` : ''}`);
  let got;
  try { got = await api('GET', `me/cards${query.size ? `?${query}` : ''}`); } catch { if (!cardReads.older(mine)) failed(); return; }
  if (!cardReads.draw(mine)) return;
  read = got;
  shown = shownAtOnce;
  drawCards();
});
function drawCards() {
  const { boards, cards } = read;
  const filtering = ['q', 'board', 'complete', 'due', 'active'].some(name => filters[name]);
  // The board filter names every board the person is on cards of, and the one chosen even when it has none left.
  const boardOptions = [['', t('allBoards')], ...boards.map(board => [board.id, boardName(board)])];
  if (filters.board && !boards.some(board => board.id === filters.board)) boardOptions.push([filters.board, '…']);
  const keyword = el('input', { id: 'filter-q', type: 'search', dir: 'auto', maxlength: '200', value: filters.q, placeholder: t('keywordPlaceholder'), autocomplete: 'off',
    oninput: event => { filters.q = event.target.value; clearTimeout(typing); typing = setTimeout(readCards, 250); } });
  const form = el('form', { class: 'my-filters', role: 'search', 'aria-label': t('filterCards'), onsubmit: event => { event.preventDefault(); clearTimeout(typing); readCards(); } },
    el('span', { class: 'filter keyword' }, el('label', { for: 'filter-q', text: t('keywordLabel') }), keyword),
    select('board', 'filterBoard', boardOptions),
    ...Object.entries(choices).map(([name, [label, options]]) => select(name, label, options.map(([value, word]) => [value, t(word)]))),
    filtering && el('button', { type: 'button', id: 'filters-clear', text: t('clearFilters'),
      onclick: () => { for (const name of ['q', 'board', 'complete', 'due', 'active']) filters[name] = ''; readCards(); document.getElementById('filter-q')?.focus(); } }));
  const head = el('thead', {}, el('tr', {}, ['columnCard', 'list', 'columnBoard', 'labels', 'dueDate'].map(word => el('th', { scope: 'col', text: t(word) }))));
  const rows = cards.slice(0, shown).map(card => el('tr', { 'data-card': card.id },
    el('th', { scope: 'row' }, el('a', { class: 'my-card-name', href: cardHref(card.id), dir: 'auto', text: card.name })),
    el('td', {}, el('bdi', { text: card.list.name })),
    el('td', {}, el('a', { href: boardHref(card.board.id) }, el('bdi', { text: boardName(card.board) }))),
    el('td', {}, card.labels.length ? el('ul', { class: 'front-labels named', 'aria-label': t('labels') }, card.labels.map(label => el('li', {}, chip(label)))) : null),
    // A card with no due date offers one, set on the card itself.
    el('td', { class: 'my-card-due' }, card.due ? datesBadge({ due: card.due, complete: card.complete }) : el('a', { class: 'add-due', href: cardHref(card.id), text: t('addDueDate') }))));
  const table = cards.length
    ? el('table', { class: 'my-cards', id: 'my-cards' }, el('caption', { class: 'visually-hidden', text: t('myCards') }), head, el('tbody', {}, rows))
    : el('p', { class: 'empty', id: 'cards-empty', text: t(filtering ? 'noResults' : 'noMyCards') });
  const more = cards.length > shown ? el('button', { type: 'button', id: 'cards-more', text: t('loadMore'), onclick: () => { shown += shownAtOnce; drawCards(); document.getElementById('cards-more')?.focus(); } }) : null;
  // Kept where the person was: a filter keeps its focus, and the keyword its caret, as the cards are drawn again.
  const focused = document.activeElement?.id, caret = document.activeElement?.selectionStart;
  body.replaceChildren(form, table, more ?? '');
  const again = focused ? document.getElementById(focused) : null;
  again?.focus();
  if (again && focused === 'filter-q' && caret != null) again.setSelectionRange(caret, caret);
}

// ---------- their activity ----------
let entries = [], more = false;
// The order of the activity's reads (#3082, ADR 0064): its first page and each next page in turn, each a new question, so
// a page asked before another is never drawn after it.
const activityReads = readOrder();
const readMine = (next = false) => reading('mine', async () => {
  const mine = activityReads.anew();
  const before = next && entries.length ? entries[entries.length - 1].id : null;
  if (next) { const button = document.getElementById('activity-more'); if (button) { button.disabled = true; button.textContent = t('loadingActivity'); } }
  let got;
  try { got = await api('GET', `me/activity${before ? `?before=${before}` : ''}`); } catch { if (!activityReads.older(mine)) failed(); return; }
  if (!activityReads.draw(mine)) return;
  entries = next ? [...entries, ...got] : got;
  more = got.length === 50;
  drawMine();
  if (next) { say(t('activityUpdated')); (document.getElementById('activity-more') ?? document.querySelector('#my-activity li:last-child a'))?.focus(); }
});
const dayKey = at => { const day = new Date(at); return `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`; };
/** Today, Yesterday or the full date, as the activity's list heads each day (#2362, Trello's account page). */
function dayWord(at) {
  const day = new Date(at), now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(midnight); yesterday.setDate(midnight.getDate() - 1);
  if (day >= midnight) return t('today');
  if (day >= yesterday) return t('yesterday');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(day);
}
function drawMine() {
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  if (!entries.length) return body.replaceChildren(el('p', { class: 'empty', id: 'activity-empty', text: t('noMyActivity') }));
  // Each entry ends with where it was: its board, or the person's Drawer.
  const where = entry => entry.board.drawer ? el('a', { href: boardHref(entry.board.id), text: t('onDrawer') })
    : el('span', {}, ...t('onBoard', '\u0000').split('\u0000').flatMap((piece, index) => index ? [el('a', { href: boardHref(entry.board.id) }, el('bdi', { text: entry.board.name })), piece] : [piece]));
  // The entries are grouped under the day they happened, as Trello draws its account activity (#2362).
  const items = entries.flatMap((entry, index) => [
    index === 0 || dayKey(entry.at) !== dayKey(entries[index - 1].at)
      ? el('li', { class: 'acc-day', 'aria-hidden': 'true', text: dayWord(entry.at) }) : null,
    el('li', { 'data-kind': entry.kind },
      el('p', {}, el('span', { dir: 'auto', text: sentenceOf(entry) }), ' • ', where(entry)),
      el('time', { datetime: entry.at, text: time.format(new Date(entry.at)) }))]);
  const list = el('ol', { class: 'activity my-activity', id: 'my-activity' }, items);
  body.replaceChildren(list, more ? el('button', { type: 'button', id: 'activity-more', text: t('loadMoreActivity'), onclick: () => readMine(true) }) : '');
}

// ---------- their settings ----------
/** Colour-blind friendly mode, turned on or off from Accessibility, for the person alone (#1395, #2362). */
function startSettings() {
  const box = document.getElementById('colour-blind-setting');
  if (!box) return;
  box.addEventListener('change', () => {
    const value = box.checked;
    mine.classList.toggle('colour-blind', value);
    saveSettings({ colourBlind: value });
  });
  // Changed before this script started: saved now.
  if (box.checked !== box.defaultChecked) box.dispatchEvent(new Event('change'));
}

// ---------- their profile ----------
/**
 * The About form (#2582): the username and bio go to gtmworks's own account route, never to the Add-on's API, which holds
 * the rules and answers with the word of what is wrong. A broken username or bio is said under its field; any other
 * failure (the network, the server, a person signed out) is the profile error above Save, and the form keeps what was typed.
 */
function startProfile() {
  const form = document.getElementById('profile-form');
  if (!form) return;
  const fields = { username: form.elements.username, bio: form.elements.bio };
  const where = { usernameRequired: 'username', usernameInvalid: 'username', usernameTaken: 'username', bioTooLong: 'bio', bioInvalid: 'bio' };
  const save = document.getElementById('profile-save'), failure = document.getElementById('profile-error');
  const show = (place, word) => {
    const note = document.getElementById(`profile-${place}-error`);
    note.querySelector('span').textContent = word ? t(word) : '';
    note.hidden = !word;
    if (word) fields[place].setAttribute('aria-invalid', 'true'); else fields[place].removeAttribute('aria-invalid');
  };
  const clear = () => { show('username', ''); show('bio', ''); failure.hidden = true; failure.textContent = ''; };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clear();
    // Held while the save is out, so what the response says is the whole of what the form shows (nothing typed meanwhile is lost).
    for (const field of Object.values(fields)) field.readOnly = true;
    save.disabled = true;
    try {
      const answer = await fetch('/api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ person: form.dataset.person, username: fields.username.value, bio: fields.bio.value }) });
      const sent = await answer.json().catch(() => ({}));
      if (answer.ok) {
        fields.username.value = sent.username ?? fields.username.value;
        fields.bio.value = sent.bio ?? '';
        // What was saved is what each box holds as drawn: nothing in it is waiting to be saved (upgraded.js).
        for (const field of Object.values(fields)) field.defaultValue = field.value;
        say(t('profileSaved'));
        return;
      }
      const place = where[sent.error];
      if (place) { show(place, sent.error); fields[place].focus(); return; }
      throw new Error(String(answer.status));
    } catch {
      failure.textContent = t('profileSaveFailed');
      failure.hidden = false;
    } finally {
      for (const field of Object.values(fields)) field.readOnly = false;
      save.disabled = false;
    }
  });
}

// ---------- their account and their other accounts (#2583) ----------
/** gtmworks's own account routes: the person's email and Companies, their account's removal, and signing out. Never the Add-on's API. */
const accountRoute = '/api/account', signOutRoute = '/api/account/sign-out';
/** What gtmworks's account route says of the person ({email, companies}), or null when it cannot be read. */
async function readAccount() {
  try {
    const answer = await fetch(accountRoute, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    return answer.ok ? await answer.json() : null;
  } catch { return null; }
}
/** Opens a page of gtmworks's own (its sign-in, a Company's Plan board) in the whole window, not inside the Plan board's frame. */
const openInWindow = address => (window.top ?? window).location.assign(address);

/**
 * Account: the email gtmworks keeps for the person, and Delete account behind a confirmation. The account route removes the
 * person as a Member's removal does, in every Company; a Company they alone administer refuses it, and the dialog says
 * which, so nothing is deleted. Once it is deleted the person's sessions are ended, and gtmworks's sign-in opens.
 */
function startAccount() {
  const email = document.getElementById('account-email'), unread = document.getElementById('account-email-error');
  readAccount().then(account => {
    if (account?.email) email.textContent = account.email;
    else { email.hidden = true; unread.hidden = false; }
  });
  const dialog = document.getElementById('account-delete-dialog'), form = document.getElementById('account-delete-form');
  const confirmButton = document.getElementById('account-delete-confirm'), cancel = document.getElementById('account-delete-cancel');
  const failure = document.getElementById('account-delete-error'), opener = document.getElementById('account-delete');
  const tell = word => { failure.textContent = word; failure.hidden = !word; };
  opener.addEventListener('click', () => { tell(''); dialog.showModal(); cancel.focus(); });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => opener.focus());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    tell('');
    confirmButton.disabled = cancel.disabled = true;
    try {
      const answer = await fetch(accountRoute, { method: 'DELETE', credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const sent = await answer.json().catch(() => ({}));
      if (answer.ok) { openInWindow('/sign-in'); return; }
      if (sent.error === 'installOwner') tell(t('deleteAccountInstallOwner'));
      else tell(sent.error === 'lastOwner' && Array.isArray(sent.companies) && sent.companies.length ? t('deleteAccountLastOwner', sent.companies.join(locale.startsWith('ar') ? '، ' : ', ')) : t('deleteAccountFailed'));
    } catch {
      tell(t('deleteAccountFailed'));
    } finally {
      confirmButton.disabled = cancel.disabled = false;
    }
  });
}

/**
 * Switch accounts: the signed-in email, the Companies the person belongs to (each a link to that Company's Plan board, the
 * one they are on marked), Add another account (this browser signed out, then gtmworks's sign-in) and Log out of all
 * accounts (every session of the person ended, then the same sign-in).
 */
function startSwitch() {
  const email = document.getElementById('switch-email'), list = document.getElementById('switch-companies');
  const failure = document.getElementById('switch-error');
  readAccount().then(account => {
    if (account?.email) email.textContent = account.email;
    else { failure.textContent = t('accountEmailUnread'); failure.hidden = false; }
    const companies = account?.companies ?? [];
    if (!companies.length) { if (account) list.replaceChildren(el('li', { class: 'sw-none', text: list.dataset.none })); return; }
    list.replaceChildren(...companies.map(company => {
      const here = company.slug === list.dataset.current;
      const link = el('a', { class: 'sw-company', href: `/c/${encodeURIComponent(company.slug)}/plan`, target: '_top' });
      link.append(el('span', { class: 'sw-name', text: company.name }));
      if (here) { link.setAttribute('aria-current', 'true'); link.append(document.querySelector('#switch-me .sw-check').cloneNode(true)); }
      return el('li', {}, [link]);
    }));
  });
  const signOut = async all => {
    failure.hidden = true;
    for (const button of document.querySelectorAll('.sw-action button')) button.disabled = true;
    try {
      const answer = await fetch(signOutRoute, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ all }) });
      if (!answer.ok) throw new Error(String(answer.status));
      openInWindow('/sign-in');
    } catch {
      failure.textContent = t('switchFailed');
      failure.hidden = false;
      for (const button of document.querySelectorAll('.sw-action button')) button.disabled = false;
    }
  };
  document.getElementById('switch-add').addEventListener('click', () => signOut(false));
  document.getElementById('switch-logout-all').addEventListener('click', () => signOut(true));
}

// ---------- their applications (#2584) ----------
/** gtmworks's own routes for the person's Outside assistants: the list (GET) and one's Revoke (DELETE, by its id). Never the Add-on's API. */
const assistantsRoute = '/api/account/assistants';
/** An assistant's date as the person reads it, in their language. */
const dayOf = value => new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(value));
/** One row of Applications or of API tokens: an icon, two lines and Revoke, which asks gtmworks's route to end the assistant's grant. */
function assistantRow(assistant, usesUnread, { icon, title, said, revoke }) {
  const used = assistant.lastUsedAt ? t('appsLastUsed', dayOf(assistant.lastUsedAt)) : t(usesUnread ? 'appsUsedUnknown' : 'appsNeverUsed');
  const button = el('button', { type: 'button', class: 'st-btn', 'data-revoke': assistant.id, 'aria-label': t('appsRevokeNamed', assistant.name), text: t('appsRevoke'), onclick: revoke });
  return el('div', { class: 'help-row', 'data-assistant': assistant.id },
    el('span', { class: 'ico' }, icon?.cloneNode(true)),
    el('span', { class: 'help-text' }, el('span', {}, el('bdi', { text: title })), el('span', { class: 'help-said', text: `${said} · ${used}` })),
    button);
}
/**
 * Applications: the person's Outside assistants, each authorized by gtmworks's own consent, and the one token each holds under
 * API tokens, read from gtmworks's route. Revoke is the same call on either row: the assistant's very next call is refused, and
 * both rows leave once the list is read again. A list that cannot be read is said, never drawn as none.
 */
function startApps() {
  const list = document.getElementById('apps-list'), tokens = document.getElementById('tokens-list'), failure = document.getElementById('apps-error');
  // The icons are the sidebar's own: an assistant's row wears Applications' hexagon, its token the lock.
  const icons = { hexagon: document.querySelector('#nav-apps svg'), lock: document.querySelector('#nav-privacy svg') };
  const tell = word => { failure.textContent = word; failure.hidden = !word; };
  const none = (box, word) => box.replaceChildren(el('p', { class: 'empty', text: word }));
  async function read() {
    let sent;
    try {
      const answer = await fetch(assistantsRoute, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!answer.ok) throw new Error(String(answer.status));
      sent = await answer.json();
    } catch {
      list.replaceChildren(); tokens.replaceChildren(); tell(t('appsReadFailed')); return;
    }
    tell('');
    const assistants = Array.isArray(sent.assistants) ? sent.assistants : [];
    const revoke = assistant => async event => {
      tell('');
      for (const button of document.querySelectorAll('[data-revoke]')) button.disabled = true;
      try {
        const answer = await fetch(`${assistantsRoute}/${encodeURIComponent(assistant.id)}`, { method: 'DELETE', credentials: 'same-origin', headers: { Accept: 'application/json' } });
        if (!answer.ok) throw new Error(String(answer.status));
        say(t('appsRevoked', assistant.name));
        await read();
        document.getElementById('apps-portal')?.focus?.();
      } catch {
        tell(t('appsRevokeFailed'));
        for (const button of document.querySelectorAll('[data-revoke]')) button.disabled = false;
        event.target?.focus?.();
      }
    };
    if (!assistants.length) { none(list, list.dataset.none); none(tokens, tokens.dataset.none); return; }
    list.replaceChildren(...assistants.map(assistant => assistantRow(assistant, sent.usesUnread, {
      icon: icons.hexagon, title: assistant.name, said: t('appsGranted', dayOf(assistant.grantedAt)), revoke: revoke(assistant) })));
    tokens.replaceChildren(...assistants.map(assistant => assistantRow(assistant, sent.usesUnread, {
      icon: icons.lock, title: t('tokenOf', assistant.name), said: t('tokenKept'), revoke: revoke(assistant) })));
  }
  read();
}

// ---------- their AI Settings (#2584) ----------
/** Whether the card's AI acts are offered to the person, and the Agent their @ list offers first: each saved for them alone. */
function startAi() {
  const acts = document.getElementById('ai-acts-setting');
  const agent = document.getElementById('ai-agent-setting');
  acts?.addEventListener('change', () => { void saveSettings({ aiActs: acts.checked }); });
  agent?.addEventListener('change', () => { void saveSettings({ aiAgent: agent.value || null }); });
  // Changed before this script started: saved now.
  if (acts && acts.checked !== acts.defaultChecked) acts.dispatchEvent(new Event('change'));
  if (agent && agent.value !== ([...agent.options].find(option => option.defaultSelected)?.value ?? agent.options[0]?.value)) agent.dispatchEvent(new Event('change'));
}

if (which === 'profile') startProfile();
else if (which === 'apps') startApps();
else if (which === 'ai') startAi();
else if (which === 'account') startAccount();
else if (which === 'switch') startSwitch();
else if (which === 'search') await import('./saved-searches.js');
else if (which === 'cards') readCards();
else if (which === 'activity') readMine();
else if (which === 'settings') {
  startSettings();
  // The email notifications, as the bell's panel draws them (#1396): the same choices, read where Trello's account
  // Settings page shows them. Offered only while the install sends email, so the whole section goes when it is not.
  const place = document.getElementById('settings-email');
  if (place) void emailPanel(place, { frequency: 'settings-email-frequency', event: event => `settings-email-event-${event}`, said: 'settings-email-said', title: 'settings-email-title' }).read()
    .then(() => { const section = document.getElementById('settings-notifications'); if (section) section.hidden = !place.childElementCount; });
}
