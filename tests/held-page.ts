import type { Page } from '@playwright/test';

// #5814: whether a part of the page on screen, or of a page of gtmworks's own in its frames, holds the page back from loading itself
// for a new version, asked as the page asks (lib/quiet-moment.ts). What it does with the answer is tests/components/page-open.test.tsx.
export const holdsPage = (page: Page) => page.evaluate(() => {
 const asks = (at: Window & typeof globalThis): boolean => {
  const refused = ['beforeunload', 'gtmworks:may-load'].map(name => !at.dispatchEvent(new at.Event(name, { cancelable: true })));
  return refused.includes(true) || [...at.document.querySelectorAll('iframe')].some(frame => frame.contentDocument && asks(frame.contentWindow as typeof at));
 };
 return asks(window);
});
/** The page out of sight, as in a tab behind another, until it is loaded again. */
export const hide = (page: Page) => page.evaluate(() => { for (const [name, value] of [['hidden', true], ['visibilityState', 'hidden']] as const) Object.defineProperty(document, name, { configurable: true, get: () => value }); document.dispatchEvent(new Event('visibilitychange')); });
