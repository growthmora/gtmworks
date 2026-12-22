import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { MoreMenu } from '@/app/more-menu';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

// #4072: a menu opened from its button inside a part that scrolls (the Chats side panel) was cut by it, its words without
// their first letters and its last choices under the window's edge.
const items = ['Pin', 'Mark as unread', 'Snooze…', 'Labels…', 'Rename the conversation', 'Copy link', 'Done'].map(label => ({ key: label, icon: 'pin' as const, label, run: () => {} }));
const seen = (element: Element) => {
 const box = element.getBoundingClientRect();
 const top = document.elementFromPoint(box.left + 4, box.top + box.height / 2);
 return box.top >= 0 && box.left >= 0 && box.bottom <= window.innerHeight && box.right <= window.innerWidth && !!top && (element.contains(top) || top.contains(element));
};
afterEach(async () => { await page.viewport(1280, 800); });

test('every choice of a menu opened in a narrow part that scrolls, at the window\'s bottom, can be seen and pressed', async () => {
 await page.viewport(1000, 600);
 const screen = await render(<div className="gw" style={{ position: 'fixed', left: 0, bottom: 0, width: 120, height: 200, overflow: 'auto' }}>
  <div style={{ paddingTop: 150, paddingLeft: 40 }}><MoreMenu label="More: Ad copy" items={items}/></div>
 </div>);
 await screen.getByRole('button', { name: 'More: Ad copy' }).click();
 for (const item of items) {
  const choice = screen.getByRole('menuitem', { name: item.label });
  await expect.element(choice).toBeVisible();
  await expect.poll(() => seen(choice.element())).toBe(true);
 }
 // The keyboard is on the first choice, and Escape gives it back to the button.
 await expect.element(screen.getByRole('menuitem', { name: 'Pin' })).toHaveFocus();
 (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
 await expect.element(screen.getByRole('button', { name: 'More: Ad copy' })).toHaveFocus();
});

// #4138: a list sorted again under an open menu (a Conversation that answers goes first) moves the row in the page, and
// the browser closes whatever hung in it: the menu vanished under the person's hand, its keyboard with it.
test('a menu stays open, with the keyboard where it was, when its row moves in the list', async () => {
 const list = (order: string[]) => <ul className="gw">{order.map(name => <li key={name} className="row"><a href="#row">{name}</a><MoreMenu area=".row" label={`More: ${name}`} items={items}/></li>)}</ul>;
 const screen = await render(list(['Three', 'Two', 'One']));
 (screen.getByRole('link', { name: 'Two' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Shift>}{F10}{/Shift}');
 await expect.element(screen.getByRole('menuitem', { name: 'Pin' })).toHaveFocus();
 await screen.rerender(list(['Two', 'Three', 'One']));
 await screen.rerender(list(['One', 'Three', 'Two']));
 await expect.element(screen.getByRole('menuitem', { name: 'Pin' })).toHaveFocus();
 await userEvent.keyboard('{End}');
 for (const order of [['Two', 'One', 'Three'], ['One', 'Three', 'Two'], ['Three', 'Two', 'One']]) {
  await screen.rerender(list(order));
  await expect.element(screen.getByRole('menuitem', { name: 'Done' }), { timeout: 1500 }).toHaveFocus();
 }
 await userEvent.keyboard('{ArrowDown}');
 await expect.element(screen.getByRole('menuitem', { name: 'Pin' })).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('link', { name: 'Two' })).toHaveFocus();
});
