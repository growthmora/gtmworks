import { api, el, failedWith, notice, say, t, writeLimit } from './shared.js';
import { boardId } from './board.js';
import { role, visiting } from './who.js';
import { held } from './state.js';
import { choose, directoryParts, editRule, listName, listOptions, mayChange, moreActions, reasons, zone } from './automation.js';
import { buttonTemplates } from './buttons.js';

/** When this area starts: its parts of the Automation panel are added once the panel's and the buttons' are (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['buttons'] };

// A board's reports (#1393, spec #1365 story 80): "make a report", an action of a scheduled rule or of a board button
// (../../rules.mjs), which makes a Plan card at the top of a list telling the board's snapshot, its cards due within the
// next 7 days, the cards its maker was added to, or its overdue cards (../../reports.mjs). The directory lists the rules
// and buttons that make one under Reports, in its More group, and offers the four there as weekly rules (Monday at
// 09:00, ready to change and save) and as a board button's templates; and sends each by email (below).
const kinds = { snapshot: 'reportSnapshot', dueSoon: 'reportDueSoon', mine: 'reportMine', overdue: 'reportOverdue' };
const abouts = { snapshot: 'reportSnapshotAbout', dueSoon: 'reportDueSoonAbout', mine: 'reportMineAbout', overdue: 'reportOverdueAbout' };
const firstList = () => held.board.lists[0]?.id ?? null;
Object.assign(reasons, { reportNotHere: 'ruleReportNotHere' });

moreActions.push({
  kind: 'report', word: 'ruleDoReport', of: action => action.do === 'report',
  fresh: () => ({ do: 'report', what: 'snapshot', list: firstList() }),
  said: action => t('ruleReportSaid', t(kinds[action.what]), listName(action.list)),
  draw: (row, action, id) => {
    row.append(choose(id('what'), t('reportWhich'), action.what, Object.entries(kinds).map(([what, word]) => [what, t(word)]), what => { action.what = what; }),
      el('p', { class: 'note', text: t(abouts[action.what]) }),
      choose(id('list'), t('reportList'), action.list ?? '', listOptions(), list => { action.list = list; }));
  },
});
// The four as a board button's templates: a button that makes the report, needing no list of its own.
buttonTemplates.board.push(...Object.keys(kinds).map(what => ({ word: kinds[what], icon: 'chart', list: () => null, actions: () => [{ do: 'report', what, list: firstList() }] })));

directoryParts.push({ group: 'more', draw: () => mayChange() && el('section', { class: 'rule-templates', 'aria-labelledby': 'rules-report-templates' },
  el('h4', { id: 'rules-report-templates', text: t('reportTemplates') }), el('p', { class: 'note', text: t('reportTemplatesSaid') }),
  el('ul', { class: 'report-templates' }, Object.entries(kinds).map(([what, word]) => el('li', {},
    el('button', { type: 'button', id: `report-template-${what}`, 'aria-describedby': `report-about-${what}`, text: t(word),
      onclick: () => editRule({ name: t(word), trigger: { kind: 'schedule', every: 'week', days: [1], time: '09:00', zone: zone(), list: null },
        actions: [{ do: 'report', what, list: firstList() }] }) }),
    el('span', { class: 'note', id: `report-about-${what}`, text: t(abouts[what]) }))))) });

// The reports by email (#3704, design-reference-layout: Automation › Reports, Email and To): each person who reads the board
// chooses, for each report, to be sent it daily, weekly or monthly; its Admins and Members may send it to every member of
// the board instead (store/report-emails.mjs). Dates are on the clock of the zone it was chosen in. Saved as it is chosen.
const everyWords = { none: 'reportEvery_none', day: 'reportEvery_day', week: 'reportEvery_week', month: 'reportEvery_month' };
const sendsToAll = () => role === 'admin' || role === 'member';
// The saves of the choices, one after another; a redraw of the view (the rules read, a board change) reads the choices
// only once every save before it is done, so it never shows a choice from before one still being saved (#3845). A save
// says its own failure and never rejects, so one failed save holds back none after it; one never answered holds the rest
// back no longer than the board's own queue waits on a write (`writeLimit`, shared.js), and is not cut itself.
let saving = Promise.resolve();
const waitedOn = (sent) => new Promise(done => { const timer = setTimeout(done, writeLimit); void sent.finally(() => { clearTimeout(timer); done(); }); });
function drawEmails() {
  const rows = el('ul', { class: 'report-emails' });
  const note = el('p', { class: 'note', id: 'report-emails-said', text: t('reportEmailsSaid') });
  const part = el('section', { class: 'report-emails-part', 'aria-labelledby': 'rules-report-emails' },
    el('h4', { id: 'rules-report-emails', text: t('reportEmails') }), note, rows);
  void saving.then(() => api('GET', `boards/${boardId}/report-emails`)).then(read => {
    const chosen = new Map(read.reports.map(one => [one.what, one]));
    if (!read.sends) note.after(el('p', { class: 'note', id: 'report-emails-off', text: t('reportEmailsOff') }));
    rows.replaceChildren(...Object.entries(kinds).map(([what, word]) => {
      const now = chosen.get(what) ?? { what, every: 'none', to: 'me' };
      const save = (change) => {
        saving = saving.then(() => waitedOn((async () => {
          const next = { ...now, ...change };
          try {
            await api('PUT', `boards/${boardId}/report-emails`, { what, every: next.every, to: next.to, zone: zone() });
            Object.assign(now, next);
            to.disabled = now.every === 'none';
            say(t('reportEmailSaved'));
          } catch (error) { notice(failedWith(error)); every.value = now.every; to.value = now.to; }
        })()));
        return saving;
      };
      const every = el('select', { id: `report-email-${what}`, 'aria-label': t('reportEmailEvery', t(word)), disabled: !read.sends,
        onchange: () => void save({ every: every.value }) }, Object.entries(everyWords).map(([key, said]) => el('option', { value: key, selected: key === now.every, text: t(said) })));
      const to = el('select', { id: `report-email-to-${what}`, 'aria-label': t('reportEmailTo', t(word)), disabled: !read.sends || now.every === 'none',
        onchange: () => void save({ to: to.value }) }, ['me', ...sendsToAll() ? ['members'] : []].map(key => el('option', { value: key, selected: key === now.to, text: t(`reportTo_${key}`) })));
      return el('li', {}, el('span', { class: 'report-email-name', text: t(word) }), every, to);
    }));
  }).catch(error => { rows.replaceChildren(el('li', { class: 'note', text: failedWith(error) })); });
  return part;
}
directoryParts.push({ group: 'more', draw: () => !visiting && Boolean(document.body.dataset.person) && drawEmails() });
