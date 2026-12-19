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
const show = (top: React.ReactNode) => render(<Frame sidebar={<nav aria-label="Navigation"/>} top={top}><PageFrame title="Home"><main/></PageFrame></Frame>);

test('a Company with no Agent has the top bar with its panel fold, Back, Forward and search, and no Lead button', async () => {
 await page.viewport(1440, 900);
 const screen = await show(<ShellTop slug="acme" viewer={false}/>);
 await expect.element(screen.getByRole('button', { name: 'Hide the side panel' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Back' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Forward' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: /^Search or jump to/ })).toBeVisible();
 expect(document.querySelector('.top-lead')).toBeNull();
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
