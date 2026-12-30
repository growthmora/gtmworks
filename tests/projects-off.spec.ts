import { test, expect } from './fresh-seed';
import { openMore, signIn } from './sign-in';

// #1034 (spec #1032): the Projects page is gone. A project is the name a Card's work goes under, which the Engine keeps:
// the rail's More has no item for the page (#3701), and an old address of it opens the board.
test('the Projects page has no entry, and an old address of it opens the board', async ({ page }) => {
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 await openMore(page);
 await expect(page.getByRole('menu', { name: 'More sections' }).getByRole('menuitem', { name: 'Home' })).toBeVisible();
 await expect(page.getByRole('menu', { name: 'More sections' }).getByRole('menuitem', { name: 'Projects' })).toHaveCount(0);
 await expect(page.locator('a[href$="/projects"]')).toHaveCount(0);
 const opened = await page.goto('/c/rs-learning/projects');
 expect(opened?.status()).toBe(200);
 await expect(page).toHaveURL(/\/c\/rs-learning\/work\/kanban\?board=default$/);
 await expect(page.locator('.board')).toBeVisible();
 await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0);
});
