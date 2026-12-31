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
 // Work and the day's screens (#5792).
 'activity-log.spec.ts', 'beside*.spec.ts', 'board*.spec.ts', 'business-lines.spec.ts', 'card-archive-list.spec.ts', 'carried-boards.spec.ts', 'drawn-now.spec.ts', 'hand-over.spec.ts',
 'home-agents.spec.ts', 'kanban-*.spec.ts', 'landing-company.spec.ts', 'numbers*.spec.ts', 'page-fade.spec.ts', 'page-places.spec.ts', 'plan-board*.spec.ts', 'settings-routines.spec.ts', 'stored-cards-off.spec.ts',
 'whiteboard*.spec.ts', 'work-list.spec.ts',
];
/** The tests of those specs that hold of the server's page alone, each with why, by the start of its title. */
export const serversAlone = [
 // What a page shows before any script of it has come: the Device app draws nothing until its script has.
 /New task cannot be opened or typed in before the page is ready/,
 // It goes on to a chat, whose page is the server's until Chats move (#5791): the row it marks is drawn anew there, and fades no more.
 /each page opened from the sidebar fades in once/,
];

const { hostname: domain } = new URL(appOrigin);
const cookie = { name: deviceCookie, value: 'on', domain, path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' as const };
/** What every browser of the `device` project starts with. */
export const deviceDoor: BrowserContextOptions['storageState'] = { cookies: [cookie], origins: [] };
/** Chooses the door of one browser, for a spec that goes through both itself. */
export const chooseDoor = (context: BrowserContext, door: 'server' | 'device') => door === 'device' ? context.addCookies([cookie]) : context.clearCookies({ name: deviceCookie });
