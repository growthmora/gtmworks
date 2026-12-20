import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Fragment, type ComponentProps } from 'react';
import { SettingsChrome } from '@/app/settings-page-chrome';
import { BackLink, CloseButton, FocusReturn, SettingsFrame } from '@/app/settings-page-frame';
import { AboutSection } from '@/app/settings-about';
import { whatsNew } from './whats-new';
import { i18n } from '@/lib/i18n.mjs';
import { untilDrawn, fakeClock } from './fake-clock';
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
 <SettingsChrome t={i18n().t} slug="rs-learning" companyName="RS Learning" role="owner" installOwner readOnly={false} section="account">
  <p>Your account</p>
 </SettingsChrome>
</>);

// What a finger can reach: the control's box, grown by an invisible ring untilDrawn around it.
const tapArea = (node: Element) => {
 const own = node.getBoundingClientRect(), ring = getComputedStyle(node, '::before');
 const top = parseFloat(ring.top) || 0, bottom = parseFloat(ring.bottom) || 0, left = parseFloat(ring.left) || 0, right = parseFloat(ring.right) || 0;
 return ring.content === 'none' ? [own.width, own.height] : [Math.max(own.width, own.width - left - right), Math.max(own.height, own.height - top - bottom)];
};

test('on a phone the sections become a row and every control has a 44px tap area', async () => {
 await page.viewport(390, 900);
 const screen = await account();
 const sections = screen.getByRole('navigation', { name: 'Settings sections' });
 await expect.element(sections).toBeVisible();
 expect(getComputedStyle(sections.element()).flexDirection).toBe('row');
 // The overlay is a fixed layer over the window: what could scroll sideways is the open section's own area.
 const open = document.getElementById('sov-main')!;
 expect(open.scrollWidth).toBe(open.clientWidth);
 const controls = [...sections.getByRole('link').elements(), screen.getByRole('button', { name: 'Close settings and go back' }).element()];
 // Twenty rows (#612, Voice #863, the Hermes row of #869, Tools' keys #1132, Business lines #1157, Add-ons #1367, Your voice #1481, Your profile #3418, Everything the Engine can do #3707) and the close button.
 expect(controls).toHaveLength(21);
 expect(controls.map(control => [control.textContent, ...tapArea(control)]).filter(([, width, height]) => Number(width) < 44 || Number(height) < 44)).toEqual([]);
});

// #612: the sidebar's groups, each under its name, and the breadcrumb naming the open page's group and the page itself.
test('the sections sit in their groups, and the breadcrumb names the group and the open page', async () => {
 await page.viewport(1440, 900);
 const screen = await account();
 const sections = screen.getByRole('navigation', { name: 'Settings sections' });
 expect(sections.getByRole('group').elements().map(group => group.getAttribute('aria-labelledby') && document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Company', 'Agents', 'Engine']);
 expect(sections.getByRole('group', { name: 'Engine' }).getByRole('link').elements().map(link => link.textContent)).toEqual(['Providers', 'Voice', "Tools' keys", 'Usage', 'Everything the Engine can do', 'Engine logs and system (advanced)']);
 expect(sections.getByRole('link').elements().slice(-5).map(link => link.textContent)).toEqual(['Backups', 'Your profile', 'Your account', 'Your voice', 'About']);
 const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('listitem');
 expect(crumbs.elements().map(crumb => crumb.textContent)).toEqual(['Settings', 'Your account']);
 await expect.element(crumbs.last()).toHaveAttribute('aria-current', 'page');
});

test('on a wide screen Settings float over the page; on a phone they cover it', async () => {
 await page.viewport(1440, 900);
 const screen = await account();
 const dialog = screen.getByRole('dialog').element().getBoundingClientRect();
 expect(dialog.left).toBeGreaterThan(0); expect(dialog.top).toBeGreaterThan(0); expect(dialog.right).toBeLessThan(1440);
 await page.viewport(390, 900);
 await expect.poll(() => { const box = screen.getByRole('dialog').element().getBoundingClientRect(); return [box.left, box.top, box.width, box.height]; }).toEqual([0, 0, 390, 900]);
});

// An Agent's page as the server draws its focus targets: the Settings tab and "All agents".
const agentFrame = (key = 0) => <Fragment key={key}><SettingsFrame slug="rs-learning" initialFocus="sov-tab-settings">
 <CloseButton/>
 <BackLink className="link-btn sov-back" id="sov-back" slug="rs-learning" agent="ag-2">All agents</BackLink>
 <div role="tablist"><button type="button" role="tab" id="sov-tab-settings" aria-selected="true">Settings</button></div>
</SettingsFrame></Fragment>;
const agentPage = () => render(agentFrame());

test('an Agent\'s page opens with the focus on its Settings tab', async () => {
 const screen = await agentPage();
 await expect.element(screen.getByRole('tab', { name: 'Settings' })).toHaveFocus();
});

// #2063: an address at a fragment of the page (the search box opens an Agent's Tools and skills group) keeps the
// fragment's focus; the Settings tab is the page's fallback when the address has none.
test('an address at a fragment keeps the fragment\'s focus over the page\'s Settings tab', async () => {
 const start = location.href;
 onTestFinished(() => history.replaceState(history.state, '', start));
 history.replaceState(history.state, '', '#set-h-tools');
 const screen = await render(<><SettingsFrame slug="rs-learning" initialFocus="sov-tab-settings">
  <CloseButton/>
  <div role="tablist"><button type="button" role="tab" id="sov-tab-settings" aria-selected="true">Settings</button></div>
  <h4 id="set-h-tools" tabIndex={-1}>Tools and skills</h4>
 </SettingsFrame></>);
 await expect.element(screen.getByRole('heading', { name: 'Tools and skills' })).toHaveFocus();
});

test('a row of the Agents list opens that Agent\'s page with the focus on its Settings tab, in the overlay already open', async () => {
 const list = <a href="#ag-2" id="sov-ag-ag-2">SEO</a>;
 const agent = <div role="tablist"><button type="button" role="tab" id="sov-tab-settings" aria-selected="true">Settings</button></div>;
 const screen = await render(<><SettingsFrame slug="rs-learning">{list}</SettingsFrame></>);
 const row = screen.getByRole('link', { name: 'SEO' });
 row.element().addEventListener('click', event => event.preventDefault());
 await row.click();
 await expect.element(row).toHaveFocus();
 await screen.rerender(<><SettingsFrame slug="rs-learning" initialFocus="sov-tab-settings">{agent}</SettingsFrame></>);
 await expect.element(screen.getByRole('tab', { name: 'Settings' })).toHaveFocus();
});

test('closing goes back to where the gear was pressed and leaves the gear its focus there, by the button and by Escape', async () => {
 const screen = await agentPage();
 for (const [index, close] of [() => screen.getByRole('button', { name: 'Close settings and go back' }).click(), () => userEvent.keyboard('{Escape}')].entries()) {
  // Each close is of an overlay opened afresh, as the gear opens it.
  push.mockReset();
  sessionStorage.setItem('gw-settings-from', JSON.stringify({ from: '/c/rs-learning/conversations/cv-1', focus: 'dp-settings' }));
  await screen.rerender(agentFrame(index + 1));
  await close();
  await expect.poll(() => push.mock.calls).toEqual([['/c/rs-learning/conversations/cv-1', { scroll: false }]]);
  expect(sessionStorage.getItem('gw-return-focus')).toBe('dp-settings');
  expect(sessionStorage.getItem('gw-settings-from')).toBeNull();
  sessionStorage.removeItem('gw-return-focus');
 }
});

// #2705: a modal dialog open over Settings (Add an account) takes its own Escape, even with the focus on the page behind it.
test('an Escape while a modal dialog is open over Settings closes that dialog only, wherever the focus is', async () => {
 await agentPage();
 const dialog = document.createElement('dialog');
 dialog.append(document.createElement('button'));
 document.body.append(dialog);
 onTestFinished(() => dialog.remove());
 dialog.showModal();
 (document.activeElement as HTMLElement | null)?.blur();
 document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
 await twoFrames();
 expect(push).not.toHaveBeenCalled();
 expect(document.querySelector('.sov')).not.toHaveClass('is-closing');
 dialog.close();
 document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
 await expect.poll(() => document.querySelector('.sov')?.classList.contains('is-closing')).toBe(true);
});

// #130: the overlay leaves with the dialog's exit (design-reference: sovClose) and returns only once it has run.
test('closing keeps the overlay in the page with its exit running, then takes it out and goes back, once', async () => {
 const screen = await agentPage();
 // The leave is timed on a fake clock (#501), and pressed and keyed in the page so no driver round trip runs inside it.
 fakeClock();
 (screen.getByRole('button', { name: 'Close settings and go back' }).element() as HTMLButtonElement).click();
 await vi.advanceTimersByTimeAsync(0);
 const overlay = document.querySelector<HTMLElement>('.sov')!;
 expect(overlay).toHaveClass('is-closing');
 // A section link pressed during the leave cannot move the page the leave is about to leave.
 expect(overlay.inert).toBe(true);
 expect(getComputedStyle(overlay).animationName).toBe('gw-modal-out');
 // A second way out during the leave adds nothing.
 document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
 await vi.advanceTimersByTimeAsync(189);
 expect(overlay).toHaveClass('is-closing');
 expect(push).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);
 expect(push.mock.calls).toEqual([['/c/rs-learning/chat', { scroll: false }]]);
 // useLeave marks the overlay gone and navigates in one callback; React draws it gone on its next render.
 await untilDrawn(() => document.querySelector<HTMLElement>('.sov-root')?.hidden === true, 'the overlay gone');
 await vi.advanceTimersByTimeAsync(1000);
 expect(push).toHaveBeenCalledOnce();
});

test('the place it was opened from is used once: the next close with none stored goes to the chat and focuses nothing', async () => {
 sessionStorage.setItem('gw-settings-from', JSON.stringify({ from: '/c/rs-learning/conversations/cv-1', focus: 'dp-settings' }));
 const screen = await agentPage();
 await screen.getByRole('button', { name: 'Close settings and go back' }).click();
 await expect.poll(() => push.mock.calls.length).toBe(1);
 sessionStorage.removeItem('gw-return-focus');
 await screen.rerender(agentFrame(1));
 await screen.getByRole('button', { name: 'Close settings and go back' }).click();
 await expect.poll(() => push.mock.calls.length).toBe(2);
 expect(push).toHaveBeenLastCalledWith('/c/rs-learning/chat', { scroll: false });
 expect(sessionStorage.getItem('gw-return-focus')).toBeNull();
});

// #3485: an opener Close did not use up (Settings left by the browser's Back) goes with the overlay: a later visit that
// records none closes to the chat.
test('Settings left by Back forget where they were opened from: the next visit with none stored closes to the chat', async () => {
 sessionStorage.setItem('gw-settings-from', JSON.stringify({ from: '/c/rs-learning/conversations/cv-1', focus: 'dp-settings' }));
 const screen = await agentPage();
 await screen.rerender(<div/>);
 await twoFrames();
 expect(sessionStorage.getItem('gw-settings-from')).toBeNull();
 await screen.rerender(agentFrame(1));
 await screen.getByRole('button', { name: 'Close settings and go back' }).click();
 await expect.poll(() => push.mock.calls).toEqual([['/c/rs-learning/chat', { scroll: false }]]);
});

test('moving from one place of the overlay to the other keeps where it was opened from', async () => {
 sessionStorage.setItem('gw-settings-from', JSON.stringify({ from: '/c/rs-learning/conversations/cv-1', focus: 'dp-settings' }));
 const screen = await agentPage();
 await screen.rerender(<>{agentFrame(0)}{agentFrame(1)}</>);
 await screen.rerender(agentFrame(1));
 await twoFrames();
 await screen.getByRole('button', { name: 'Close settings and go back' }).click();
 await expect.poll(() => push.mock.calls).toEqual([['/c/rs-learning/conversations/cv-1', { scroll: false }]]);
});

for (const [from, why] of [['/c/aleem/conversations/cv-9', 'another Company'], ['/c/rs-learning/settings?section=agents', 'the settings themselves']] as const) test(`closing to the chat instead of ${why} leaves no gear focus to take there`, async () => {
 sessionStorage.setItem('gw-settings-from', JSON.stringify({ from, focus: 'dp-settings' }));
 const screen = await agentPage();
 await screen.getByRole('button', { name: 'Close settings and go back' }).click();
 await expect.poll(() => push.mock.calls).toEqual([['/c/rs-learning/chat', { scroll: false }]]);
 expect(sessionStorage.getItem('gw-return-focus')).toBeNull();
});

test('an address stored before the focus was kept still closes to it, with no focus to return', async () => {
 sessionStorage.setItem('gw-settings-from', '/c/rs-learning/chat/ag-2');
 const screen = await agentPage();
 await screen.getByRole('button', { name: 'Close settings and go back' }).click();
 await expect.poll(() => push.mock.calls).toEqual([['/c/rs-learning/chat/ag-2', { scroll: false }]]);
 expect(sessionStorage.getItem('gw-return-focus')).toBeNull();
});

test('"All agents" goes to the Agents list, where that Agent\'s row takes the focus once', async () => {
 const screen = await agentPage();
 const link = screen.getByRole('link', { name: 'All agents', exact: true });
 await expect.element(link).toHaveAttribute('href', '/c/rs-learning/settings?section=agents');
 link.element().addEventListener('click', event => event.preventDefault());
 await link.click();
 expect(sessionStorage.getItem('gw-return-focus')).toBe('sov-ag-ag-2');
 const list = await render(<div><a href="#1" id="sov-ag-ag-1">Lead</a><a href="#2" id="sov-ag-ag-2">SEO</a><FocusReturn/></div>);
 await expect.element(list.getByRole('link', { name: 'SEO' })).toHaveFocus();
 expect(sessionStorage.getItem('gw-return-focus')).toBeNull();
 (document.activeElement as HTMLElement).blur();
 await list.rerender(<div><a href="#1" id="sov-ag-ag-1">Lead</a><a href="#2" id="sov-ag-ag-2">SEO</a><FocusReturn key="again"/></div>);
 await expect.element(list.getByRole('link', { name: 'SEO' })).not.toHaveFocus();
});

// #616: About names the installed version, lists What's new from the shipped release notes,
// newest first, and opens the licenses.
const about = (version?: string) => render(<>
 <SettingsChrome t={i18n().t} slug="rs-learning" companyName="RS Learning" role="viewer" readOnly section="about">
  <AboutSection t={i18n().t} locale={i18n().locale} version={version} entries={whatsNew}/>
 </SettingsChrome>
</>);

test('About shows the installed version, What\'s new from the release notes and the licenses', async () => {
 const screen = await about('0.4.2');
 await expect.element(screen.getByRole('heading', { name: 'About', exact: true, level: 3 })).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'page');
 await expect.element(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('Versiongtmworksv0.4.2');
 const notes = screen.getByRole('region', { name: 'What’s new' });
 // Every shipped entry is in the page, the earlier ones closed until asked for.
 const items = [...notes.element().querySelectorAll('li')];
 expect(items).toHaveLength(whatsNew.length);
 expect(notes.getByRole('listitem').elements()).toHaveLength(5);
 expect(items[0].textContent).toContain(whatsNew[0].en.title);
 expect(items[0].textContent).toContain(whatsNew[0].en.body);
 expect(items.at(-1)!.textContent).toContain(whatsNew.at(-1)!.en.title);
 // The newest few are shown; the earlier ones open from one control and close again.
 const older = notes.getByText(`${whatsNew.length - 5} earlier changes`);
 await expect.element(notes.getByText(whatsNew[5].en.title)).not.toBeVisible();
 await older.click();
 await expect.element(notes.getByText(whatsNew[5].en.title)).toBeVisible();
 await older.click();
 await expect.element(notes.getByText(whatsNew[5].en.title)).not.toBeVisible();
 const licenses = screen.getByRole('region', { name: 'Licenses' });
 await expect.element(licenses.getByRole('link', { name: /^gtmworks MIT License/ })).toHaveAttribute('href', '/licenses/gtmworks');
 await expect.element(licenses.getByRole('link', { name: /^Third-party notices/ })).toHaveAttribute('href', '/licenses/third-party');
 for (const link of licenses.getByRole('link').elements()) expect(link.getAttribute('target')).toBe('_blank');
});

test('About names a main build and a source build', async () => {
 const screen = await about('main');
 await expect.element(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('Versiongtmworksmain');
 await screen.rerender(<><AboutSection t={i18n().t} locale="en-US" entries={whatsNew}/></>);
 await expect.element(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('VersiongtmworksBuilt from source');
});
