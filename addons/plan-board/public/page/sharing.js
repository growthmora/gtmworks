import { readOrder } from './read-order.js';
import { addressInApp, api, boardPage, cutShort, el, notice, t } from './shared.js';
import { afterBoardRead, boardId, refresh } from './board.js';
import { agentFace, calledApart, initials, withPhoto } from './faces.js';
import { isAdmin, me, visiting } from './who.js';
import { drawBoardMenu, drawNextStep } from './board-menu.js';
import { held } from './state.js';
import { managingOf } from './managing.js';
import { roleWord, visibilityWord } from './activity-words.js';

/** When this area starts among the board page's: its buttons go among the board's tools before the menu's (../../areas.mjs pageAreas). */
export const starts = { when: 'board' };

// Who is on the board, and who sees it (#1370, #1371, #1701): its visibility, Share, and asking to join it.
export const tools = document.getElementById('board-tools');
export const refusal = error => t(['lastAdmin', 'alreadyMember', 'noSuchPerson', 'viewerObserverOnly', 'adminOnly', 'boardClosed', 'notClosed', 'guestNotAdmin', 'personInCompany', 'emailInvalid', 'agentNotAdmin', 'noSuchAgent', 'managesMembersOnly'].includes(error?.reason) ? error.reason : 'saveFailed');
// What the board's visibility is as the server last said it; one change is sent at a time, the menu offering no other
// choice until it is answered, and a refused one goes back to what the server said.
// A members read that set out before a change was answered does not draw the visibility it read: a change starts a
// new turn when it is sent and another when it is answered (visibilityTurn).
Object.assign(held, { visibility: boardPage.dataset.visibility, savingVisibility: false, visibilityTurn: 0 });
/** The Share dialog's read: members, the asker's standing, and for an Admin the link and the requests. */
export let people = null, shareOpen = false, visibilityOpen = false, found = [], foundFor = '', typed = '', inviteRole = 'member', tab = 'members', shareSaid = '';
// A Guest from outside the Company (#1371): the email of nobody in the Company the Admin may invite as a Guest, and the
// Guest link once made, shown until the dialog closes; its address is answered once and kept nowhere.
let guestOffer = null, guestLink = null;
// An email inside a sentence keeps its own direction (left to right in an Arabic sentence).
const isolated = text => `\u2068${text}\u2069`;
/** Trello's link mark beside "Share this board with a link": our own 16 px chain. */
const linkIcon = () => {
  const drawn = document.createElement('span');
  drawn.className = 'share-link-icon';
  drawn.setAttribute('aria-hidden', 'true');
  drawn.innerHTML = '<svg viewBox="0 0 20 20" width="16" height="16" focusable="false"><path d="M8.2 11.8a3.5 3.5 0 0 0 5 0l2-2a3.5 3.5 0 1 0-5-5l-1 1M11.8 8.2a3.5 3.5 0 0 0-5 0l-2 2a3.5 3.5 0 1 0 5 5l1-1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  return drawn;
};

const visibilityButton = el('button', { type: 'button', class: 'visibility-button', id: 'visibility-button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'visibility-menu',
  onclick: () => { visibilityOpen = !visibilityOpen; drawVisibility(); if (visibilityOpen) document.querySelector('#visibility-menu button')?.focus(); } });
const visibilityMenu = el('div', { class: 'visibility-menu', id: 'visibility-menu', role: 'menu', 'aria-label': t('visibility'), hidden: true });
const visibilityText = el('span', { class: 'visibility-text', id: 'visibility-text' });
export function drawVisibility() {
  visibilityButton.textContent = t('visibilityIs', visibilityWord(held.visibility));
  visibilityText.textContent = t('visibilityIs', visibilityWord(held.visibility));
  visibilityButton.setAttribute('aria-expanded', String(visibilityOpen));
  visibilityButton.setAttribute('aria-busy', String(held.savingVisibility));
  visibilityMenu.hidden = !visibilityOpen;
  if (!visibilityOpen) return;
  visibilityMenu.replaceChildren(...['private', 'company', 'public'].map(one => el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(one === held.visibility), 'data-visibility': one,
    disabled: held.savingVisibility, onclick: () => changeVisibility(one) }, el('strong', { text: visibilityWord(one) }), el('span', { text: t(`visibility${one[0].toUpperCase()}${one.slice(1)}Said`) }))));
}
export async function changeVisibility(one) {
  if (held.savingVisibility) return;
  visibilityOpen = false;
  const was = held.visibility;
  held.visibility = one;
  held.savingVisibility = one !== was;
  if (held.savingVisibility) held.visibilityTurn++;
  drawVisibility();
  visibilityButton.focus();
  if (one === was) return;
  try { held.visibility = (await api('PATCH', `boards/${boardId}`, { visibility: one })).visibility ?? one; }
  catch (error) { held.visibility = was; notice(refusal(error)); }
  finally { held.savingVisibility = false; held.visibilityTurn++; drawVisibility(); }
}

const shareButton = el('button', { type: 'button', class: 'share-button primary', id: 'share-button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'share', text: t('share'),
  onclick: () => { if (shareOpen) closeShare(); else openShare(); } });
const share = el('div', { class: 'share', id: 'share', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'share-title', hidden: true });
// Trello's dialog sits on a blanket over the board; a press on it closes the dialog.
const blanket = el('div', { class: 'share-blanket', hidden: true }, share);
const head = boardPage.querySelector('.board-head');
export const askButton = el('button', { type: 'button', class: 'ask-button', id: 'ask-button', text: t('askToJoin'), onclick: () => askToJoin() });

/** The people, read after each change of them, for each redraw that shows them, and as the socket says: the newest read asked stands. */
const peopleReads = readOrder(), foundReads = readOrder();
export const readPeople = (turn = held.visibilityTurn) => peopleReads.take(() => api('GET', `boards/${boardId}/members`)).then(taken => { if (!taken) return; const read = people = taken.answer; if (!held.savingVisibility && turn === held.visibilityTurn) held.visibility = read.visibility; drawVisibility(); drawShare(); drawAsk(); if (held.menuPanel === 'about') drawBoardMenu(); }, () => notice(t('loadFailed')));
function drawAsk() {
  if (me.member || !people) return;
  askButton.disabled = people.you.asked;
  askButton.textContent = t(people.you.asked ? 'askedToJoin' : 'askToJoin');
  drawNextStep();
}
async function askToJoin() {
  askButton.disabled = true;
  try { await api('POST', `boards/${boardId}/requests`); askButton.textContent = t('askedToJoin'); if (people) { people.you.asked = true; drawAsk(); } }
  catch (error) { askButton.disabled = false; notice(refusal(error)); }
}
/** Share, at the name to invite; or, with `requests`, at the requests to join (#5189). */
function openShare(requests = false) {
  if (requests) tab = 'requests';
  shareOpen = true;
  head.classList.add('share-open');
  shareButton.setAttribute('aria-expanded', 'true');
  blanket.hidden = false;
  share.hidden = false;
  drawShare();
  // The dialog has the focus from the moment it is drawn, before the members are read (#2460).
  share.querySelector('#share-title')?.focus();
  readPeople().then(() => share.querySelector(requests ? '#tab-requests' : '#invite-who')?.focus());
}
// Where the focus goes back to when Share closes, if not its button: the open card's comment it was opened from (#2940).
let returnTo = null;
/**
 * The Share dialog, opened from the board menu's own row (#2354), or from the @ list of an open card's comment (#2940),
 * which `from` names: Share then sits over the card, and gives the focus back to the comment once closed.
 * @param {HTMLElement} [from]
 */
export function showShare(from) {
  if (visiting || shareOpen) return;
  returnTo = from ?? null;
  blanket.classList.toggle('over-card', Boolean(from));
  // Over the open card, Share is not part of the board the card makes inert (card.js boardInert).
  if (from) blanket.inert = false;
  openShare();
}
function closeShare() {
  shareOpen = false; head.classList.remove('share-open'); shareButton.setAttribute('aria-expanded', 'false'); blanket.hidden = true; share.hidden = true;
  shareSaid = ''; guestOffer = null; guestLink = null;
  if (blanket.classList.contains('over-card')) { blanket.classList.remove('over-card'); blanket.inert = returnTo?.isConnected ?? false; }
  (returnTo?.isConnected ? returnTo : shareButton).focus();
  returnTo = null;
}
/** A role picker: Admin, Member and Observer, only Observer for a Viewer of the Company, never Admin for a Guest. */
const rolePicker = (attributes, chosen, companyRole, roles = ['admin', 'member', 'observer']) => {
  // A Guest (#1371) and an Agent (#3421) are a Member or an Observer, never an Admin.
  const offered = companyRole === 'viewer' ? ['observer'] : companyRole === 'guest' || companyRole === 'agent' ? roles.filter(one => one !== 'admin') : roles;
  return el('select', attributes, offered.map(one => el('option', { value: one, selected: one === chosen, text: roleWord(one) })));
};
/** A change from the dialog: the API asked, the people read again, and a refusal said in the dialog. */
async function shareWrite(method, path, body) {
  shareSaid = '';
  try { const made = await api(method, path, body); await readPeople(); return made; }
  catch (error) { shareSaid = refusal(error); drawShare(); return null; }
}
function drawShare() {
  if (!shareOpen) return;
  const focused = document.activeElement?.id;
  const parts = [el('div', { class: 'share-head' }, el('h2', { id: 'share-title', tabindex: '-1', text: t('shareTitle') }),
    el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: closeShare }))];
  // An Admin, or a Member when the board lets its Members add members (#1381), who adds no Admin.
  const adds = isAdmin || Boolean(people?.you.mayAdd);
  if (adds) {
    // Inviting a person of the Company, by their name or email, with a role. A Guest is shown nobody of the Company and adds by
    // an email alone (#4452), so theirs asks for one, searches for nobody and never says that nobody matches.
    const byEmail = document.body.dataset.role === 'guest', asks = t(byEmail ? 'emailAlone' : 'nameOrEmail');
    const who = el('input', { type: 'text', id: 'invite-who', dir: 'auto', autocomplete: 'off', value: typed, placeholder: asks, 'aria-label': asks, ...byEmail ? {} : { 'aria-controls': 'invite-found' } });
    let chosen = found.length === 1 && found[0].picked ? found[0] : null;
    // The role chosen for the invitation stays chosen as the dialog is drawn again; a Viewer of the Company is offered Observer alone.
    const picker = rolePicker({ id: 'invite-role', 'aria-label': t('role') }, isAdmin || inviteRole !== 'admin' ? inviteRole : 'member', chosen?.companyRole, isAdmin ? undefined : ['member', 'observer']);
    picker.addEventListener('change', () => { inviteRole = picker.value; });
    // The people found for what is typed, drawn in the dialog as it stands when they come (it may have been drawn
    // again meanwhile); "no one" only once the search for exactly this text has answered.
    who.addEventListener('input', async () => {
      typed = who.value;
      // A person picked from the list is no longer the one meant once the text changes.
      if (chosen) { chosen = null; found = []; drawFound(); }
      if (byEmail) return;
      const said = typed;
      const taken = await foundReads.take(async () => said.trim() ? await api('GET', `boards/${boardId}/people?q=${encodeURIComponent(said)}`).catch(() => []) : [], { anew: true });
      if (!taken) return;
      found = taken.answer;
      foundFor = said;
      drawFound();
    });
    const list = el('ul', { class: 'found', id: 'invite-found', role: 'listbox', 'aria-label': t('nameOrEmail') });
    const drawFound = (shown = share.querySelector('#invite-found') ?? list) => {
      shown.replaceChildren(...found.filter(one => !one.picked).map(one => el('li', {}, el('button', { type: 'button', role: 'option', 'data-person': one.id,
        onclick: () => { found = [{ ...one, picked: true }]; typed = calledApart(one); drawShare(); document.getElementById('invite-role')?.focus(); } },
      one.agent ? agentFace(one) : null, el('bdi', { text: calledApart(one) }), one.companyRole === 'viewer' ? el('span', { class: 'note', text: t('viewerObserverOnly') }) : one.companyRole === 'guest' ? el('span', { class: 'note', text: ` · ${t('guest')}` })
        : one.agent ? el('span', { class: 'note', text: ` · ${t('memberAgent')}` }) : null))));
      if (typed.trim() && foundFor === typed && !found.length) shown.replaceChildren(el('li', { class: 'empty', text: t('noOneFound') }));
      // The store offers at most 100 people and 100 Agents (`mostInvited`, store/members.mjs).
      const agents = found.filter(one => one.agent).length;
      if (Math.max(agents, found.length - agents) >= 100) shown.append(el('li', { class: 'empty', text: t('foundFirst') }));
    };
    drawFound(list);
    const invite = el('form', { class: 'invite', onsubmit: async event => {
      event.preventDefault();
      // An Agent picked is added as itself (#3421).
      const one = chosen ?? (foundFor === typed && found.length === 1 ? found[0] : null);
      const target = one && !(typed.includes('@') && !chosen) ? one.agent ? { agent: one.id } : { person: one.id } : typed.includes('@') ? { email: typed.trim() } : null;
      if (!target) { shareSaid = t(byEmail ? 'emailInvalid' : 'noSuchPerson'); drawShare(); return; }
      guestOffer = null; guestLink = null;
      shareSaid = '';
      try {
        await api('POST', `boards/${boardId}/members`, { ...target, role: picker.value });
        await readPeople();
        // The person added is one a comment mentions: the board is read again for them, as the socket brings this
        // page's own change as already on it.
        refresh();
        typed = ''; found = []; inviteRole = 'member'; drawShare(); document.getElementById('invite-who')?.focus();
      } catch (error) {
        // An email of nobody in the Company: the Admin is offered to invite them as a Guest (#1371).
        if (error?.reason === 'noSuchPerson' && target.email && isAdmin) { guestOffer = { email: target.email }; if (inviteRole === 'admin') inviteRole = 'member'; drawShare(); document.getElementById('guest-role')?.focus(); return; }
        shareSaid = refusal(error); drawShare();
      }
    } }, el('div', { class: 'row' }, who, picker, el('button', { type: 'submit', class: 'primary', id: 'invite-button', text: t('invite') })), list);
    parts.push(invite);
  }
  if (isAdmin) {
    // Inviting a Guest from outside the Company is an Admin's (#1371).
    if (guestOffer) {
      const guestRole = rolePicker({ id: 'guest-role', 'aria-label': t('guestRole', isolated(guestOffer.email)) }, inviteRole, 'guest');
      guestRole.addEventListener('change', () => { inviteRole = guestRole.value; });
      parts.push(el('section', { class: 'guest-offer', id: 'guest-offer', 'aria-labelledby': 'guest-offer-said' },
        el('p', { id: 'guest-offer-said', text: t('guestOffer', isolated(guestOffer.email)) }),
        el('div', { class: 'row' }, guestRole, el('button', { type: 'button', class: 'primary', id: 'invite-guest', text: t('inviteAsGuest'), onclick: async () => {
          shareSaid = '';
          try {
            const made = await api('POST', `boards/${boardId}/guests`, { email: guestOffer.email, role: guestRole.value });
            // Saved with its answer cut (#3618): the Guest is invited, and their link, answered once and kept nowhere, is
            // lost. The dialog says so, keeps the offer to invite them again for a new one, and reads the board's people.
            if (cutShort(made)) { shareSaid = t('guestLinkLost', isolated(guestOffer.email)); await readPeople(); drawShare(); return; }
            guestLink = { email: made.email, address: new URL(made.link, location.origin).href };
            guestOffer = null; typed = ''; found = []; inviteRole = 'member';
            drawShare(); document.getElementById('guest-link-address')?.select();
          } catch (error) { shareSaid = refusal(error); drawShare(); }
        } }), el('button', { type: 'button', id: 'cancel-guest', text: t('cancel'), onclick: () => { guestOffer = null; drawShare(); document.getElementById('invite-who')?.focus(); } }))));
    }
    if (guestLink) {
      const address = guestLink.address;
      parts.push(el('section', { class: 'guest-link', id: 'guest-link', 'aria-labelledby': 'guest-link-said' },
        el('p', { id: 'guest-link-said', text: t('guestLinkSaid', isolated(guestLink.email)) }),
        el('div', { class: 'row' }, el('input', { type: 'text', id: 'guest-link-address', readonly: true, dir: 'ltr', value: address, 'aria-label': t('guestLink', isolated(guestLink.email)) }),
          el('button', { type: 'button', id: 'copy-guest-link', text: t('copyLink'), onclick: async () => { const copied = await navigator.clipboard.writeText(address).then(() => true, () => false); if (copied) shareSaid = t('linkCopied'); drawShare(); if (!copied) document.getElementById('guest-link-address')?.select(); } }))));
    }
    // The invite link: made with the role it gives, copied, deleted.
    const link = people?.link;
    const linkRole = rolePicker({ id: 'link-role', 'aria-label': t('inviteLinkSaid') }, link?.role ?? 'member', undefined, ['member', 'observer']);
    linkRole.addEventListener('change', () => { if (link) shareWrite('PUT', `boards/${boardId}/link`, { role: linkRole.value }); });
    const address = link ? addressInApp(`join/${link.token}`) : '';
    parts.push(el('section', { class: 'link', 'aria-labelledby': 'link-title' }, linkIcon(),
      el('div', { class: 'link-body' }, el('h3', { id: 'link-title', text: t('inviteLink') }),
        el('div', { class: 'row' }, el('label', { for: 'link-role', text: t('inviteLinkSaid') }), linkRole),
        link ? el('div', { class: 'row' }, el('input', { type: 'text', id: 'link-address', readonly: true, dir: 'ltr', value: address, 'aria-label': t('inviteLink') }),
          el('button', { type: 'button', class: 'link-action', id: 'copy-link', text: t('copyLink'), onclick: async () => { const copied = await navigator.clipboard.writeText(address).then(() => true, () => false); if (copied) shareSaid = t('linkCopied'); drawShare(); if (!copied) document.getElementById('link-address')?.select(); } }),
          el('button', { type: 'button', class: 'link-action', id: 'delete-link', text: t('deleteLink'), onclick: () => shareWrite('DELETE', `boards/${boardId}/link`) }))
          : el('button', { type: 'button', class: 'link-action', id: 'make-link', text: t('makeLink'), onclick: () => shareWrite('PUT', `boards/${boardId}/link`, { role: linkRole.value }) }))));
  }
  if (shareSaid) parts.push(el('p', { class: 'share-said', role: 'status', text: shareSaid }));
  // Members, and for an Admin the requests to join, in two tabs.
  const requests = people?.requests ?? [];
  if (isAdmin) {
    parts.push(el('div', { class: 'tabs', role: 'tablist' }, ['members', 'requests'].map(one => el('button', { type: 'button', role: 'tab', id: `tab-${one}`, 'aria-selected': String(tab === one), 'aria-controls': 'share-panel',
      text: one === 'members' ? `${t('boardMembers')} (${people?.members.length ?? 0})` : `${t('joinRequests')} (${requests.length})`, onclick: () => { tab = one; drawShare(); document.getElementById(`tab-${one}`)?.focus(); } }))));
  } else parts.push(el('h3', { text: t('boardMembers') }));
  const panel = el('div', { id: 'share-panel', role: isAdmin ? 'tabpanel' : null, 'aria-labelledby': isAdmin ? `tab-${tab}` : null });
  if (!people) panel.append(el('p', { class: 'empty', text: '…' }));
  else if (isAdmin && tab === 'requests') {
    panel.append(requests.length ? el('ul', { class: 'people' }, requests.map(one => {
      const picker = rolePicker({ 'aria-label': t('approveAs', calledApart(one)), 'data-approve-role': one.id }, 'member', one.companyRole);
      return el('li', { 'data-request': one.id }, el('bdi', { class: 'who', text: calledApart(one) }), picker,
        el('button', { type: 'button', class: 'primary', text: t('approve'), onclick: () => shareWrite('PUT', `boards/${boardId}/requests/${one.id}`, { role: picker.value }) }),
        el('button', { type: 'button', text: t('decline'), onclick: () => shareWrite('DELETE', `boards/${boardId}/requests/${one.id}`) }));
    })) : el('p', { class: 'empty', text: t('noJoinRequests') }));
  } else {
    panel.append(el('ul', { class: 'people' }, people.members.map(one => {
      const mine = one.id === people.you.id;
      const name = el('bdi', { class: 'who', text: calledApart(one) });
      // An Agent on the board (#3421) has its own face and is marked as one.
      const row = el('li', { 'data-member': one.id, ...one.agent ? { 'data-agent': '' } : {} }, one.agent ? agentFace(one) : withPhoto(el('span', { class: 'face', 'aria-hidden': 'true', text: initials(one.name) }), one), el('span', {}, mine ? el('bdi', { class: 'who', text: t('you', one.name) }) : name,
        one.companyRole === 'owner' ? el('span', { class: 'note', text: ` · ${t('companyAdmin')}` }) : one.companyRole === 'guest' ? el('span', { class: 'note', text: ` · ${t('guest')}` })
          : one.agent ? el('span', { class: 'note', text: ` · ${t('memberAgent')}` }) : null));
      if (isAdmin) {
        const picker = rolePicker({ 'aria-label': t('roleOf', calledApart(one)) }, one.role, one.companyRole);
        // One's own role changed, the board is drawn again for what it now lets them do.
        picker.addEventListener('change', () => shareWrite('PATCH', `boards/${boardId}/members/${one.id}`, { role: picker.value }).then(made => { if (made && mine) location.reload(); }));
        if (!mine) row.append(picker, el('button', { type: 'button', 'aria-label': t('removeMember', calledApart(one)), text: t('remove'), onclick: () => shareWrite('DELETE', `boards/${boardId}/members/${one.id}`) }));
        else row.append(picker);
        if (one.agent) row.append(managingOf(one, { write: shareWrite, again: drawShare }));
      } else {
        row.append(el('span', { class: 'member-role', text: roleWord(one.role) }));
        if (adds && !mine && one.role !== 'admin') row.append(el('button', { type: 'button', 'aria-label': t('removeMember', calledApart(one)), text: t('remove'), onclick: () => shareWrite('DELETE', `boards/${boardId}/members/${one.id}`) }));
      }
      return row;
    })), el('p', { class: 'note', text: t('companyAdminsNote') }));
  }
  parts.push(panel);
  if (people?.you.member) parts.push(el('button', { type: 'button', id: 'leave-board', class: 'leave', text: t('leaveBoard'), onclick: async () => {
    shareSaid = '';
    try { await api('DELETE', `boards/${boardId}/members/${people.you.id}`); location.reload(); }
    catch (error) { shareSaid = refusal(error); drawShare(); }
  } }));
  share.replaceChildren(...parts);
  if (focused) document.getElementById(focused)?.focus();
}

// ---------- the board menu (#1381, spec #1365 stories 17, 18, 20, 21 and 22) ----------
// A drawer at the board's end side: About this board, its visibility, its settings, its activity (All and
// Comments), its archived items (cards and lists, searched, restored, deleted, one or many at once), watching and
// starring it, copying it with or without its cards, and closing it. Its name is renamed in place; a star beside it
// puts it first in the person's boards; the Boards switcher lists them, the starred ones first. A closed board says
// so above its lists, read only, and its Admins reopen it or delete it for good.

/** What this area sets going once every area of the page is read: its listeners and its first drawing. */
export function start() {
  if (!visiting) {
    tools.append(isAdmin ? visibilityButton : visibilityText, visibilityMenu, shareButton);
    if (!me.member) tools.append(askButton);
    boardPage.append(blanket);
    blanket.addEventListener('pointerdown', event => { if (event.target === blanket) closeShare(); });
    // The dialog keeps the keyboard's focus while it is open, from its title to its last control and back (#2460).
    blanket.addEventListener('keydown', event => {
      if (!shareOpen || event.key !== 'Tab') return;
      const items = [...share.querySelectorAll('button, input, select, textarea, a[href]')].filter(item => !item.disabled && item.getClientRects().length);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1], active = document.activeElement;
      if (!share.contains(active)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); return; }
      if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && (active === first || !items.includes(active))) { event.preventDefault(); last.focus(); }
    });
  }
  drawVisibility();
  // A press outside the visibility menu closes it; Escape closes the menu or the Share dialog.
  document.addEventListener('pointerdown', event => {
    if (visibilityOpen && !event.target.closest('.visibility-menu, .visibility-button')) { visibilityOpen = false; drawVisibility(); }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (visibilityOpen) { event.preventDefault(); visibilityOpen = false; drawVisibility(); visibilityButton.focus(); }
    else if (shareOpen && share.contains(document.activeElement) && document.activeElement?.tagName !== 'SELECT') { event.preventDefault(); closeShare(); }
  });
  // Whether a person not on the board asked to join it already is read once the board is (#3492): the Ask to join
  // button is drawn as it is until then, and the board's first Plan card waits for none of it.
  if (!visiting && !me.member) afterBoardRead(() => readPeople());
  // The notification of a request to join opens `b/<board>?requests` (note-path.js, #5189): Share, at the requests, for the
  // board's Admin. It leaves the address at once, so a reload does not open it again.
  const query = new URLSearchParams(location.search);
  if (query.has('requests')) {
    query.delete('requests');
    history.replaceState(history.state, '', `${location.pathname}${query.size ? `?${query}` : ''}${location.hash}`);
    if (isAdmin) afterBoardRead(() => { if (!shareOpen) openShare(true); });
  }
}
