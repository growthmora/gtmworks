import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { CallableAgentsProvider, MessageBox, type CallableAgent } from '@/app/conversation-composer';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// #153, the composer's "+" menu (design-reference: plusMenuHTML, togglePlus, insertAtCaret, the menu's keys), in the
// approved order since #1608: Attach a file and Add a link first, then the Agents and Commands.
const agents = [{ id: 'a1', connection_id: 'c1', name: 'Lead' }, { id: 'a2', connection_id: 'c2', name: 'Reach' }];
const composer = (props: { attach?: boolean, seen?: CallableAgent[], language?: Language } = {}) => render(<div className="gw" style={{paddingTop: 480}}><div className="composer-area">
 <LanguageProvider language={props.language ?? 'en'}><CallableAgentsProvider agents={props.seen ?? agents}>
  <MessageBox placeholder="Write" send={async () => null} attach={props.attach}/>
 </CallableAgentsProvider></LanguageProvider>
</div><button type="button">Elsewhere</button></div>);

// A composer with no Company, or a Member who is not an Administrator, has no Commands (#1202): what an Administrator's
// menu holds is proven in tests/components/plus-menu-items.test.tsx.
test('the "+" button opens the menu above the composer, focused on its first entry, and closes it again; its label names what the menu holds', async () => {
 const screen = await composer();
 const plus = screen.getByRole('button', { name: 'More: attach, call someone' });
 await expect.element(plus).toHaveAttribute('aria-expanded', 'false');
 await expect.element(plus).toHaveAttribute('aria-haspopup', 'menu');
 await plus.click();
 await expect.element(plus).toHaveAttribute('aria-expanded', 'true');
 const menu = screen.getByRole('menu', { name: 'More' });
 await expect.element(menu).toBeVisible();
 await expect.element(screen.getByRole('menuitem', { name: 'Attach a file' })).toHaveFocus();
 await expect.element(screen.getByText('Commands')).not.toBeInTheDocument();
 expect(screen.getByRole('menuitem').elements().map(item => item.textContent)).toEqual(['Attach a file', 'Lead@Lead', 'Reach@Reach']);
 const [menuBox, composerBox] = [menu.element().getBoundingClientRect(), menu.element().closest('.composer')!.getBoundingClientRect()];
 expect(menuBox.bottom).toBeLessThanOrEqual(composerBox.top);
 await plus.click();
 await expect.element(plus).toHaveAttribute('aria-expanded', 'false');
 await expect.element(menu).not.toBeInTheDocument();
 await expect.element(plus).toHaveFocus();
});

test('with nobody to call and no Commands the label names attach only, and the menu opens on it with no separator before it', async () => {
 const screen = await composer({ seen: [] });
 await screen.getByRole('button', { name: 'More: attach' }).click();
 await expect.element(screen.getByText('Call an agent')).not.toBeInTheDocument();
 await expect.element(screen.getByText('Commands')).not.toBeInTheDocument();
 expect(screen.getByRole('menu').element().querySelector('[role="separator"]')).toBeNull();
 await expect.element(screen.getByRole('menuitem', { name: 'Attach a file' })).toHaveFocus();
});

test('in Arabic the menu speaks the reference\'s words', async () => {
 const screen = await composer({ language: 'ar' });
 await screen.getByRole('button', { name: 'إضافات: إرفاق، نادي حد' }).click();
 await expect.element(screen.getByRole('menu', { name: 'إضافات' })).toBeVisible();
 await expect.element(screen.getByText('نادي وكيل')).toBeVisible();
 await expect.element(screen.getByText('الأوامر')).not.toBeInTheDocument();
});

test('picking an entry closes the menu and puts its text at the caret, one space after it and one before when needed, and the field takes the focus', async () => {
 const screen = await composer();
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'hello world');
 (field.element() as HTMLTextAreaElement).setSelectionRange(5, 5);
 await screen.getByRole('button', { name: 'More: attach, call someone' }).click();
 await screen.getByRole('menuitem', { name: 'Reach @Reach' }).click();
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(field).toHaveValue('hello @Reach  world');
 await expect.element(field).toHaveFocus();
 const area = field.element() as HTMLTextAreaElement;
 expect([area.selectionStart, area.selectionEnd]).toEqual([13, 13]);
 await screen.getByRole('button', { name: 'More: attach, call someone' }).click();
 await screen.getByRole('menuitem', { name: 'Lead @Lead' }).click();
 await expect.element(field).toHaveValue('hello @Reach @Lead  world');
 await expect.element(field).toHaveFocus();
 expect([area.selectionStart, area.selectionEnd]).toEqual([19, 19]);
 await userEvent.keyboard('x');
 await expect.element(field).toHaveValue('hello @Reach @Lead x world');
});

test('the menu opens on Attach a file, Arrow Down and Up move through the entries and wrap, Home and End jump to the ends, Escape closes and gives the focus back to "+", Tab closes, and a click outside closes', async () => {
 const screen = await composer();
 const plus = screen.getByRole('button', { name: 'More: attach, call someone' });
 const [attach, lead, reach] = [screen.getByRole('menuitem', { name: 'Attach a file' }), screen.getByRole('menuitem', { name: 'Lead @Lead' }), screen.getByRole('menuitem', { name: 'Reach @Reach' })];
 await plus.click();
 await expect.element(attach).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}'); await expect.element(lead).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}'); await expect.element(reach).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}'); await expect.element(attach).toHaveFocus();
 await userEvent.keyboard('{ArrowUp}'); await expect.element(reach).toHaveFocus();
 await userEvent.keyboard('{ArrowUp}'); await expect.element(lead).toHaveFocus();
 await userEvent.keyboard('{Home}'); await expect.element(attach).toHaveFocus();
 await userEvent.keyboard('{End}'); await expect.element(reach).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(plus).toHaveFocus();
 await expect.element(plus).toHaveAttribute('aria-expanded', 'false');

 await plus.click();
 await expect.element(attach).toHaveFocus();
 await userEvent.keyboard('{Tab}');
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(plus).toHaveAttribute('aria-expanded', 'false');

 await plus.click();
 await expect.element(screen.getByRole('menu')).toBeVisible();
 await screen.getByRole('button', { name: 'Elsewhere' }).click();
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(plus).toHaveAttribute('aria-expanded', 'false');
});


// #1603: a long name is cut on the page, not in the row's name: its accessible name and title hold it whole, and
// choosing it types the full handle.
test('an Agent with a long name keeps the full name in its row\'s accessible name and title, and choosing it types the full @ handle', async () => {
 const long = 'Follow-up Nudge 📌 متابعة العملاء';
 const screen = await composer({ seen: [{ id: 'a3', connection_id: 'c3', name: long }] });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await screen.getByRole('button', { name: 'More: attach, call someone' }).click();
 const row = screen.getByRole('menuitem', { name: `${long} @${long}` });
 await expect.element(row).toHaveAttribute('title', long);
 await row.click();
 await expect.element(field).toHaveValue(`@${long} `);
});
