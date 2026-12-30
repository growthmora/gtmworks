import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { ShellTop } from '@/app/shell-top';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ usePathname: () => '/c/rs-learning/home', useRouter: () => ({ back: () => {}, forward: () => {} }) }));

// The top bar (#3701) in the frame that gives it the side panel and the dock: the bar is there for every Company, and
// Lead's button only while the Company has a main Agent to ask.
const show = (top: React.ReactNode) => render(<Frame rail={<nav className="shell-rail" aria-label="Places"/>} sidebar={<nav aria-label="Navigation"/>} top={top}><PageFrame title="Home"><main/></PageFrame></Frame>);

test('a Company with no Agent has the top bar with its panel fold, Back, Forward and search, and no Lead button', async () => {
 await page.viewport(1440, 900);
 const screen = await show(<ShellTop slug="acme" viewer={false}/>);
 await expect.element(screen.getByRole('button', { name: 'Hide the side panel' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Back' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Forward' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: /^Search or jump to/ })).toBeVisible();
 expect(document.querySelector('.top-lead')).toBeNull();
});

test('the top bar names Ctrl K and Ctrl J on Windows and Linux, and ⌘K and ⌘J on a Mac', async () => {
 await page.viewport(1440, 900);
 const original = navigator.userAgent;
 const agent = (userAgent: string) => Object.defineProperty(navigator, 'userAgent', { configurable: true, value: userAgent });
 try {
  agent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36');
  const windows = await show(<ShellTop slug="acme" lead="Lead" viewer={false} face={null}/>);
  expect(document.querySelector('.top-search kbd')?.textContent).toBe('Ctrl K');
  expect(document.querySelector('.top-lead kbd')?.textContent).toBe('Ctrl J');
  await windows.unmount();
  agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15');
  const mac = await show(<ShellTop slug="acme" lead="Lead" viewer={false} face={null}/>);
  expect(document.querySelector('.top-search kbd')?.textContent).toBe('⌘K');
  expect(document.querySelector('.top-lead kbd')?.textContent).toBe('⌘J');
  await mac.unmount();
 } finally {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: original });
 }
});

test('a Company with a main Agent has Lead\'s button, which opens the dock, and a Viewer\'s opens it to read', async () => {
 await page.viewport(1440, 900);
 const screen = await show(<ShellTop slug="acme" lead="Lead" viewer={false} face={null}/>);
 const lead = screen.getByRole('button', { name: 'Ask Lead beside this page' });
 await expect.element(lead).toHaveAttribute('aria-pressed', 'false');
 await lead.click();
 await expect.element(lead).toHaveAttribute('aria-pressed', 'true');
 screen.unmount();
 const viewer = await show(<ShellTop slug="acme" lead="Lead" viewer face={null}/>);
 await expect.element(viewer.getByRole('button', { name: 'Open Lead’s dock to read' })).toBeVisible();
});
