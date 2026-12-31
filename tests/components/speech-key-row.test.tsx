import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { SpeechToText } from '@/app/settings-models';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// A speech-to-text provider with a key holds two controls, "Remove key" and "Replace key": on a phone they stood beside
// its name, which was broken over two lines, and the state under it over two more.
test('on a phone a speech provider\u2019s name and state stand on one line each, over its two controls', async () => {
 await page.viewport(390, 844);
 try {
  // As wide as Settings leaves the card on a 390px phone.
  await render(<div className="gw"><div className="sov" style={{ width: 366 }}><SpeechToText readAt={Date.now()} company="co-1" owner data={{ provider: 'deepgram', keys: ['deepgram'], missing: [] }}/></div></div>);
  document.querySelector<HTMLButtonElement>('.md-row__head')!.click();
  const row = () => document.querySelector<HTMLElement>('#mdl-stt-row-deepgram')!;
  await expect.poll(() => row()?.getBoundingClientRect().height ?? 0).toBeGreaterThan(0);
  const lines = (selector: string) => { const words = document.createRange(); words.selectNodeContents(row().querySelector(selector)!); return new Set([...words.getClientRects()].map(rect => Math.round(rect.top))).size; };
  expect(lines('.panel-row__t')).toBe(1);
  expect(lines('.panel-row__d')).toBe(1);
  const buttons = [...row().querySelectorAll<HTMLElement>('.panel-row > button')];
  expect(buttons).toHaveLength(2);
  for (const button of buttons) {
   expect(button.getBoundingClientRect().top).toBeGreaterThanOrEqual(row().querySelector('.panel-row__text')!.getBoundingClientRect().bottom);
   expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(row().getBoundingClientRect().right);
  }
 } finally { await page.viewport(1280, 720); }
});
