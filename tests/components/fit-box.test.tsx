import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { MessageBox } from '@/app/conversation-composer';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// An iPhone before iOS 26.2 does not know `field-sizing`: the chat's box stayed one line high however long the message.
const older = () => { const sheet = document.createElement('style'); sheet.dataset.older = ''; sheet.textContent = 'textarea { field-sizing: fixed !important; }'; document.head.append(sheet); };
afterEach(() => { document.querySelectorAll('[data-older]').forEach(sheet => sheet.remove()); });
const long = 'Good morning, I need a content plan for the month of Ramadan for the restaurants client, three posts and reels a week, with a budget of 15,000 EGP. Start with the first week and send me the captions before you design';
const drawn = (width: number, placeholder: string) => <div className="gw" style={{ width }}><MessageBox placeholder={placeholder} send={async () => null}/></div>;
const whole = (area: HTMLTextAreaElement) => area.scrollHeight <= area.clientHeight;

test('where the browser does not size a box by its words, the chat\'s box grows with them, takes other lines at another width, and goes back', async () => {
 older();
 const screen = await render(drawn(366, 'Write'));
 const field = screen.getByRole('textbox', { name: 'Message' }); const area = field.element() as HTMLTextAreaElement;
 await expect.poll(() => area.clientHeight).toBe(44);

 await field.fill(long);
 await expect.poll(() => area.clientHeight).toBeGreaterThan(88); expect(whole(area)).toBe(true);
 const upright = area.clientHeight;
 await screen.rerender(drawn(700, 'Write'));
 await expect.poll(() => area.clientHeight).toBeLessThan(upright); expect(whole(area)).toBe(true);
 await field.fill(`${long}\n`.repeat(6));
 // Past its limit it scrolls inside itself, as it does where the browser sizes it.
 await expect.poll(() => area.clientHeight).toBe(200);
 await field.fill('');
 await expect.poll(() => area.clientHeight).toBe(44);

});

test('a hint of two lines is read whole in an empty box', async () => {
 older();
 const screen = await render(drawn(366, 'e.g. I want someone to follow up on WhatsApp leads'));
 const area = screen.getByRole('textbox', { name: 'Message' }).element() as HTMLTextAreaElement;
 await expect.poll(() => area.clientHeight).toBeGreaterThan(60); expect(whole(area)).toBe(true);
});
