import { el, t } from './shared.js';
import { held } from './state.js';
import { choose, count, directoryParts, editRule, listName, listOptions, mayChange, moreActions, moreSections, zone } from './automation.js';

/** When this area starts: its parts of the Automation panel are added once the panel's and the buttons' are (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['buttons'] };

// A board's reports (#1393, spec #1365 story 80): "make a report", an action of a scheduled rule or of a board button
// (../../rules.mjs), which makes a Plan card at the top of a list telling the board's snapshot, its cards due soon, a
// member's cards or its overdue cards (../../reports.mjs). The directory lists the rules and buttons that make one under
// Reports, and offers the four as templates: each a weekly rule, on Monday at 09:00, ready to change and save.
const kinds = { snapshot: 'reportSnapshot', dueSoon: 'reportDueSoon', mine: 'reportMine', overdue: 'reportOverdue' };

moreActions.push({
  kind: 'report', word: 'ruleDoReport', of: action => action.do === 'report',
  fresh: () => ({ do: 'report', what: 'snapshot', list: held.board.lists[0]?.id ?? null }),
  said: action => {
    const whose = action.what === 'mine' ? held.board.people.find(one => one.id === action.person)?.name : null;
    const what = action.what === 'dueSoon' ? t('reportDueSoonIn', String(action.days ?? 7)) : action.what === 'mine' && whose ? t('reportMineOf', whose) : t(kinds[action.what]);
    return t('ruleReportSaid', what, listName(action.list));
  },
  draw: (row, action, id) => {
    row.append(choose(id('what'), t('reportWhich'), action.what, Object.entries(kinds).map(([what, word]) => [what, t(word)]), what => {
      action.what = what;
      delete action.days; delete action.person;
      if (what === 'dueSoon') action.days = 7;
    }));
    if (action.what === 'dueSoon') row.append(count(id('days'), t('reportDays'), action.days ?? 7, 1, 30, days => { action.days = days; }));
    if (action.what === 'mine') row.append(choose(id('person'), t('ruleWho'), action.person ?? '', [['', t('reportMineMaker')], ...held.board.people.map(person => [person.id, person.name ?? '…'])],
      person => { if (person) action.person = person; else delete action.person; }));
    row.append(choose(id('list'), t('reportList'), action.list ?? '', listOptions(), list => { action.list = list; }));
  },
});
// Listed under Reports before any other section: a board button that reports is among them.
moreSections.unshift({ section: 'reports', title: 'rulesReports', place: 6, has: rule => rule.actions.some(action => action.do === 'report') });

directoryParts.push(() => mayChange() && el('section', { class: 'rule-templates', 'aria-labelledby': 'rules-report-templates' },
  el('h3', { id: 'rules-report-templates', text: t('reportTemplates') }), el('p', { class: 'note', text: t('reportTemplatesSaid') }),
  el('div', { class: 'row' }, Object.entries(kinds).map(([what, word]) => el('button', { type: 'button', id: `report-template-${what}`, text: t(word),
    onclick: () => editRule({ name: t(word), trigger: { kind: 'schedule', every: 'week', days: [1], time: '09:00', zone: zone(), list: null },
      actions: [{ do: 'report', what, list: held.board.lists[0]?.id ?? null, ...what === 'dueSoon' ? { days: 7 } : {} }] }) })))));

