import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { AgentArchive } from '@/app/settings-agent-archive';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// The days' row of "Archive idle conversations" holds an input, a button and a unit: on a phone they stood beside "After",
// which was left 9px wide and drawn a letter a line.
test('on a phone the days\u2019 label stands on one line, over its controls, all inside the card', async () => {
 await page.viewport(390, 844);
 try {
  // As wide as the Agent panel leaves the card on a 390px phone.
  await render(<div className="gw"><div className="ag-page" style={{ width: 326 }}><AgentArchive agent="ag-archive-row" on days={30}/></div></div>);
  const label = () => document.querySelector<HTMLElement>('label[for="set-archive-days"]')!;
  await expect.poll(() => !!label()).toBe(true);
  const words = document.createRange(); words.selectNodeContents(label());
  expect(words.getClientRects()).toHaveLength(1);
  // The unit reads on one line too, under the field and its button, not three words high beside them.
  words.selectNodeContents(document.querySelector('#set-archive-unit')!);
  expect(words.getClientRects()).toHaveLength(1);
  const controls = document.querySelector('#set-archive-days')!.parentElement!.getBoundingClientRect();
  expect(controls.top).toBeGreaterThanOrEqual(label().getBoundingClientRect().bottom);
  expect(controls.right).toBeLessThanOrEqual(label().closest('.panel-card')!.getBoundingClientRect().right);
 } finally { await page.viewport(1280, 720); }
});

// Wide, the row's parts share the line with "After", and the unit was squeezed to a word a line beside the field.
test('at a computer’s width the days’ unit reads on one line', async () => {
 await page.viewport(1440, 900);
 try {
  await render(<div className="gw"><div className="ag-page"><div className="ag-panel" style={{ width: 1192 }}><AgentArchive agent="ag-archive-row-wide" on days={30}/></div></div></div>);
  await expect.poll(() => !!document.querySelector('#set-archive-unit')).toBe(true);
  const words = document.createRange(); words.selectNodeContents(document.querySelector('#set-archive-unit')!);
  expect(words.getClientRects()).toHaveLength(1);
 } finally { await page.viewport(1280, 720); }
});
