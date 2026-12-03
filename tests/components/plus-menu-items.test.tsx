import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, MouseEvent } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { CallableAgentsProvider, ComposerPlaceProvider, MessageBox, type ComposerPlace } from '@/app/conversation-composer';
import { AppsSheetProvider, AppsButton } from '@/app/apps-sheet';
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
// The Engine's apps (one connected), which the menu's Connect apps line reads.
function engine(company: string) {
 vi.stubGlobal('fetch', vi.fn(async (input: string) => {
  if (input.startsWith(`/api/company-apps?company=${company}`)) return Response.json({ apps: [{ key: 'klaviyo', name: 'Klaviyo', mark: 'K', category: 'sales', state: 'connected', agents: [], use: '', can: '', words: 'Klaviyo' },
   { key: 'notion', name: 'Notion', mark: 'N', category: 'content', state: 'off', agents: [], use: '', can: '', words: 'Notion' }] });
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
 await screen.getByRole('button', { name: 'More: call someone, commands, attach' }).click();
 expect(screen.getByRole('menuitem', { name: /New channel/ }).elements()).toHaveLength(0);
 await expect.element(screen.getByRole('menuitem', { name: 'Connect apps Connect a new tool to an agent · 1 connected' })).toBeVisible();
 expect(screen.getByText('Model', { exact: true }).elements()).toHaveLength(0);
 expect(screen.getByRole('menuitemradio').elements()).toHaveLength(0);
});

const roles = [
 { who: 'a Member who is not the Owner has only the count, no Model and no New channel', place: role(false), id: 'b1', label: 'More: call someone, attach', sub: '1 connected' },
 { who: 'the Owner has the count with its line, no Model and no New channel', place: role(true), id: 'b3', label: 'More: call someone, commands, attach', sub: 'Connect a new tool to an agent · 1 connected' },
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
 await screen.getByRole('button', { name: 'إضافات: نادي حد، الأوامر، إرفاق' }).click();
 expect(screen.getByRole('menuitem', { name: /قناة/ }).elements()).toHaveLength(0);
 await expect.element(screen.getByRole('menuitem', { name: 'ربط التطبيقات وصّل أداة جديدة لوكيل · 1 متوصل' })).toBeVisible();
 expect(screen.getByText('الموديل', { exact: true }).elements()).toHaveLength(0);
});

// Only an Administrator adds an Agent (decision 0074, point 8), so "/agent" is theirs alone (#1202): Lead makes none for
// a Manager or a Contributor and keeps no request. The Commands are "/agent" alone, whatever Agents they see (#1097).
test('the Administrator\'s "Commands" lists /agent "Make a new agent" alone, and picking it puts it in the field', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000a6' }; engine(place.company);
 const screen = await composer(place);
 await screen.getByRole('button', { name: 'More: call someone, commands, attach' }).click();
 await expect.element(screen.getByText('Commands')).toBeVisible();
 const items = screen.getByRole('menuitem').elements().map(item => item.textContent);
 expect(items.filter(text => text?.includes('/'))).toEqual(['Make a new agent/agent']);
 await screen.getByRole('menuitem', { name: 'Make a new agent /agent' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('/agent ');
});

test('the Administrator\'s Arrow keys move from the Agents to /agent and on to the attach lines', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000a9' }; engine(place.company);
 const screen = await composer(place);
 await screen.getByRole('button', { name: 'More: call someone, commands, attach' }).click();
 const [lead, command, attach] = [screen.getByRole('menuitem', { name: 'Lead @Lead' }), screen.getByRole('menuitem', { name: 'Make a new agent /agent' }), screen.getByRole('menuitem', { name: 'Attach a file' })];
 await expect.element(lead).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}'); await expect.element(command).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}'); await expect.element(attach).toHaveFocus();
 await userEvent.keyboard('{ArrowUp}'); await expect.element(command).toHaveFocus();
});

test('a Member who is not an Administrator has no "Commands" and no /agent in the "+" menu', async () => {
 const place = { ...role(false), company: '10000000-0000-0000-0000-0000000000a7' }; engine(place.company);
 const screen = await composer(place);
 await screen.getByRole('button', { name: 'More: call someone, attach' }).click();
 await expect.element(screen.getByRole('menuitem', { name: 'Connect apps 1 connected' })).toBeVisible();
 await expect.element(screen.getByText('Commands')).not.toBeInTheDocument();
 expect(screen.getByRole('menuitem', { name: /\/agent/ }).elements()).toHaveLength(0);
});

test('in Arabic the Administrator\'s /agent reads «اعمل وكيل جديد»', async () => {
 const place = { ...role(true), company: '10000000-0000-0000-0000-0000000000a8' }; engine(place.company);
 const screen = await composer(place, 'ar');
 await screen.getByRole('button', { name: 'إضافات: نادي حد، الأوامر، إرفاق' }).click();
 await expect.element(screen.getByText('الأوامر')).toBeVisible();
 await expect.element(screen.getByRole('menuitem', { name: 'اعمل وكيل جديد /agent' })).toBeVisible();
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
