import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { SettingsChrome } from '@/app/settings-page-chrome';
import { SettingsFrame } from '@/app/settings-page-frame';
import { AboutSection } from '@/app/settings-about';
import { whatsNew } from './whats-new';
import { i18n } from '@/lib/i18n.mjs';
import { twoFrames } from './two-frames';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))}/> }));

afterEach(() => { vi.useRealTimers(); push.mockReset(); sessionStorage.clear(); });

// The Owner's Settings open on Your account, as the server draws them (its own parts are proved where they are drawn).
const account = () => render(<>
 <SettingsChrome t={i18n().t} slug="pq-learning" role="owner" installOwner section="account">
  <p>Your account</p>
 </SettingsChrome>
</>);

// What a finger can reach: the control's box, grown by an invisible ring untilDrawn around it.
const tapArea = (node: Element) => {
 const own = node.getBoundingClientRect(), ring = getComputedStyle(node, '::before');
 const top = parseFloat(ring.top) || 0, bottom = parseFloat(ring.bottom) || 0, left = parseFloat(ring.left) || 0, right = parseFloat(ring.right) || 0;
 return ring.content === 'none' ? [own.width, own.height] : [Math.max(own.width, own.width - left - right), Math.max(own.height, own.height - top - bottom)];
};

test('on a phone the list is a column of sections and the open section takes its place, with 44px tap areas', async () => {
 await page.viewport(390, 900);
 // The bare address is the list on a phone: its groups' names and Find a setting, a column of sections, not a strip.
 const list = await render(<>
  <SettingsChrome t={i18n().t} slug="pq-learning" role="owner" installOwner section="account" list>
   <p>Your account</p>
  </SettingsChrome>
 </>);
 const sections = list.getByRole('navigation', { name: 'Settings sections' });
 await expect.element(sections).toBeVisible();
 expect(getComputedStyle(sections.element()).flexDirection).toBe('column');
 expect(getComputedStyle(document.querySelector('.sov-side')!).display).not.toBe('none');
 expect(getComputedStyle(document.getElementById('sov-main')!).display).toBe('none');
 expect(document.getElementById('sov-nav-l-company')!.textContent).toBe('Company');
 expect(list.getByRole('searchbox', { name: 'Find a setting' }).element()).toBeVisible();
 const controls = sections.getByRole('link').elements();
 // Twenty-one rows (#612, Voice #863, the Hermes row of #869, Tools' keys #1132, Business lines #1157, Add-ons #1367, Your voice #1481, Your profile #3418, Everything the Engine can do #3707, Saved sign-ins #5403).
 expect(controls).toHaveLength(21);
 expect(controls.map(control => [control.textContent, ...tapArea(control)]).filter(([, width, height]) => Number(width) < 44 || Number(height) < 44)).toEqual([]);
 await list.unmount();
 // A section open hides the list and fills the page itself, with no sideways scroll.
 const screen = await account();
 expect(document.querySelector('.sov-side')!.checkVisibility()).toBe(false);
 const open = document.getElementById('sov-main')!;
 expect(getComputedStyle(open).display).not.toBe('none');
 expect(open.scrollWidth).toBe(open.clientWidth);
 await screen.unmount();
});

// #612: the sidebar's groups, each under its name.
test('the sections sit in their groups', async () => {
 await page.viewport(1440, 900);
 const screen = await account();
 const sections = screen.getByRole('navigation', { name: 'Settings sections' });
 expect(sections.getByRole('group').elements().map(group => group.getAttribute('aria-labelledby') && document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Company', 'Agents', 'Engine']);
 expect(sections.getByRole('group', { name: 'Engine' }).getByRole('link').elements().map(link => link.textContent)).toEqual(['Providers', 'Voice', "Tools' keys", 'Usage', 'Everything the Engine can do', 'Engine logs and system (advanced)']);
 expect(sections.getByRole('link').elements().slice(-5).map(link => link.textContent)).toEqual(['Backups', 'Your profile', 'Your account', 'Your voice', 'About']);
});

// #3812 (design-reference-layout: Settings as a page): Settings are the page's main landmark, named Settings, filling the
// page the frame gives them, with no dialog, no close button and nothing of the page around them out of reach.
test('Settings are a page: the main landmark named Settings fills the place the frame gives it, its list 220 px wide, with no dialog', async () => {
 await page.viewport(1440, 900);
 const screen = await render(<div style={{ position: 'fixed', left: 64, top: 84, width: 1376, height: 816, display: 'flex', flexDirection: 'column' }}>
  <div style={{ flex: '1 1 auto', minHeight: 0 }}><SettingsChrome t={i18n().t} slug="pq-learning" role="owner" installOwner section="account"><p>Your account</p></SettingsChrome></div>
 </div>);
 const main = screen.getByRole('main', { name: 'Settings' }).element().getBoundingClientRect();
 expect([main.left, main.top, main.width, main.height]).toEqual([64, 84, 1376, 816]);
 expect(document.querySelector('[role="dialog"], [aria-modal]')).toBeNull();
 expect(screen.getByRole('button', { name: 'Close settings and go back' }).elements()).toHaveLength(0);
 expect(document.querySelector('[inert]')).toBeNull();
 const list = document.querySelector('.sov-side')!.getBoundingClientRect();
 expect(list.width).toBe(220);
 // The section list and the open section sit in one column of at most 1240 px in the middle of the page.
 const body = document.querySelector('.sov__body')!.getBoundingClientRect();
 expect([body.width, body.left]).toEqual([1240, 64 + (1376 - 1240) / 2]);
 await page.viewport(390, 900);
 await expect.poll(() => { const box = screen.getByRole('main', { name: 'Settings' }).element().getBoundingClientRect(); return [box.left, box.top, box.width, box.height]; }).toEqual([64, 84, 1376, 816]);
});

// The Settings frame as the server draws a page's focus targets: its named element and the ways out.
const settingsFrame = () => <SettingsFrame label="Settings" initialFocus="sov-skill-back">
 <a className="link-btn sov-back" id="sov-skill-back" href="#learning">Learning</a>
 <p>Settings</p>
</SettingsFrame>;

test('a Settings page opens with the focus on the element it names', async () => {
 const screen = await render(settingsFrame());
 await expect.element(screen.getByRole('link', { name: 'Learning' })).toHaveFocus();
});

// #2063: an address at a fragment of the page keeps the fragment's focus over the page's named element.
test('an address at a fragment keeps the fragment\'s focus over the page\'s named element', async () => {
 const start = location.href;
 onTestFinished(() => history.replaceState(history.state, '', start));
 history.replaceState(history.state, '', '#out');
 const screen = await render(<><SettingsFrame label="Settings" initialFocus="sov-skill-back">
  <a className="link-btn sov-back" id="sov-skill-back" href="#learning">Learning</a>
  <h4 id="out" tabIndex={-1}>A fragment</h4>
 </SettingsFrame></>);
 await expect.element(screen.getByRole('heading', { name: 'A fragment' })).toHaveFocus();
});

// #3812: the reference's Settings page steps back inside on Escape and never leaves (app/r5-pages.js, P.escape).
test('Escape never leaves the Settings page', async () => {
 const screen = await render(settingsFrame());
 await userEvent.keyboard('{Escape}');
 await twoFrames();
 expect(push).not.toHaveBeenCalled();
 await expect.element(screen.getByRole('main', { name: 'Settings' })).toBeVisible();
});

// #3812: with no draft a link out of Settings (the rail, the top bar) moves the page as it always does.
test('with no draft a link out of the Settings page is followed as the link says', async () => {
 const screen = await render(<><a href="#out">Chats</a>{settingsFrame()}</>);
 const start = location.href;
 onTestFinished(() => history.replaceState(history.state, '', start));
 (screen.getByRole('link', { name: 'Chats' }).element() as HTMLAnchorElement).click();
 await expect.poll(() => location.hash).toBe('#out');
});

// #616: About names the installed version, lists What's new from the shipped release notes,
// newest first, and opens the licenses.
const about = (version?: string) => render(<>
 <SettingsChrome t={i18n().t} slug="pq-learning" role="viewer" section="about">
  <AboutSection t={i18n().t} locale={i18n().locale} version={version} entries={whatsNew.slice(0, 5)} inAll={whatsNew.length}/>
 </SettingsChrome>
</>);

test('About shows the installed version, What\'s new from the release notes and the licenses', async () => {
 await page.viewport(1440, 900);
 const read = vi.fn(async () => Response.json({ entries: whatsNew })); vi.stubGlobal('fetch', read); onTestFinished(() => { vi.unstubAllGlobals(); });
 const screen = await about('0.4.2');
 await expect.element(screen.getByRole('heading', { name: 'About', exact: true, level: 3 })).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'page');
 await expect.element(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('Versiongtmworksv0.4.2');
 const notes = screen.getByRole('region', { name: 'What’s new' });
 // The newest few are in the page, and no other is drawn or read until the row that opens them is pointed at (#4510).
 const items = () => [...notes.element().querySelectorAll('li')];
 expect(items()).toHaveLength(5);
 expect(items()[0].textContent).toContain(whatsNew[0].en.title);
 expect(items()[0].textContent).toContain(whatsNew[0].en.body);
 expect(read).not.toHaveBeenCalled();
 // The earlier ones open from one control, every shipped entry once and in order, and close again.
 const older = notes.getByText(`${whatsNew.length - 5} earlier changes`);
 await expect.element(notes.getByText(whatsNew[5].en.title)).not.toBeInTheDocument();
 await older.click();
 await expect.element(notes.getByText(whatsNew[5].en.title)).toBeVisible();
 expect(items().map(item => item.querySelector('.panel-row__t')!.textContent)).toEqual(whatsNew.map(item => item.en.title));
 expect(read.mock.calls).toEqual([['/api/whats-new', { cache: 'no-store' }]]);
 await older.click();
 await expect.element(notes.getByText(whatsNew[5].en.title)).not.toBeVisible();
 const licenses = screen.getByRole('region', { name: 'Licenses' });
 await expect.element(licenses.getByRole('link', { name: /^gtmworks MIT License/ })).toHaveAttribute('href', '/licenses/gtmworks');
 await expect.element(licenses.getByRole('link', { name: /^Third-party notices/ })).toHaveAttribute('href', '/licenses/third-party');
 for (const link of licenses.getByRole('link').elements()) expect(link.getAttribute('target')).toBe('_blank');
});

// #4510: the earlier changes are read as their row is opened: a read that fails says so and is made again on the next
// opening, and a page from before an update, whose newest entry is no longer the list's, repeats none it shows.
test('the earlier changes that could not be read say so, and opening the row again reads them', async () => {
 const newer = { ...whatsNew[0], issue: 999999, en: { title: 'Shipped after this page', body: 'Later' } };
 let up = false; const read = vi.fn(async () => !up ? new Response('{}', { status: 502 }) : Response.json({ entries: [newer, ...whatsNew] }));
 vi.stubGlobal('fetch', read); onTestFinished(() => { vi.unstubAllGlobals(); });
 const screen = await about();
 const notes = screen.getByRole('region', { name: 'What’s new' }); const older = notes.getByText(`${whatsNew.length - 5} earlier changes`);
 await older.click();
 await expect.element(notes.getByRole('alert')).toHaveTextContent('Something went wrong. Check your connection and try again.');
 await older.click(); up = true; await older.click();
 await expect.element(notes.getByText(whatsNew[5].en.title)).toBeVisible();
 expect(notes.element().querySelectorAll('li')).toHaveLength(whatsNew.length);
});

// #4185: Help in the rail opened GitHub, which asks for an account a team member may not have. It opens here, and GitHub
// is the last thing offered, said to need an account.
test('About starts with Help: the box for who can write, the Company\'s Administrators, and the project on GitHub last', async () => {
 const screen = await render(<AboutSection t={i18n().t} locale="en-US" entries={whatsNew.slice(0, 5)} inAll={whatsNew.length} writer/>);
 const help = screen.getByRole('region', { name: 'Help' });
 await expect.element(help.getByText(/^Type \? in an empty message box/)).toBeVisible();
 await expect.element(help.getByText(/^An Administrator can change your role/)).toBeVisible();
 const project = help.getByRole('link', { name: /^Ask the gtmworks project/ });
 await expect.element(project).toHaveAttribute('href', '/support');
 await expect.element(project.getByText(/You need a GitHub account/)).toBeVisible();
 // A Viewer has no message box.
 await screen.rerender(<AboutSection t={i18n().t} locale="en-US" entries={whatsNew.slice(0, 5)} inAll={whatsNew.length}/>);
 await expect.element(help.getByText(/^Type \? in an empty message box/)).not.toBeInTheDocument();
});

test('About names a main build and a source build', async () => {
 const screen = await about('main');
 await expect.element(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('Versiongtmworksmain');
 await screen.rerender(<><AboutSection t={i18n().t} locale="en-US" entries={whatsNew.slice(0, 5)} inAll={whatsNew.length}/></>);
 await expect.element(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('VersiongtmworksBuilt from source');
});
