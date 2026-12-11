import { el, t } from './shared.js';
import { held } from './state.js';
import { choose, directoryParts, editRule, listName, listOptions, mayChange, moreActions, moreSections, reasons, zone } from './automation.js';
import { buttonTemplates } from './buttons.js';

/** When this area starts: its parts of the Automation panel are added once the panel's and the buttons' are (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['buttons'] };

// A board's reports (#1393, spec #1365 story 80): "make a report", an action of a scheduled rule or of a board button
// (../../rules.mjs), which makes a Plan card at the top of a list telling the board's snapshot, its cards due within the
// next 7 days, the cards its maker was added to, or its overdue cards (../../reports.mjs). The directory lists the rules
// and buttons that make one under Reports, in its More group, and offers the four there as weekly rules (Monday at
// 09:00, ready to change and save) and as a board button's templates. Each is a card where the reading's are an email.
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
// Under Reports before the buttons' sections are asked: a board button that reports is listed there.
moreSections.unshift({ section: 'reports', group: 'more', title: 'rulesReports', place: 6, has: rule => rule.actions.some(action => action.do === 'report') });

// The four as a board button's templates: a button that makes the report, needing no list of its own.
buttonTemplates.board.push(...Object.keys(kinds).map(what => ({ word: kinds[what], icon: 'chart', list: () => null, actions: () => [{ do: 'report', what, list: firstList() }] })));

directoryParts.push({ group: 'more', draw: () => mayChange() && el('section', { class: 'rule-templates', 'aria-labelledby': 'rules-report-templates' },
  el('h4', { id: 'rules-report-templates', text: t('reportTemplates') }), el('p', { class: 'note', text: t('reportTemplatesSaid') }),
  el('ul', { class: 'report-templates' }, Object.entries(kinds).map(([what, word]) => el('li', {},
    el('button', { type: 'button', id: `report-template-${what}`, 'aria-describedby': `report-about-${what}`, text: t(word),
      onclick: () => editRule({ name: t(word), trigger: { kind: 'schedule', every: 'week', days: [1], time: '09:00', zone: zone(), list: null },
        actions: [{ do: 'report', what, list: firstList() }] }) }),
    el('span', { class: 'note', id: `report-about-${what}`, text: t(abouts[what]) }))))) });
