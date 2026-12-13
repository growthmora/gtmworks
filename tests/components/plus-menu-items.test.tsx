import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, MouseEvent } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { CallableAgentsProvider, ComposerPlaceProvider, MessageBox, type ComposerPlace } from '@/app/conversation-composer';
import { AppsSheetProvider, AppsButton } from '@/app/apps-sheet';
import { ReadAloudPlace } from '@/app/read-aloud';
import { ToastHost } from '@/app/toast';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';

// #158, the "+" menu's Connect apps line (design-reference: plusMenuHTML). Its Model line left with #1095, a Conversation
// runs on its Agent's model, and its New channel line with Channels (#922): no Role has one.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/c1', useSearchParams: () => null }));
vi.mock('@/lib/link', () => ({
 default: ({ onClick, ...props }: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))} onClick={(event: MouseEvent<HTMLAnchorElement>) => { onClick?.(event); event.preventDefault(); }}/>,
 pageBeingOpened: () => null,
}));
afterEach(() => { vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const role = (owner: boolean): ComposerPlace => ({ company, owner });
// The Engine's apps (one connected), which the menu's Connect apps line reads, read for the person the Shell draws (#3252).
function engine(company: string, klaviyo = 'connected', notion = 'off') {
 vi.stubGlobal('fetch', vi.fn(async (input: string) => {
  if (input.startsWith(`/api/company-apps?company=${company}`)) return Response.json({ apps: [{ key: 'klaviyo', name: 'Klaviyo', mark: 'K', category: 'sales', state: klaviyo, agents: [], use: '', can: '', words: 'Klaviyo' },
   { key: 'notion', name: 'Notion', mark: 'N', category: 'content', state: notion, agents: [], use: '', can: '', words: 'Notion' }], person: 'p1' });
  return new Response(null, { status: 404 });
 }));
}
// Each test reads its own Company, as the apps are kept per Company once read. The Shell draws the apps sheet around
// the page, with the sidebar's Connect apps button.
const composer = (place: ComposerPlace, language: Language = 'en') => render(<div className="gw" style={{ paddingTop: 520 }}><div className="composer-area">
 <LanguageProvider language={language}><AppsSheetProvider company={place.company} person="p1" owner={place.owner} rtl={language === 'ar'}><CallableAgentsProvider agents={[{ id: 'a1', connection_id: 'c1', name: 'Lead' }]}><ComposerPlaceProvider place={place}>
  <AppsButton/><MessageBox placeholder="Write" send={async () => null}/><ToastHost/>
 </ComposerPlaceProvider></CallableAgentsProvider></AppsSheetProvider></LanguageProvider>
</div></div>);

test('the Owner gets Connect apps with its count, no Model and no New channel', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000a1' }; engine(place.company);
 const screen = await composer(place);
 await screen.getByRole('button', { name: 'More: attach, connect apps, call someone, commands' }).click();
 expect(screen.getByRole('menuitem', { name: /New channel/ }).elements()).toHaveLength(0);
 await expect.element(screen.getByRole('menuitem', { name: 'Connect apps Connect a new tool to an agent · 1 connected' })).toBeVisible();
 expect(screen.getByText('Model', { exact: true }).elements()).toHaveLength(0);
 expect(screen.getByRole('menuitemradio').elements()).toHaveLength(0);
});

const roles = [
 { who: 'a Member who is not the Owner has only the count, no Model and no New channel', place: role(false), id: 'b1', label: 'More: attach, connect apps, call someone', sub: '1 connected' },
 { who: 'the Owner has the count with its line, no Model and no New channel', place: role(true), id: 'b3', label: 'More: attach, connect apps, call someone, commands', sub: 'Connect a new tool to an agent · 1 connected' },
];
test.each(roles)('$who', async ({ place, id, label, sub }) => {
 const company = `10000000-0000-0000-0000-0000000000${id}`; engine(company);
 const screen = await composer({ ...place, company });
 await screen.getByRole('button', { name: label }).click();
 await expect.element(screen.getByRole('menuitem', { name: `Connect apps ${sub}` })).toBeVisible();
 expect(screen.getByRole('menuitem', { name: /New channel/ }).elements()).toHaveLength(0);
 expect(screen.getByRole('menuitemradio').elements()).toHaveLength(0);
});

test('in Arabic the lines speak the reference\'s words', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000a4' }; engine(place.company);
 const screen = await composer(place, 'ar');
 await screen.getByRole('button', { name: 'إضافات: إرفاق، ربط التطبيقات، نادي حد، الأوامر' }).click();
 expect(screen.getByRole('menuitem', { name: /قناة/ }).elements()).toHaveLength(0);
 await expect.element(screen.getByRole('menuitem', { name: 'ربط التطبيقات وصّل أداة جديدة لوكيل · 1 متوصل' })).toBeVisible();
 expect(screen.getByText('الموديل', { exact: true }).elements()).toHaveLength(0);
});

// Only an Administrator adds an Agent (decision 0074, point 8), so "/agent" is theirs alone (#1202): Lead makes none for
// a Manager or a Contributor and keeps no request. The Commands are "/agent" alone, whatever Agents they see (#1097).
test('the Administrator\'s "Commands" lists /agent "Make a new agent" alone, and picking it puts it in the field', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000a6' }; engine(place.company);
 const screen = await composer(place);
 await screen.getByRole('button', { name: 'More: attach, connect apps, call someone, commands' }).click();
 await expect.element(screen.getByText('Commands')).toBeVisible();
 const items = screen.getByRole('menuitem').elements().map(item => item.textContent);
 expect(items.filter(text => text?.includes('/'))).toEqual(['Make a new agent/agent']);
 await screen.getByRole('menuitem', { name: 'Make a new agent /agent' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('/agent ');
});

test('the Administrator\'s Arrow keys move from Attach a file to Connect apps, the Agents and on to /agent', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000a9' }; engine(place.company);
 const screen = await composer(place);
 await screen.getByRole('button', { name: 'More: attach, connect apps, call someone, commands' }).click();
 const [attach, apps, lead, command] = [screen.getByRole('menuitem', { name: 'Attach a file' }), screen.getByRole('menuitem', { name: /^Connect apps/ }), screen.getByRole('menuitem', { name: 'Lead @Lead' }), screen.getByRole('menuitem', { name: 'Make a new agent /agent' })];
 await expect.element(attach).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}'); await expect.element(apps).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}'); await expect.element(lead).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}'); await expect.element(command).toHaveFocus();
 await userEvent.keyboard('{ArrowUp}'); await expect.element(lead).toHaveFocus();
});

test('a Member who is not an Administrator has no "Commands" and no /agent in the "+" menu', async () => {
 const place = { ...role(false), company: '10000000-0000-0000-0000-0000000000a7' }; engine(place.company);
 const screen = await composer(place);
 await screen.getByRole('button', { name: 'More: attach, connect apps, call someone' }).click();
 await expect.element(screen.getByRole('menuitem', { name: 'Connect apps 1 connected' })).toBeVisible();
 await expect.element(screen.getByText('Commands')).not.toBeInTheDocument();
 expect(screen.getByRole('menuitem', { name: /\/agent/ }).elements()).toHaveLength(0);
});

test('in Arabic the Administrator\'s /agent reads «اعمل وكيل جديد»', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000a8' }; engine(place.company);
 const screen = await composer(place, 'ar');
 await screen.getByRole('button', { name: 'إضافات: إرفاق، ربط التطبيقات، نادي حد، الأوامر' }).click();
 await expect.element(screen.getByText('الأوامر')).toBeVisible();
 await expect.element(screen.getByRole('menuitem', { name: 'اعمل وكيل جديد /agent' })).toBeVisible();
});

// #1608, #2707 (design-reference-conversation: "The + menu"): the product's own rows come first, Attach a file, Add a link
// and Connect apps, the Agents and Commands follow after a line, and Read replies aloud stays last.
test('the "+" menu orders Attach a file, Add a link, Connect apps, Call an agent, Commands, Read replies aloud', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000aa' }; engine(place.company);
 const screen = await render(<div className="gw" style={{ paddingTop: 520 }}><div className="composer-area">
  <LanguageProvider language="en"><AppsSheetProvider company={place.company} person="p1" owner={place.owner} rtl={false}><ReadAloudPlace where={{ company: place.company, conversation: 'c1', person: 'p1', slug: 'rs-learning', agent: { id: 'a1', name: 'Lead' } }}><ComposerPlaceProvider place={place}>
   <CallableAgentsProvider agents={[{ id: 'a1', connection_id: 'c1', name: 'Lead' }]}><MessageBox placeholder="Write" anyFile agent="Lead" send={async () => null}/><ToastHost/></CallableAgentsProvider>
  </ComposerPlaceProvider></ReadAloudPlace></AppsSheetProvider></LanguageProvider>
 </div></div>);
 await screen.getByRole('button', { name: 'More: attach, add a link, connect apps, call someone, commands' }).click();
 await expect.element(screen.getByRole('menuitem', { name: /^Connect apps/ })).toBeVisible();
 await expect.element(screen.getByRole('menuitemcheckbox', { name: /Read replies aloud/ })).toBeVisible();
 const menu = screen.getByRole('menu').element();
 expect([...menu.querySelectorAll<HTMLElement>('.menu__item')].map(item => item.querySelector('.menu__t')?.firstChild?.textContent))
  .toEqual(['Attach a file', 'Add a link', 'Connect apps', 'Lead', 'Make a new agent', 'Read replies aloud']);
});

// #1608: a Member with no Agent to call and no Commands still sees Attach first, and no separator is drawn for rows that
// are not there.
test('with nobody to call and no Commands a Member\'s menu opens on Attach with no separator, then Connect apps', async () => {
 const place = { ...role(false), company: '10000000-0000-0000-0000-0000000000ab' }; engine(place.company);
 const screen = await render(<div className="gw" style={{ paddingTop: 520 }}><div className="composer-area">
  <LanguageProvider language="en"><AppsSheetProvider company={place.company} person="p1" owner={place.owner} rtl={false}><ComposerPlaceProvider place={place}>
   <CallableAgentsProvider agents={[]}><MessageBox placeholder="Write" anyFile agent="Lead" send={async () => null}/><ToastHost/></CallableAgentsProvider>
  </ComposerPlaceProvider></AppsSheetProvider></LanguageProvider>
 </div></div>);
 await screen.getByRole('button', { name: 'More: attach, add a link, connect apps' }).click();
 await expect.element(screen.getByRole('menuitem', { name: /^Attach a file/ })).toHaveFocus();
 await expect.element(screen.getByRole('menuitem', { name: /^Connect apps/ })).toBeVisible();
 expect(screen.getByRole('menu').element().querySelector('[role="separator"]')).toBeNull();
});

// #202 (design-reference: the open-apps case and the apps sheet's close): Connect apps opens the sheet over the page,
// with the same count as the sidebar's button, and closing it gives the keyboard back to "+".
test('Connect apps closes the menu and opens the sheet with focus in its search, keeps the message, and closing gives the focus back to "+"', async () => {
 const place = { ...role(false), company: '10000000-0000-0000-0000-0000000000a5' }; engine(place.company);
 const screen = await composer(place);
 await screen.getByRole('textbox', { name: 'Message' }).fill('Half a thought');
 await expect.element(screen.getByRole('button', { name: 'Connect apps 1 connected' })).toBeVisible();
 await screen.getByRole('button', { name: /^More:/ }).click();
 await screen.getByRole('menuitem', { name: 'Connect apps 1 connected' }).click();
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
 await expect.element(screen.getByRole('searchbox')).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => document.querySelector('dialog.apps-sheet')).toBeNull();
 await expect.element(screen.getByRole('button', { name: /^More:/ })).toHaveFocus();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Half a thought');
});

// #2513: while an app's test has not answered the menu names no connected number.
test('the "+" menu\'s Connect apps line names no connected number while an app is being checked', async () => {
 const place = { ...role(false), company: '10000000-0000-0000-0000-0000000000ac' }; engine(place.company, 'checking', 'waiting');
 const screen = await composer(place);
 await screen.getByRole('button', { name: 'More: attach, connect apps, call someone' }).click();
 // The read is loaded once the waiting app is told; only then is the connected number's absence proved.
 await expect.element(screen.getByRole('menuitem', { name: /^Connect apps.*1 waiting for a sign-in/ })).toBeVisible();
 expect(screen.getByText('connected').elements()).toHaveLength(0);
});
