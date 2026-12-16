import { test, expect } from './fresh-seed';
import { signIn } from './sign-in';

// #1034 (spec #1032): the Projects page is gone. A project is the name a Card's work goes under, which the Engine keeps:
// the sidebar's More row has no entry for the page, and an old address of it opens the board.
test('the Projects page has no entry, and an old address of it opens the board', async ({ page }) => {
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 await page.locator('.sidebar #btn-more').click();
 await expect(page.getByRole('list', { name: 'More sections' }).getByRole('link', { name: 'Home' })).toBeVisible();
 await expect(page.getByRole('list', { name: 'More sections' }).getByRole('link', { name: 'Projects' })).toHaveCount(0);
 await expect(page.locator('a[href$="/projects"]')).toHaveCount(0);
 const opened = await page.goto('/c/rs-learning/projects');
 expect(opened?.status()).toBe(200);
 await expect(page).toHaveURL(/\/c\/rs-learning\/work\/kanban$/);
 await expect(page.locator('.board')).toBeVisible();
 await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0);
});
