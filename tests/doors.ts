import { expect, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { deviceCookie } from '../lib/device-screens.mjs';
import { appOrigin } from './lane.mjs';

// The two doors to a screen (ADR 0115, #5783): the page the server draws, and the Device app, which a device's cookie opens
// (lib/device-screens.mjs). A screen that moved is proved by its own browser specs, unchanged, through both: the
// `functional` project runs every spec through the server's door, and `device` runs the ones named here again with the
// cookie on. A ticket that moves a screen adds the screen's specs to this list, and nothing else.
export const throughBothDoors = [
 'all-conversations.spec.ts',
 'sidebar-acts.spec.ts', 'sidebar-days.spec.ts', 'sidebar-doors.spec.ts', 'sidebar-people.spec.ts', 'sidebar-right-click.spec.ts', 'sidebar-room.spec.ts',
 'sidebar-rows.spec.ts', 'sidebar-saved-views.spec.ts', 'sidebar-then.spec.ts', 'sidebar-view.spec.ts', 'sidebar-waiting.spec.ts',
 // The Agents, an Agent's page, the Skills, the Library and Settings (#5793). How the server's page of Settings hydrates
 // (settings-held-redraw, settings-reveal-held, settings-models-once) is that door's alone, and settings-engine-fanout measures times with no
 // other browser beside it.
 'agent-advanced-settings.spec.ts', 'agent-archive.spec.ts', 'agent-copy.spec.ts', 'agent-details.spec.ts', 'agent-effort.spec.ts',
 'agent-groups.spec.ts', 'agent-instructions.spec.ts', 'agent-learning.spec.ts', 'agent-look.spec.ts', 'agent-memory-works.spec.ts',
 'agent-memory.spec.ts', 'agent-missing.spec.ts', 'agent-models.spec.ts', 'agent-plugins.spec.ts', 'agent-quick-commands.spec.ts',
 'agent-rename.spec.ts', 'agent-safety.spec.ts', 'agent-settings.spec.ts', 'agent-skills.spec.ts', 'agent-tools-overview.spec.ts',
 'agent-visibility.spec.ts', 'agent-voice.spec.ts', 'agent-webhooks.spec.ts', 'agent-working.spec.ts', 'agents-place.spec.ts', 'alone-team.spec.ts',
 'apps-add-outcomes.spec.ts', 'business-lines.spec.ts', 'company-archive.spec.ts', 'company-assistants.spec.ts', 'company-knowledge.spec.ts',
 'company-settings-apply.spec.ts', 'connect-apps-reach.spec.ts', 'engine-capabilities.spec.ts', 'engine-name.spec.ts', 'engine-ops.spec.ts',
 'hermes-agents.spec.ts', 'invite-link.spec.ts', 'lead-creates-agent.spec.ts', 'learning.spec.ts', 'library.spec.ts',
 'main-agent-makes-agent.spec.ts', 'members-3994.spec.ts', 'moa-preset.spec.ts', 'older-agents.spec.ts', 'outside-assistant.spec.ts',
 'page-places.spec.ts', 'password.spec.ts', 'provider-accounts.spec.ts', 'provider-failover.spec.ts', 'provider-fallback.spec.ts',
 'provider-models.spec.ts', 'provider-order.spec.ts', 'provider-usage.spec.ts', 'routine-options.spec.ts', 'rule-record-off.spec.ts',
 'settings-about.spec.ts', 'settings-apps-kept.spec.ts', 'settings-apps.spec.ts', 'settings-engine-wait.spec.ts', 'settings-help.spec.ts',
 'settings-lists.spec.ts', 'settings-memory.spec.ts', 'settings-models-parts.spec.ts', 'settings-overlay.spec.ts', 'settings-own-choices.spec.ts',
 'settings-part-kept.spec.ts', 'settings-providers-reads.spec.ts', 'settings-redraw.spec.ts', 'settings-routines.spec.ts',
 'settings-sign-ins.spec.ts', 'settings-surfaces.spec.ts', 'settings-team.spec.ts', 'settings-tool-keys.spec.ts', 'settings-voice.spec.ts',
 'skill-box.spec.ts', 'skill-hub.spec.ts', 'skill-page.spec.ts', 'skills.spec.ts', 'standing-permissions.spec.ts', 'usage.spec.ts',
 'video-provider.spec.ts', 'web-search.spec.ts', 'webhook-box.spec.ts', 'your-profile.spec.ts',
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
 * read waits for the page's own, and the sidebar's add button, which nobody can press until the page is wired. */
export async function pictured(page: Page) {
 await expect(page.locator('.top-bell').getByRole('button', { name: /^Notifications/ })).toBeVisible();
 await expect(page.locator('.prj-add:disabled')).toHaveCount(0);
 await page.evaluate(() => document.fonts.ready);
 await page.waitForLoadState('networkidle');
 return page.screenshot({ animations: 'disabled', caret: 'hide' });
}
