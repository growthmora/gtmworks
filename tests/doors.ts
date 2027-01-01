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
 // A Conversation, a new chat and the Team chat (#5791). The server's door alone has what early-enter (words typed in its HTML before any
 // code), frame (its HTML read as it lands), failed-reads (its pages' status) and older-build (Next's own mark of an action) look at;
 // page-fade counts in one document over pages most of which have not moved. chat-steps, face-frames, message-drawn and takeover measure with no
 // other browser beside them, and first-run empties the whole database: each has a project of its own (playwright.config.ts).
 'addons.spec.ts', 'app-box.spec.ts', 'apps-sheet-for-agent.spec.ts', 'board-put.spec.ts', 'board-tabs.spec.ts', 'channels-off.spec.ts', 'command-search.spec.ts',
 'connected-tools.spec.ts', 'contrast.spec.ts', 'empty-company-roles.spec.ts', 'engine-handle-roles.spec.ts', 'engine-unreachable.spec.ts',
 'forward-chevrons.spec.ts', 'good-morning-routine.spec.ts', 'home-agents.spec.ts', 'kanban-conversation.spec.ts', 'layout-walk.spec.ts',
 'outside-assistant-mcp.spec.ts', 'outside-assistant-questions.spec.ts', 'request-queues-off.spec.ts', 'screen-notes.spec.ts', 'sign-in-box.spec.ts',
 'update-ready.spec.ts', 'whiteboards-agent.spec.ts',
 'agent-answers.spec.ts', 'agent-library.spec.ts', 'agent-made-page.spec.ts', 'agent-screen.spec.ts', 'phone-keyboard-room.spec.ts', 'phone-overlay.spec.ts',
 'agent-details-button.spec.ts', 'agent-details-routines.spec.ts', 'agent-details-working-now.spec.ts',
 'agent-file-preview.spec.ts', 'agent-questions.spec.ts', 'agent-work-seen.spec.ts', 'artifact-pane.spec.ts', 'asked-build.spec.ts',
 'beside-live.spec.ts', 'beside-load.spec.ts', 'beside-room.spec.ts', 'beside.spec.ts', 'chat-engine-wait.spec.ts', 'chat-motion.spec.ts',
 'chat-tabs-devices.spec.ts', 'chat-tabs.spec.ts', 'chats-left.spec.ts', 'cites.spec.ts', 'conversation-admin-read.spec.ts', 'conversation-answer-files.spec.ts',
 'conversation-archive.spec.ts', 'conversation-as-today.spec.ts', 'conversation-attachments.spec.ts', 'conversation-branch.spec.ts',
 'conversation-chat-options.spec.ts', 'conversation-choice.spec.ts', 'conversation-commands.spec.ts', 'conversation-cut-turn.spec.ts',
 'conversation-delete.spec.ts', 'conversation-deleted-refresh.spec.ts', 'conversation-engine-files.spec.ts', 'conversation-follow.spec.ts',
 'conversation-import.spec.ts', 'conversation-inbox.spec.ts', 'conversation-labels.spec.ts', 'conversation-snooze.spec.ts', 'conversation-link.spec.ts', 'conversation-list.spec.ts',
 'conversation-live-voice.spec.ts', 'conversation-private.spec.ts', 'conversation-queue.spec.ts', 'conversation-reactions.spec.ts',
 'conversation-read-aloud.spec.ts', 'conversation-read.spec.ts', 'conversation-references.spec.ts', 'conversation-rerun.spec.ts',
 'conversation-send.spec.ts', 'conversation-session-commands.spec.ts', 'conversation-seven-tasks.spec.ts', 'conversation-shelf.spec.ts',
 'conversation-socket.spec.ts', 'conversation-steer-files.spec.ts', 'conversation-steer-turn.spec.ts', 'conversation-steer.spec.ts',
 'conversation-turn-cards.spec.ts', 'conversation-turn-layout.spec.ts', 'conversation-unsent.spec.ts', 'conversation-voice-and-reactions.spec.ts',
 'conversation-wake-word.spec.ts', 'conversations.spec.ts', 'dictation.spec.ts', 'drawn-now.spec.ts',
 'empty-chat-picker.spec.ts', 'floating-box.spec.ts', 'hand-over.spec.ts', 'lead-opening.spec.ts', 'live-steps.spec.ts', 'mentions.spec.ts',
 'message-sending.spec.ts', 'no-model.spec.ts', 'page-loads-itself.spec.ts', 'plus-menu-items.spec.ts', 'plus-menu.spec.ts',
 'projects.spec.ts', 'question-picks.spec.ts', 'ready-made-roles.spec.ts', 'reply-files.spec.ts', 'team-chat-administrator.spec.ts',
 'team-chat-agents.spec.ts', 'team-chat-answers.spec.ts', 'team-chat-mentions.spec.ts', 'team-chat-routines.spec.ts', 'team-chat-search.spec.ts',
 'team-chat-shelf.spec.ts', 'team-chat-team.spec.ts', 'team-chat.spec.ts', 'unsent-draft.spec.ts', 'work-sandbox-down.spec.ts',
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
