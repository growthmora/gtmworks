import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/agents-place.css';

// A row of tabs that scrolls sideways hides its scrollbar, so the row itself says that it holds more: it fades at the side
// where it does. On a phone an Agent's page was cut exactly between its sixth tab and its seventh.
const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
const more = (strip: Element) => { const { getPropertyValue } = getComputedStyle(strip); return ['--gw-more-before', '--gw-more-after'].map(name => Math.round(parseFloat(getPropertyValue.call(getComputedStyle(strip), name)))); };
const tabs = (count: number) => render(<div className="gw"><div className="ag-tabs" style={{ width: 360 }}>{Array.from({ length: count }, (_, at) => <a key={at} className="ag-tab" href="#x">{`Tab number ${at + 1}`}</a>)}</div></div>);

test('a strip fades at the side where it holds more, and one that fits not at all', async () => {
 await page.viewport(390, 844);
 const screen = await tabs(9), strip = screen.container.querySelector('.ag-tabs')!;
 await frames();
 expect(more(strip)).toEqual([0, 48]);
 strip.scrollLeft = (strip.scrollWidth - strip.clientWidth) / 2; await frames();
 expect(more(strip)).toEqual([48, 48]);
 strip.scrollLeft = strip.scrollWidth; await frames();
 expect(more(strip)).toEqual([48, 0]);
 await screen.unmount();
 const short = await tabs(2); await frames();
 expect(more(short.container.querySelector('.ag-tabs')!)).toEqual([0, 0]);
});
