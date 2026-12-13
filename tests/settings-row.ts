import { expect, type Locator, type Page } from '@playwright/test';
import { hydrated } from './hydrated';

// Settings › Models' closed rows (#2705, app/settings-models-rows.tsx): each is `#md-<name>`, opened by its head
// `#md-<name>-head`. The server draws the head before React has hydrated it, and a click before then is lost: the row
// stays closed and what is inside it never shows (#2720 in settings-models-parts.spec.ts; #3271, #3275 in
// agent-effort.spec.ts). So a row is opened here alone: its head is clicked once it is hydrated (tests/hydrated.ts,
// #1418), only when it is closed, and the row is open when this returns. `within` is the page, or the Settings dialog.
export async function openRow(within:Page|Locator,id:string) {
 const head=within.locator(`#md-${id}-head`);
 await expect(head).toBeVisible({timeout:15000});
 await hydrated(head);
 if(await head.getAttribute('aria-expanded')!=='true') await head.click();
 await expect(head).toHaveAttribute('aria-expanded','true');
}
