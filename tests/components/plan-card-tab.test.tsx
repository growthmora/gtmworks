import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { userEvent, page } from 'vitest/browser';
import { openInNewTabs, start } from '@/addons/plan-board/public/page/card-tab.js';
import { held as board } from '@/addons/plan-board/public/page/state.js';

// #5418: Ctrl or Cmd with a press, or the wheel, on a Plan card opens it in a browser tab at its address in gtmworks, and
// the board takes no press of it.
// The board's state, which its areas fill as they are read.
const held = board as Record<string, unknown>;
const opened = vi.fn();
const heard = vi.fn();
const base = document.createElement('base');
base.href = '/c/acme/plan/addon/';
const address = (card: string) => [`${location.origin}/c/acme/plan/c/${card}`, '_blank', 'noopener'];
beforeAll(() => { document.head.append(base); vi.spyOn(window, 'open').mockImplementation(opened); start(); });
afterAll(() => { base.remove(); vi.restoreAllMocks(); });
beforeEach(() => {
 opened.mockClear(); heard.mockClear();
 held.dragged = false;
 held.board = { lists: [{ cards: [{ id: 'c1' }, { id: 'm1', mirrorOf: 'x', mirror: { id: 'far' } }, { id: 'h1', mirrorOf: 'y', mirror: { hidden: true } }, { id: 'pending-1' }] }] };
 document.body.innerHTML = `<div id="canvas">
  <ul><li class="card" data-card="c1"><button class="front-complete front-act" role="checkbox" aria-label="Done"></button><span>Front</span><button class="front-edit" aria-label="Edit">e</button></li>
  <li class="card" data-card="m1">Mirror</li><li class="card" data-card="h1">Hidden</li><li class="card" data-card="pending-1">Unsaved</li></ul>
  <ul><li class="cal-card" data-card-id="c1"><button class="cal-open">Day</button></li></ul>
  <table><tbody><tr data-row="c1"><th><button class="row-name">Row</button></th></tr></tbody></table>
  <div class="board-map"><button class="map-pin" data-key="c1">Pin</button></div></div>`;
 // What the board itself does with a press: card-beside.js closes the open card from the document, a front opens its own.
 document.body.onclick = heard;
});
const at = (text: string) => page.getByText(text, { exact: true }).element();

test.each(['Front', 'Day', 'Row', 'Pin'])('Ctrl, Cmd and the wheel on %s open the card at gtmworks\'s address, and the board hears none', async on => {
 await userEvent.click(at(on), { modifiers: ['Control'] });
 await userEvent.click(at(on), { modifiers: ['Meta'] });
 await userEvent.click(at(on), { button: 'middle' });
 expect(opened.mock.calls).toEqual([address('c1'), address('c1'), address('c1')]);
 expect(heard).not.toHaveBeenCalled();
});

test('a mirror opens the card it shows', async () => {
 await userEvent.click(at('Mirror'), { modifiers: ['Control'] });
 expect(opened.mock.calls).toEqual([address('far')]);
});

test('a plain press, Shift, a card\'s own controls, a card not theirs or not saved, and a carried card do what they did', async () => {
 await userEvent.click(at('Front'));
 await userEvent.click(at('Front'), { modifiers: ['Shift'] });
 await userEvent.click(at('Front'), { modifiers: ['Control', 'Shift'] });
 await userEvent.click(page.getByRole('checkbox', { name: 'Done' }).element(), { modifiers: ['Control'] });
 await userEvent.click(page.getByRole('button', { name: 'Edit' }).element(), { modifiers: ['Control'] });
 await userEvent.click(at('Hidden'), { modifiers: ['Control'] });
 await userEvent.click(at('Unsaved'), { modifiers: ['Control'] });
 expect(opened).not.toHaveBeenCalled();
 expect(heard).toHaveBeenCalledTimes(7);
 // Let go after being carried: nothing opens, here or in a tab.
 heard.mockClear(); held.dragged = true;
 await userEvent.click(at('Front'), { modifiers: ['Control'] });
 expect(opened).not.toHaveBeenCalled();
 expect(heard).not.toHaveBeenCalled();
});

test('the wheel pressed over a card starts no scrolling by the pointer, and elsewhere it may', () => {
 const down = (on: Element) => { const event = new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true }); on.dispatchEvent(event); return event.defaultPrevented; };
 expect(down(at('Front'))).toBe(true);
 expect(down(document.querySelector('#canvas')!)).toBe(false);
});

test('a Company view\'s link to a card opens gtmworks\'s address too', async () => {
 openInNewTabs((target: Element) => /^c\/(.+)$/.exec(target.closest('a')?.getAttribute('href') ?? '')?.[1]);
 document.body.innerHTML = '<a href="c/c9">Linked</a>';
 await userEvent.click(at('Linked'), { modifiers: ['Control'] });
 await userEvent.click(at('Linked'), { button: 'middle' });
 expect(opened.mock.calls).toEqual([address('c9'), address('c9')]);
});
