import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { TeamTable, type SaveSwitch, type TeamAgent, type TeamMember } from '@/app/team-table';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';
import '@/app/team-dialog.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/' }));

// #1457: a team with more Agents than fit scrolls its Team table sideways inside its panel; the column of Member names
// stays at the table's starting edge, opaque, so every switch is beside the name of its row.
const nine: TeamAgent[] = ['Lead', 'Meta Ads', 'SEO', 'Content', 'Email', 'Wednesday Reminder', 'Reports', 'Social', 'Research']
 .map((name, i) => ({ id: `a-${i}`, connection_id: `c-${i}`, name, is_default: i === 0 }));
const members: TeamMember[] = [
 { person_id: 'p-0', role: 'manager', people: { name: 'Huda (test)' } },
 { person_id: 'p-1', role: 'contributor', people: { name: 'Karim (test)' } },
 { person_id: 'p-2', role: 'viewer', people: { name: 'Mona Abdelrahman Elsayed Mostafa (test)' } },
];
const save = vi.fn<SaveSwitch>(async () => '');
afterEach(async () => { delete document.documentElement.dataset.theme; await page.viewport(414, 896); });

// The Settings overlay's panel (`.sov .sov-ta`) at a phone's 357 px, or the account menu's Team dialog.
const show = (language: Language, { agents = nine, width = 357, where = 'settings', members: rows = members, links = false }: { agents?: TeamAgent[], width?: number, where?: 'settings' | 'dialog', members?: TeamMember[], links?: boolean } = {}) => {
 // With links, the Administrator's password link stands beside each name (#954).
 const table = <TeamTable company="co-1" members={rows} ended={[]} agents={agents} allowed={new Set()} userId="p-9" owner={links} save={save}
  makePasswordLink={links ? async () => ({ link: 'https://example.test/l' }) : undefined}/>;
 const dir = language === 'ar' ? 'rtl' : 'ltr';
 return render(<LanguageProvider language={language}>{where === 'settings'
  // The overlay's own root, drawn in place rather than over the page: it holds the overlay's spacing steps.
  ? <div className="gw sov-root" dir={dir} style={{ position: 'static', display: 'block', padding: 0, width }}><div className="sov" style={{ display: 'block', height: 'auto', animation: 'none' }}><div className="sov-main"><div className="ta sov-ta">{table}</div></div></div></div>
  // The dialog's own element, drawn in place rather than over the page, inside the app's own `.gw`.
  : <div className="gw"><dialog open className="gw modal team-dlg" dir={dir} style={{ position: "static", width, height: "auto", animation: "none" }}><div className="modal__body ta sov-ta">{table}</div></dialog></div>}
 </LanguageProvider>);
};
const wrap = () => document.querySelector<HTMLElement>('.table-wrap')!;
const toEnd = async (language: Language) => {
 const box = wrap();
 box.scrollLeft = language === 'ar' ? -box.scrollWidth : box.scrollWidth;
 await expect.poll(() => box.hasAttribute('data-scrolled')).toBe(true);
};
const rect = (element: Element) => element.getBoundingClientRect();
// Within a pixel: a scroll position is a whole number of pixels, the table's width is not.
const inside = (inner: DOMRect, outer: DOMRect) => inner.left >= outer.left - 1 && inner.right <= outer.right + 1;
// The element painted at a point, the topmost one.
const at = (x: number, y: number) => document.elementFromPoint(x, y);

for (const language of ['en', 'ar'] as const) for (const where of ['settings', 'dialog'] as const) {
 test(`in ${language}, scrolled to the last Agent in the ${where} table, every Member's name stays beside its switches`, async () => {
  await show(language, { where });
  expect(wrap().scrollWidth).toBeGreaterThan(wrap().clientWidth);
  await toEnd(language);
  const box = rect(wrap());
  for (const member of members) {
   const name = document.querySelector(`tr:has([aria-label^="${CSS.escape(member.people!.name!)}"]) .ta-name`)!;
   expect(inside(rect(name), box)).toBe(true);
   // The last Agent's switch on the same row is on screen too.
   const last = document.querySelector(`[aria-label="${member.people!.name} · Research"]`)!;
   expect(inside(rect(last), box)).toBe(true);
  }
  // The column reaches the panel's own edge, so nothing scrolled passes in the panel's padding beside it.
  for (const cell of document.querySelectorAll('thead th:first-child, tbody th')) {
   const { left, right } = rect(cell), edge = language === 'ar' ? box.right - right : left - box.left;
   expect(edge).toBeLessThanOrEqual(1);
  }
  // The header's corner stays with the names, and the last Agent's name in the header scrolled to it.
  expect(inside(rect(document.querySelector('thead th')!), box)).toBe(true);
  expect(inside(rect([...document.querySelectorAll('thead th')].at(-1)!), box)).toBe(true);
 });
}

for (const theme of ['light', 'dark'] as const) test(`in the ${theme} theme no switch shows through the names column`, async () => {
 document.documentElement.dataset.theme = theme;
 await show('en');
 await toEnd('en');
 for (const cell of document.querySelectorAll<HTMLElement>('tbody th[scope="row"], thead th:first-child')) {
  const background = getComputedStyle(cell).backgroundColor;
  expect(background).not.toMatch(/rgba\(.*, 0\)|transparent/);
  // The cell paints over what scrolled under it, an Agent face's eyes included: every point of it is the cell or what
  // it holds.
  const { left, right, top, bottom } = rect(cell);
  for (let x = left + 1; x < right - 1; x += 3) for (let y = top + 1; y < bottom - 1; y += 3) expect(cell.contains(at(x, y))).toBe(true);
 }
 // The panel and the column read as one surface.
 expect(getComputedStyle(document.querySelector('tbody th')!).backgroundColor).toBe(getComputedStyle(wrap()).backgroundColor);
});

test('a long name is cut with an ellipsis, keeps its full text as a title, and the column takes at most a third of a phone panel', async () => {
 await show('en');
 const name = document.querySelector<HTMLElement>('tr:has([aria-label^="Mona"]) .ta-name')!;
 expect(name.title).toBe('Mona Abdelrahman Elsayed Mostafa (test)');
 expect(getComputedStyle(name).textOverflow).toBe('ellipsis');
 expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
 expect(rect(document.querySelector('tbody th')!).width).toBeLessThanOrEqual(rect(wrap()).width / 3 + 1);
});

test('in a wide panel a name that fits the column is never cut, and stays in view beside its last switch', async () => {
 await show('en', { width: 895, members: members.slice(0, 2) });
 await toEnd('en');
 for (const member of members.slice(0, 2)) {
  const row = document.querySelector(`tr:has([aria-label="${member.people!.name} · Research"])`)!;
  expect(inside(rect(row.querySelector('.ta-name')!), rect(wrap()))).toBe(true);
  expect(inside(rect(row.querySelector('[aria-label$="Research"]')!), rect(wrap()))).toBe(true);
 }
 for (const name of document.querySelectorAll<HTMLElement>('.ta-name')) expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
});

// CodeRabbit on #1536: between a phone and a wide desktop the panel is narrow while the window is not; a password link
// beside a name must not squeeze the name away, and in a wide panel it stays beside it.
for (const [window, panel, under] of [[800, 357, true], [1440, 895, false]] as const) test(`in a ${window} px window with a ${panel} px panel the password link ${under ? 'moves under' : 'stays beside'} the name`, async () => {
 await page.viewport(window, 900);
 // The wide case with names that fit beside a link in a third of the panel; the long name would rightly wrap.
 await show('en', { width: panel, links: true, members: under ? members : members.slice(0, 2) });
 await toEnd('en');
 for (const name of document.querySelectorAll<HTMLElement>('tbody .ta-name')) {
  const link = name.closest('th')!.querySelector('.link-btn')!;
  expect(rect(name).width).toBeGreaterThan(40);
  expect(rect(link).top >= rect(name).bottom - 1).toBe(under);
 }
 expect(rect(document.querySelector('tbody th')!).width).toBeLessThanOrEqual(rect(wrap()).width / 3 + 1);
});

for (const language of ['en', 'ar'] as const) test(`in ${language} a switch reached by the keyboard scrolls clear of the names column`, async () => {
 await show(language);
 await toEnd(language);
 // Back along Karim's row from its last switch, a column at a time: Wednesday Reminder's switch is still partly in the
 // panel, under the names column, so the browser leaves it there unless the table moves it out beside them.
 const target = document.querySelector<HTMLElement>('[aria-label="Karim (test) · Wednesday Reminder"]')!;
 document.querySelector<HTMLElement>('[aria-label="Karim (test) · Research"]')!.focus();
 while (document.activeElement !== target) await userEvent.tab({ shift: true });
 const names = rect(target.closest('tr')!.querySelector('th')!);
 await expect.poll(() => language === 'ar' ? rect(target).right <= names.left + 0.5 : rect(target).left >= names.right - 0.5).toBe(true);
 expect(inside(rect(target), rect(wrap()))).toBe(true);
 expect(target.getAttribute('aria-label')).toBe('Karim (test) · Wednesday Reminder');
});

test('a table that fits draws no edge and does not scroll', async () => {
 await show('en', { agents: nine.slice(0, 3), width: 900 });
 expect(wrap().scrollWidth).toBe(wrap().clientWidth);
 expect(wrap().hasAttribute('data-scrolled')).toBe(false);
 expect(getComputedStyle(document.querySelector('tbody th')!, '::after').content).toBe('none');
});

test('scrolled, the names column has a hairline at its edge, and back at the start it goes', async () => {
 await show('en');
 const after = () => getComputedStyle(document.querySelector('tbody th')!, '::after');
 expect(after().content).toBe('none');
 await toEnd('en');
 expect(after().content).not.toBe('none');
 wrap().scrollLeft = 0;
 await expect.poll(() => wrap().hasAttribute('data-scrolled')).toBe(false);
 expect(after().content).toBe('none');
});
