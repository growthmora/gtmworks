import { expect, type Page } from '@playwright/test';
import { hydrated } from './hydrated';

// The interface language is chosen in the settings overlay's "Your account" (#26) and saved to the account at once.
// A choice clicked before the page has hydrated does nothing, so the click is repeated until the page follows it.
// The click waits for the page's load and its language choices' hydration too: a choice pressed once its own button had
// hydrated but while the rest of the page still was hydrating drew the page again in the new language over the server's
// HTML in the old one, and React reported a text mismatch (#418) on /settings, about 1 load in 10 (#2941; the same error
// as #2837, #2859 and #2883).
export async function chooseLanguageInSettings(page:Page,language:string,company='rs-learning') {
 await page.goto(`/c/${company}/settings?section=account`);
 const choice=page.locator(`#ac-lang-${language}`);
 await page.waitForLoadState('load');
 await hydrated(page.locator('[id^="ac-lang-"]'));
 await expect(async()=>{
  if(await choice.getAttribute('aria-checked')!=='true') await choice.click();
  await expect(page.locator('html')).toHaveAttribute('lang',language,{timeout:3000});
 }).toPass({timeout:30000});
}
