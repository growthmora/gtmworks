import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { walkMenu } from '@/lib/menu-keys';

// #5176: the keys of an open menu, which every menu of the app reads from lib/menu-keys.
const rows = ['Ads Analyst', 'Arabic Copywriter', 'Copywriter', 'Newsletter Editor', 'Video Producer', 'Video Editor', 'أحمد', 'No one yet'];
const press = vi.fn(), heard = vi.fn();
const menu = async (across = false) => {
 press.mockClear(); heard.mockClear();
 const screen = await render(<div onKeyDown={event => { if (!event.defaultPrevented) heard(event.key); }}>
  <div role="menu" aria-label="Agent" onKeyDown={event => walkMenu(event, '[role="menuitem"]', across)}>
   <input aria-label="Find"/>
   {rows.map(row => <button key={row} type="button" role="menuitem" className="menu__item" onClick={() => press(row)}><span aria-hidden="true">V</span><span className="menu__t">{row}</span></button>)}
  </div></div>);
 (screen.getByRole('menuitem', { name: 'No one yet' }).element() as HTMLElement).focus();
 return screen;
};
const at = () => document.activeElement?.querySelector('.menu__t')?.textContent ?? document.activeElement?.getAttribute('aria-label');
const rest = () => new Promise(done => setTimeout(done, 750));

test('typed letters go to the row they name, a word of it too, and begin again after a pause', async () => {
 await menu();
 await userEvent.keyboard('vid');
 expect(at()).toBe('Video Producer');
 await userEvent.keyboard('eo e');
 expect(at()).toBe('Video Editor');
 await rest();
 // A row whose name starts with the letters comes before one that only has a word starting with them.
 await userEvent.keyboard('cop');
 expect(at()).toBe('Copywriter');
 await rest();
 await userEvent.keyboard('prod');
 expect(at()).toBe('Video Producer');
 await rest();
 // The browser driver has no Arabic keyboard: the presses are sent as one makes them.
 for (const key of ['ا', 'ح', 'م']) document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
 expect(at()).toBe('أحمد');
 // None of them pressed a row, nor went on to the page, whose own letters (N, a new chat) stay quiet.
 expect(press).not.toHaveBeenCalled();
 expect(heard).not.toHaveBeenCalled();
});

test('the same letter again goes to the next row it names, round the end, and letters no row has move nothing', async () => {
 await menu();
 await userEvent.keyboard('v');
 expect(at()).toBe('Video Producer');
 await userEvent.keyboard('v');
 expect(at()).toBe('Video Editor');
 await userEvent.keyboard('v');
 expect(at()).toBe('Video Producer');
 await rest();
 await userEvent.keyboard('zq');
 expect(at()).toBe('Video Producer');
 expect(heard).not.toHaveBeenCalled();
});

test('the arrows, Home, End, Enter and Space do what they did, and a field in the menu keeps its letters', async () => {
 const screen = await menu();
 await userEvent.keyboard('{ArrowDown}');
 expect(at()).toBe('Ads Analyst');
 await userEvent.keyboard('{ArrowUp}{Home}{ArrowDown}');
 expect(at()).toBe('Arabic Copywriter');
 await userEvent.keyboard('{ArrowRight}');
 expect(at()).toBe('Arabic Copywriter');
 await userEvent.keyboard('{End} ');
 expect(press).toHaveBeenLastCalledWith('No one yet');
 await userEvent.keyboard('{Home}{Enter}');
 expect(press).toHaveBeenLastCalledWith('Ads Analyst');
 await userEvent.type(screen.getByRole('textbox', { name: 'Find' }), 'video');
 await expect.element(screen.getByRole('textbox', { name: 'Find' })).toHaveValue('video');
 expect(at()).toBe('Find');
});

test('a menu laid across takes the arrows beside too', async () => {
 await menu(true);
 await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}');
 expect(at()).toBe('Ads Analyst');
});

test('letters that name no row are read on the other keyboard, Arabic or Latin (#5334)', async () => {
 await menu();
 const typed = (letters: string[]) => { for (const key of letters) document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
 typed(['ؤ', 'خ', 'ح']);
 expect(at()).toBe('Copywriter');
 await rest();
 // The keys of «أحمد», which the search reads as «احمد».
 await userEvent.keyboard('hpl');
 expect(at()).toBe('أحمد');
 expect(heard).not.toHaveBeenCalled();
});
