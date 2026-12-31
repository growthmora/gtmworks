import type { BrowserContext, BrowserContextOptions } from '@playwright/test';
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
];

const { hostname: domain } = new URL(appOrigin);
const cookie = { name: deviceCookie, value: 'on', domain, path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' as const };
/** What every browser of the `device` project starts with. */
export const deviceDoor: BrowserContextOptions['storageState'] = { cookies: [cookie], origins: [] };
/** Chooses the door of one browser, for a spec that goes through both itself. */
export const chooseDoor = (context: BrowserContext, door: 'server' | 'device') => door === 'device' ? context.addCookies([cookie]) : context.clearCookies({ name: deviceCookie });
