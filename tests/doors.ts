import { expect, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { deviceCookie } from '../lib/device-screens.mjs';
import * as areas from './fixtures/doors/areas.mjs';
import { appOrigin } from './lane.mjs';

// The two doors to a screen (ADR 0115, #5783): the page the server draws, and the Device app, which a device's cookie opens
// (lib/device-screens.mjs). A screen that moved is proved by its own browser specs, unchanged, through both: the
// `functional` project runs every spec through the server's door, and `device` runs the ones named here again with the
// cookie on. A ticket that moves a screen adds the screen's specs to its area's file in tests/fixtures/doors/, and nothing else (#5865).
export const throughBothDoors = Object.values(areas).flat();
/** The tests of those specs that hold of the server's page alone, each with why, by the start of its title. */
export const serversAlone = [
 // What a page shows before any script of it has come: the Device app draws nothing until its script has.
 /New task cannot be opened or typed in before the page is ready/,
 // They read or hold back the server's own page, which the Device app asks for none of. What they promise is proved of its reads by
 // "the rail stays …" in tests/device-work.spec.ts.
 /moving between a Company's pages draws no rail/,
 /a press paints the page's loading frame inside the Shell/,
 /a page whose request the server never answered is asked for again/,
];

const { hostname: domain } = new URL(appOrigin);
const cookie = { name: deviceCookie, value: 'on', domain, path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' as const };
/** What every browser of the `device` project starts with. */
export const deviceDoor: BrowserContextOptions['storageState'] = { cookies: [cookie], origins: [] };
/** Chooses the door of one browser, for a spec that goes through both itself. */
export const chooseDoor = (context: BrowserContext, door: 'server' | 'device') => door === 'device' ? context.addCookies([cookie]) : context.clearCookies({ name: deviceCookie });
/** The door a browser goes through. */
export const doorOf = async (context: BrowserContext) => (await context.cookies()).some(({ name, value }) => name === deviceCookie && value === 'on') ? 'device' : 'server';
/** An address that is nobody's, or not this person's, tells them "Page not found". The server's page says so with its status too; the page
 * that starts the Device app is the same for everyone, and knows nothing of what is asked (app/device/route.ts). */
export async function opensNotFound(page: Page, address: string) {
 const answer = await page.goto(address);
 await expect(page.getByRole('heading', { name: 'Page not found' }), address).toBeVisible();
 if (await doorOf(page.context()) === 'server') expect(answer?.status(), address).toBe(404);
}
/** A picture of an Administrator's page to hold beside the other door's, once what comes after the page is on it too: the bell, whose first
 * read waits for the page's own, and the sidebar's add button, which nobody can press until the page is wired. `quiet`: how a page that holds
 * a read open for good, as a chat does, is known to have ended the others. */
export async function pictured(page: Page, quiet: () => Promise<unknown> = () => page.waitForLoadState('networkidle')) {
 await expect(page.locator('.top-bell').getByRole('button', { name: /^Notifications/ })).toBeVisible();
 await expect(page.locator('.prj-add:disabled')).toHaveCount(0);
 await page.evaluate(() => document.fonts.ready);
 await quiet();
 return page.screenshot({ animations: 'disabled', caret: 'hide' });
}
