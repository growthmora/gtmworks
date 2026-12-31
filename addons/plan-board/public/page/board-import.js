import { readOrder } from './read-order.js';
import { api, cutShort, el, locale, madeOf, say, t, tn } from './shared.js';
import { calledApart } from './faces.js';
import { roleWord } from './activity-words.js';
import './workspace.js';

// Bringing a board in from another product's export (#1398, spec #1365 stories 99 to 101), for a Company Administrator:
// the export chosen and read, each of its people matched to a person of the Company, a Guest to invite or a name only
// before anything is written, the board imported, its attachments' files brought in one by one with the key and token
// typed here (sent with each file's request to gtmworks's gate, which alone reads them; this page forgets them once the
// files are in), and the report of what came in and what did not. The board's address keeps the report: `?board=<id>`.
const root = document.getElementById('import-body');
const largestExport = 32 * 1024 * 1024;
/** The part of a board each of the report's rows counts, by its name, and the words of each. */
const partWords = { people: 'importPartPeople', lists: 'importPartLists', cards: 'importPartCards', labels: 'importPartLabels', checklists: 'importPartChecklists',
  items: 'importPartItems', comments: 'importPartComments', attachments: 'importPartAttachments', files: 'importPartFiles', fields: 'importPartFields',
  values: 'importPartValues', votes: 'importPartVotes', board: 'importPartBoard', history: 'importPartHistory' };
const capital = word => `${word[0].toUpperCase()}${word.slice(1)}`;
const refusals = { matchMissing: 'importMatchMissing', emailInvalid: 'importEmailInvalid', personInCompany: 'importPersonInCompany', exportInvalid: 'importInvalid',
  tooLarge: 'importTooLarge', importKeyInvalid: 'importKeyInvalid', importHostNotAllowed: 'importKeyNotAllowed' };
/** A refusal's words, or `otherwise` when the answer said nothing (lost, or not a refusal). */
const refused = (error, otherwise) => refusals[error?.reason] ? t(refusals[error.reason]) : otherwise;
const alert = text => el('p', { class: 'error', role: 'alert', text });

/** The first step: the export chosen and read, nothing written. */
function chooseFile() {
  const file = el('input', { id: 'import-file', type: 'file', accept: 'application/json,.json', required: true });
  const said = el('div', { id: 'import-said' });
  const form = el('form', { class: 'import-choose', onsubmit: async event => {
    event.preventDefault();
    const chosen = file.files?.[0];
    if (!chosen) return;
    if (chosen.size > largestExport) { said.replaceChildren(alert(t('importTooLarge'))); return; }
    say(t('importReading'));
    let exported;
    try { exported = JSON.parse(await chosen.text()); } catch { said.replaceChildren(alert(t('importInvalid'))); say(''); return; }
    try {
      const preview = await api('POST', 'imports/preview', exported);
      say('');
      matching(exported, preview);
    } catch (error) { said.replaceChildren(alert(refused(error, t('loadFailed')))); say(''); }
  } }, el('label', { for: 'import-file', text: t('importFile') }), file, el('button', { type: 'submit', text: t('importRead') }));
  root.replaceChildren(form, said);
}

/**
 * The person of the Company matched to one of the export's people at first: the one with the same name, or none. Of two
 * with that name, the one with the same username too, or none: the Administrator chooses, no one is guessed for them.
 */
const sameName = (person, company) => {
  const named = company.filter(one => one.name.trim().toLocaleLowerCase() === person.name.trim().toLocaleLowerCase());
  return named.length > 1 ? named.find(one => one.username && one.username === person.username?.toLowerCase()) : named[0];
};

/** The second step: each of the export's people matched, the key and token, the new board's name, and Import. */
function matching(exported, preview) {
  const rows = preview.people.map(person => {
    const found = sameName(person, preview.company);
    const choice = el('select', { id: `match-${person.id}`, 'aria-label': t('importMatchLabel', person.name), 'data-person': person.id },
      el('optgroup', { label: t('importMatchPeople') }, preview.company.map(one => el('option', { value: `person:${one.id}`, selected: found?.id === one.id, text: calledApart(one) }))),
      el('option', { value: 'guest', text: t('importMatchGuest') }),
      el('option', { value: 'name', selected: !found, text: t('importMatchName') }));
    const email = el('input', { id: `guest-${person.id}`, type: 'email', dir: 'ltr', maxlength: '120', autocomplete: 'off', disabled: true });
    const role = el('select', { id: `guest-role-${person.id}` }, ['member', 'observer'].map(one => el('option', { value: one, selected: (person.role === 'observer') === (one === 'observer'), text: roleWord(one) })));
    const guest = el('div', { class: 'import-guest', hidden: true },
      el('label', { for: `guest-${person.id}`, text: t('importGuestEmail', person.name) }), email,
      el('label', { for: `guest-role-${person.id}`, text: t('importGuestRole', person.name) }), role);
    // The email is asked, and sent, only of someone invited as a Guest.
    choice.addEventListener('change', () => { guest.hidden = choice.value !== 'guest'; email.disabled = guest.hidden; email.required = !guest.hidden; });
    const match = () => choice.value === 'guest' ? { guest: email.value.trim(), role: role.value } : choice.value === 'name' ? { name: true } : { person: choice.value.slice(7) };
    return { person, match, item: el('li', { class: 'import-person', 'data-person': person.id },
      el('p', {}, el('bdi', { class: 'who', text: person.name }), person.username ? [' ', el('span', { class: 'note', dir: 'ltr', text: `@${person.username}` })] : null),
      el('p', { class: 'note', text: person.role ? t('importPersonRole', roleWord(person.role)) : t('importNotOnBoard') }), choice, guest) };
  });
  const name = el('input', { id: 'import-name', type: 'text', dir: 'auto', maxlength: '200', required: true, value: preview.name, autocomplete: 'off' });
  const key = el('input', { id: 'import-key', type: 'password', dir: 'ltr', autocomplete: 'off', spellcheck: 'false' });
  const token = el('input', { id: 'import-token', type: 'password', dir: 'ltr', autocomplete: 'off', spellcheck: 'false' });
  const said = el('div', { id: 'import-said' });
  const button = el('button', { type: 'submit', text: t('importStart') });
  const form = el('form', { class: 'import-match', onsubmit: async event => {
    event.preventDefault();
    if (Boolean(key.value.trim()) !== Boolean(token.value.trim())) { said.replaceChildren(alert(t('importKeyBoth'))); return; }
    const matches = Object.fromEntries(rows.map(row => [row.person.id, row.match()]));
    button.disabled = true;
    say(t('importWriting'));
    try {
      let done = await api('POST', 'imports', { exported, matches, name: name.value });
      // Saved with its answer cut (#3618): the board is the one its 201 named in its header, and its report is read by
      // it; the Guests' links were in the answer alone. Unnamed, the form says to look for it before trying again.
      const cut = cutShort(done);
      if (cut) {
        const board = madeOf(done);
        if (!board) { said.replaceChildren(alert(t('importFailed', name.value.trim() || preview.name))); say(''); button.disabled = false; return; }
        done = { board, guests: [] };
      }
      history.replaceState(null, '', `${location.pathname}?board=${done.board}`);
      const credential = { key: key.value.trim(), token: token.value.trim() };
      key.value = ''; token.value = '';
      await report(done.board, done.guests, credential);
      if (cut && Object.values(matches).some(match => 'guest' in match)) root.prepend(alert(t('importGuestLinksLost')));
    } catch (error) { said.replaceChildren(alert(refused(error, t('importFailed', name.value.trim() || preview.name)))); say(''); button.disabled = false; }
  } },
  el('p', { class: 'note', text: t('importFound', preview.name, ...[['countLists', 'lists'], ['countCards', 'cards'], ['countComments', 'comments'], ['countAttachments', 'attachments']].map(([name, part]) => tn(preview.counts[part].in, name, String(preview.counts[part].in)))) }),
  el('section', { 'aria-labelledby': 'import-people-title' }, el('h2', { id: 'import-people-title', text: t('importPeopleTitle') }),
    el('p', { class: 'note', text: t('importPeopleSaid') }), el('ul', { class: 'import-people', id: 'import-people' }, rows.map(row => row.item))),
  keyFields(key, token, preview.host, preview.keys),
  el('label', { for: 'import-name', text: t('importName') }), name, button);
  root.replaceChildren(form, said);
}

/**
 * Where the key and token are typed, what they are for, and the host they are sent to; switched off, with why, when the
 * install does not let a key go to that host (PLAN_BOARD_IMPORT_HOSTS), the files then coming in as links.
 */
const keyFields = (key, token, host, keys) => { key.disabled = !keys; token.disabled = !keys; return el('section', { class: 'import-key', 'aria-labelledby': 'import-key-title' },
  el('h2', { id: 'import-key-title', text: t('importKeyTitle') }), el('p', { class: 'note', text: t('importKeySaid') }),
  host ? el('p', { class: 'note', id: 'import-key-host' }, ...t('importKeyTo', '\u0000').split('\u0000').flatMap((part, at) => at ? [el('bdi', { dir: 'ltr', text: host }), part] : [part])) : null,
  keys ? null : el('p', { class: 'note', id: 'import-key-off', text: t('importKeyNotAllowed') }),
  el('label', { for: 'import-key', text: t('importKey') }), key, el('label', { for: 'import-token', text: t('importToken') }), token); };

/**
 * The board's attachment files brought in, one at a time, with the key and token: each through the gate, which fetches
 * and stores it. The key and token are dropped once it is done, whatever came of it. @returns the report after the last
 */
async function bringFiles(board, files, credential, progress) {
  let last = null;
  for (const [index, file] of files.entries()) {
    progress.textContent = t('importFiles', String(index + 1), String(files.length));
    try {
      last = await api('POST', `imports/${board}/files/${file.id}`, undefined, false, { 'X-Plan-Board-Import-Key': credential.key, 'X-Plan-Board-Import-Token': credential.token });
    } catch (error) {
      if (error.reason === 'importKeyInvalid' || error.reason === 'importHostNotAllowed') { progress.replaceChildren(alert(refused(error, ''))); credential.key = ''; credential.token = ''; return last; }
    }
  }
  progress.textContent = '';
  credential.key = ''; credential.token = '';
  return last;
}

const reportReads = readOrder();
/** The report as it is now, the newest asked. */
const readReport = async board => { const taken = await reportReads.take(() => api('GET', `imports/${board}`)); if (!taken) throw new Error('read again meanwhile'); return taken.answer; };
/** The last step: the board's files brought in when a key was given, then its report, read again as it is now. */
async function report(board, guests = [], credential = null) {
  const progress = el('p', { class: 'note', id: 'import-progress', role: 'status' });
  root.replaceChildren(progress);
  let read;
  try {
    read = await readReport(board);
    if (credential?.key && read.files.length) {
      await bringFiles(board, read.files, credential, progress);
      read = await readReport(board);
    }
  } catch {
    // The board is in: its Guests' links, shown once, stay on the page with a way to read its report again.
    if (credential) { credential.key = ''; credential.token = ''; }
    root.replaceChildren(alert(t('importReportFailed')), ...guestLinks(guests),
      el('button', { type: 'button', id: 'import-retry', text: t('importRetry'), onclick: () => report(board, guests) }));
    return;
  }
  say(t('importDone'));
  draw(read, guests);
}

/** The Guests' links the import made, each to be copied: shown once, kept nowhere. */
const guestLinks = guests => guests.length ? [el('section', { 'aria-labelledby': 'import-guests-title' }, el('h2', { id: 'import-guests-title', text: t('importGuestLinks') }),
  el('p', { class: 'note', text: t('importGuestLinkSaid') }),
  el('ul', { class: 'import-guests', id: 'import-guests' }, guests.map(one => el('li', {}, el('p', { text: t('importGuestFor', `⁨${one.email}⁩`, roleWord(one.role)) }),
    el('input', { type: 'text', readonly: true, dir: 'ltr', class: 'import-guest-link', value: new URL(one.link, location.origin).href, 'aria-label': t('importGuestFor', one.email, roleWord(one.role)) })))))] : [];

/** The report drawn: counts in and out of each part, the Guests' links (once), what did not come in and what changed. */
function draw(read, guests) {
  const summary = read.report;
  const counted = Object.entries(summary.counts).filter(([, count]) => count.in || count.out);
  const why = note => tn(note.why === 'history' ? note.name : 0, `importWhy${capital(note.why)}`, note.why === 'fileFailed' ? t(`importFail${capital(note.detail ?? 'unavailable')}`) : note.name);
  const noteItem = note => el('li', {}, ['history', 'exportLimit'].includes(note.why) ? el('span', { text: why(note) })
    : el('span', {}, el('bdi', { text: note.name }), ` — ${t(partWords[note.part] ?? 'importPartBoard')}: ${why(note)}`));
  const listOf = (id, title, notes, empty) => el('section', { 'aria-labelledby': id }, el('h2', { id, text: t(title) }),
    notes.length ? el('ul', { class: 'import-notes', id: `${id}-list` }, notes.map(noteItem)) : el('p', { class: 'note', text: t(empty) }));
  const keyAgain = el('input', { id: 'import-key', type: 'password', dir: 'ltr', autocomplete: 'off', spellcheck: 'false' });
  const tokenAgain = el('input', { id: 'import-token', type: 'password', dir: 'ltr', autocomplete: 'off', spellcheck: 'false' });
  // Files still to come in, when no key was given or some failed for want of one: brought in from here.
  const waiting = read.files.length ? el('form', { class: 'import-waiting', onsubmit: async event => {
    event.preventDefault();
    if (!keyAgain.value.trim() || !tokenAgain.value.trim()) return;
    const credential = { key: keyAgain.value.trim(), token: tokenAgain.value.trim() };
    keyAgain.value = ''; tokenAgain.value = '';
    await report(read.board, guests, credential);
  } }, el('p', { class: 'note', text: tn(read.files.length, 'importWaiting', String(read.files.length)) }),
    el('ul', { class: 'import-notes', id: 'import-waiting-list' }, read.files.map(file => el('li', { 'data-attachment': file.id }, el('bdi', { text: file.name }),
      file.failed ? ` — ${t(`importFail${capital(file.failed)}`)}` : null))),
    keyFields(keyAgain, tokenAgain, read.host, read.keys), read.keys ? el('button', { type: 'submit', text: t('importBringFiles') }) : null) : null;
  // A part that has nothing to show is null, and append would write it as the word.
  root.append(...[
    el('h2', { id: 'import-report-title', text: t('importReportTitle') }),
    el('p', { class: 'note', text: t('importReportOf', summary.from, read.madeBy ?? '…', new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(read.madeAt))) }),
    el('table', { class: 'import-counts', id: 'import-counts', 'aria-labelledby': 'import-report-title' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: t('importPart') }), el('th', { scope: 'col', text: t('importIn') }), el('th', { scope: 'col', text: t('importOut') }))),
      el('tbody', {}, counted.map(([part, count]) => el('tr', { 'data-part': part }, el('th', { scope: 'row', text: t(partWords[part]) }),
        el('td', { text: String(count.in) }), el('td', { text: String(count.out) }))))),
    ...guestLinks(guests),
    waiting,
    listOf('import-missed-title', 'importMissedTitle', summary.missed, 'importNothingMissed'),
    summary.changed.length ? listOf('import-changed-title', 'importChangedTitle', summary.changed, 'importNothingMissed') : null,
    el('a', { class: 'button', id: 'import-open', href: `b/${read.board}`, text: t('importOpenBoard') })].filter(part => part !== null));
}

const asked = new URLSearchParams(location.search).get('board');
if (root) {
  if (asked) report(asked).catch(() => root.replaceChildren(alert(t('loadFailed'))));
  else chooseFile();
}
