import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { TeamTable, type ChangeMember, type SaveSwitch, type TeamAgent, type TeamMember } from '@/app/team-table';
import { openRows } from './open-rows';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/' }));

// #1457, #4078: a Company with many Agents. Each Member is a block with their Agents in columns under them, so every switch is
// on screen beside its Agent's name and in its Member's row, at a phone's width and a desktop's, and nothing scrolls sideways.
const nine: TeamAgent[] = ['Lead', 'Meta Ads', 'SEO', 'Content', 'Email', 'Wednesday Reminder', 'Reports', 'Social', 'Research']
 .map((name, i) => ({ id: `a-${i}`, connection_id: `c-${i}`, name, is_default: i === 0 }));
const members: TeamMember[] = [
 { person_id: 'p-0', role: 'manager', people: { name: 'Huda (test)' } },
 { person_id: 'p-1', role: 'contributor', people: { name: 'Karim (test)' } },
 { person_id: 'p-2', role: 'viewer', people: { name: 'Mona Abdelrahman Elsayed Mostafa (test)' } },
];
const save = vi.fn<SaveSwitch>(async () => '');
afterEach(async () => { await page.viewport(414, 896); });

// The Settings overlay's panel (`.sov .sov-ta`) at a phone's 357 px: Settings › Members is the Team table's one place
// since the account menu's Team dialog went (#3418).
const show = ({ agents = nine, width = 357, members: rows = members, links = false, change }: { agents?: TeamAgent[], width?: number, members?: TeamMember[], links?: boolean, change?: ChangeMember } = {}) => {
 // With links, the Administrator's password link stands beside each name (#954).
 const table = <TeamTable company="co-1" members={rows} ended={[]} agents={agents} allowed={new Set()} userId="p-9" owner={links} save={save}
  makePasswordLink={links ? async () => ({ link: 'https://example.test/l' }) : undefined} change={change}/>;
 // The overlay's own root, drawn in place rather than over the page: it holds the overlay's spacing steps.
 return render(<>
  <div className="gw sov-root" style={{ position: 'static', display: 'block', padding: 0, width }}><div className="sov" style={{ display: 'block', height: 'auto', animation: 'none' }}><div className="sov-main"><div className="ta sov-ta">{table}</div></div></div></div>
 </>);
};
const wrap = () => document.querySelector<HTMLElement>('.table-wrap')!;
const rect = (element: Element) => element.getBoundingClientRect();
// Within a pixel, as a width need not be a whole number of them.
const inside = (inner: DOMRect, outer: DOMRect) => inner.left >= outer.left - 1 && inner.right <= outer.right + 1;

for (const width of [357, 895]) test(`in a ${width} px panel every Agent's switch is on screen beside its name, and nothing scrolls sideways`, async () => {
 await show({ width });
 await openRows();
 const box = rect(wrap());
 expect(wrap().scrollWidth).toBe(wrap().clientWidth);
 for (const member of members) {
  const row = document.querySelector(`tr:has([title="${member.people!.name}"])`)!;
  expect(inside(rect(row.querySelector('.ta-name')!), box)).toBe(true);
  for (const agent of nine.slice(1)) {
   const toggle = row.querySelector(`[role="switch"][aria-label="${member.people!.name} · ${agent.name}"]`)!, name = toggle.closest('li')!.querySelector('.ta-ag')!;
   expect(inside(rect(toggle), box), agent.name).toBe(true);
   expect(name.textContent).toBe(agent.name);
   // Beside it, on the one line: the name ends before its switch starts.
   expect(rect(name).right).toBeLessThanOrEqual(rect(toggle).left);
   expect(rect(name).top < rect(toggle).bottom && rect(toggle).top < rect(name).bottom).toBe(true);
  }
 }
});

test('a long name that does not fit is cut with an ellipsis and keeps its full text as a title; one that fits is never cut', async () => {
 await show({ width: 260 });
 const name = document.querySelector<HTMLElement>('tr:has([title^="Mona"]) .ta-name')!;
 expect(name.title).toBe('Mona Abdelrahman Elsayed Mostafa (test)');
 expect(getComputedStyle(name).textOverflow).toBe('ellipsis');
 expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
 for (const short of [...document.querySelectorAll<HTMLElement>('.ta-name')].filter(each => each !== name)) expect(short.scrollWidth).toBeLessThanOrEqual(short.clientWidth);
});

// CodeRabbit on #1536: a password link never squeezes a name away, at any panel's width.
for (const width of [357, 895]) test(`in a ${width} px panel the password link stays inside and leaves the name its room`, async () => {
 await show({ width, links: true });
 await openRows();
 for (const name of document.querySelectorAll<HTMLElement>('tbody .ta-name')) {
  const link = name.closest('tr')!.querySelector('.ta-link-act .link-btn')!;
  expect(rect(name).width).toBeGreaterThan(40);
  expect(inside(rect(link), rect(wrap()))).toBe(true);
 }
});

// #3485: a Member's Role select, Save and Remove, and the line that asks before a removal with its two buttons, stay on
// the Member's own line of controls at a phone's width and a desktop's: nothing of them is drawn over the Agents under it.
const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
const within = (inner: DOMRect, outer: DOMRect) => inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
const misplaced = () => [...document.querySelectorAll<HTMLTableRowElement>('tr.ta-member')].flatMap(row => {
 const column = rect(row.querySelector('.ta-acts')!), cells = [...row.querySelectorAll('.ta-agents > li')].map(rect);
 return [...row.querySelectorAll('.ta-change select, .ta-change button, .ta-confirm__p, .ta-confirm button')]
  .filter(control => !within(rect(control), column) || cells.some(cell => overlaps(rect(control), cell)))
  .map(control => `${row.querySelector('.ta-name')?.textContent}: ${control.getAttribute('aria-label') ?? control.textContent}`);
});
for (const width of [357, 1100]) {
 test(`at ${width} px, a Member's Role controls and the question before a removal stay in the Member's line`, async () => {
  await show({ agents: nine.slice(0, 3), width, change: vi.fn<ChangeMember>(async () => '') });
  await openRows();
  expect(document.querySelectorAll('.ta-change select')).toHaveLength(3);
  expect(misplaced()).toEqual([]);
  const remove = document.querySelector<HTMLButtonElement>(`.ta-member:has([title="${members[2].people!.name}"]) .ta-change__row .link-btn`)!;
  remove.click();
  await expect.poll(() => document.querySelectorAll('.ta-confirm button').length).toBe(2);
  expect(misplaced()).toEqual([]);
 });
}
