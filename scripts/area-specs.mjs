// The browser specs of the app areas a pull request changes, each run once (#3536): a fault in a spec the change breaks is
// caught on the pull request, so it never reaches `main` as a `Full suite after merge` p0. The merge queue stays the fast
// gate (ADR 0055, decision 0175): this stage is the pull request's own (`area-specs` in .github/workflows/ci.yml).
//
// An area is a folder of the app: `app/c/[slug]/<area>/` (a Company's screen) or `app/api/<area>/` (its route handlers),
// and `lib/<area>*`, a library file named after it (`lib/numbers-board.mjs` is `numbers`'s), the name ending at a `-`, a `.`
// or a `/` so `lib/teams.mjs` is not `team`'s. An area's specs are `tests/<area>*.spec.ts` (`numbers` →
// `tests/numbers-board.spec.ts`, `tests/numbers.spec.ts`) unless AREA_SPECS below names others: this map is the one place
// that says which specs an area has. The specs the `specs` stage repeats ten times are left out, read from that stage's own
// list (scripts/pr-specs.sh, the merge commit against its first parent, #3557) and never from the three-dot diff the areas
// come from: a spec edit `main` already has is in the one and not the other, and would run in neither stage. So are the
// measured and alone ones (`elsewhere` in scripts/browser-shards.mjs), which only a machine to themselves can judge, and
// the proxy suite's. An area is also the folder a changed path names when the folder is gone: a pull request that deletes
// an area's last file while its specs stay runs them (#3557). An Add-on's folder `addons/<name>/` is an area of its own,
// a shared component maps to the screen area whose specs drive it, and a shared-shell file selects the cross-screen set
// (`shell` in AREA_SPECS), from this map (#3941). The text contrast spec runs beside the specs of every area whose screen it
// measures (`CONTRAST_SPEC`, #3958), and the layout walk beside those of every change that can alter what a screen draws
// (`DRAWS`, #4272). Every tracked source file under app/, components/, addons/<name>/ and
// lib/ maps to an area or is listed in NO_BROWSER_SPECS here, which tests/area-specs.test.mjs checks (#3941).
//
//   node scripts/area-specs.mjs plan [<repeated>]
//                                        reads git diff --name-only -z on stdin, and the `specs` stage's list (NUL-separated,
//                                        from scripts/pr-specs.sh) from the file <repeated>; without one, nothing is left
//                                        out for it. Writes `area-specs-run=true|false`,
//                                        `area-specs-shards=[1,…]` (one for each runner of the job's matrix),
//                                        `area-specs=<spec files>` (space separated) and `area-specs-left=<spec files>` to
//                                        GITHUB_OUTPUT (stdout without it), and says which specs it left to the full suite.
//                                        A run that never plans (the queue, main, an edit) has no output: `false` to `check`.
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { browserSpecs, plannedSeconds, shardTimes } from './browser-shards.mjs';
import { smokeSpecs } from './smoke.mjs';

/** The browser specs tests/smoke.json names, read beside the map so the shared shell runs the smoke set too (#3941). */
const SMOKE_SPECS = smokeSpecs(readFileSync(new URL('../tests/smoke.json', import.meta.url), 'utf8'), () => true)
  .map(spec => spec.slice('tests/'.length));

/** The text contrast spec measures Settings (with its Routines), Chat, Agents, Numbers, the board and the shared shell's own
 * screens (Home, Approvals), so a change to one of them runs it beside the area's own specs (#3958). */
const CONTRAST_SPEC = 'contrast.spec.ts';

/** The layout walk opens every place of the shell, Settings, an Agent's tabs and the Plan board, so a change to any file that
 * draws runs it, whatever its area (#4272): a component, a stylesheet, the interface's words, and an Add-on's page modules,
 * words and `public/` files. */
const WALK_SPEC = 'layout-walk.spec.ts';
const DRAWS = /^(?:(?:app|components|lib)\/.*\.(?:tsx|css)|lib\/messages\/.*\.json|addons\/[^/]+\/(?:(?:public|messages)\/.*|(?:[\w-]+-)?pages\.mjs))$/;

/** The specs that open every screen, chosen before any other when a change is past the budget (#4272). */
const FIRST_SPECS = [WALK_SPEC, 'role-check.spec.ts'];

/** The specs of an area whose spec files are not named after it, as globs over tests/ (`*` is any run of characters).
 * An area not listed here has `<area>*.spec.ts`. */
export const AREA_SPECS = {
  // The Activity log's screen is `log`; its specs are named for the log.
  log: ['activity-log*.spec.ts'],
  // The Engine board's Kanban components under `components/paperclip/` are driven by the board's kanban specs.
  kanban: ['kanban*.spec.ts', CONTRAST_SPEC],
  // A shared-shell change runs the cross-screen set: the walk, the roles, the app, the design components, the Member
  // reads and the smoke set (#3941).
  shell: [
    'layout-walk*.spec.ts',
    'role-check*.spec.ts',
    'app.spec.ts',
    'design-components*.spec.ts',
    'member-load*.spec.ts',
    'member-page-reads*.spec.ts',
    ...SMOKE_SPECS,
    CONTRAST_SPEC,
  ],
  // The Library's shared file name and the Settings screens have their own specs (#3941).
  library: ['library*.spec.ts', 'agent-library*.spec.ts'],
  settings: ['settings*.spec.ts', CONTRAST_SPEC],
  chat: ['chat*.spec.ts', CONTRAST_SPEC],
  'agent-events': ['agent-webhooks*.spec.ts'],
  agents: ['agents*.spec.ts', 'agent-copy*.spec.ts', CONTRAST_SPEC],
  // Copying an Agent between Companies (#3998): its screen and the two routes its browser spec drives.
  'agent-copy': ['agent-copy*.spec.ts'],
  'agent-export': ['agent-copy*.spec.ts'],
  'agent-import': ['agent-copy*.spec.ts'],
  numbers: ['numbers*.spec.ts', CONTRAST_SPEC],
  board: ['board*.spec.ts', CONTRAST_SPEC],
  routines: ['routines*.spec.ts', CONTRAST_SPEC],
};

/** Paths outside the app areas that browser spec files cover: shared components and the shared shell, each mapped to the
 * area whose specs drive it (#3941). A component not listed here maps to no area until it gets its decision. */
export const COMPONENT_AREAS = {
  'components/agent-face.tsx': 'agent-face',
  'components/face-life.ts': 'agent-face',
  'components/face-moments.tsx': 'agent-face',
  'components/app-tile.tsx': 'apps',
  'components/board-icon.tsx': 'board',
  'components/file-name.tsx': 'library',
  'components/logos.ts': 'company-sign-in',
  'components/shell-icon.tsx': 'shell',
  'components/paperclip/': 'kanban',
};

/** The shared shell's files (#3941): every screen draws them, so a change runs the cross-screen set. */
const SHARED_SHELL = /^(?:app\/shell(?:\/.*|\.tsx|\.css|-[\w-]+\.tsx)|app\/(?:frame|layout|page-frame)\.tsx|app\/(?:tokens|globals)\.css|lib\/design-tokens\.mjs)$/;

/** Tracked source files under app/, components/, addons/<name>/ and lib/ that no browser spec drives; a new source path must
 * map to an area or be listed here (tests/area-specs.test.mjs, #3941). */
export const NO_BROWSER_SPECS = [
  'lib/activity-log-read.ts',
  'lib/activity-log.mjs',
  'lib/addable-people.mjs',
  'lib/addons.mjs',
  'lib/agent-about.mjs',
  'lib/agent-acts.mjs',
  'lib/agent-archive.mjs',
  'lib/agent-change-log.mjs',
  'lib/agent-crypto.mjs',
  'lib/agent-date.mjs',
  'lib/agent-details.mjs',
  'lib/agent-effort.mjs',
  'lib/agent-engine-tools.mjs',
  'lib/agent-gate.mjs',
  'lib/agent-instructions.mjs',
  'lib/agent-look-saves.ts',
  'lib/agent-look-words.mjs',
  'lib/agent-look.ts',
  'lib/agent-looks-client.tsx',
  'lib/agent-looks.ts',
  'lib/agent-made.ts',
  'lib/agent-name.mjs',
  'lib/agent-presence.mjs',
  'lib/agent-removal.mjs',
  'lib/agent-replies.mjs',
  'lib/agent-seers.mjs',
  'lib/agent-setting-log.mjs',
  'lib/agent-toolsets.mjs',
  'lib/agent-voice.mjs',
  'lib/all-conversations.ts',
  'lib/app-catalogue.mjs',
  'lib/app-history.mjs',
  'lib/app-look.mjs',
  'lib/app-mark.mjs',
  'lib/app-oauth-client.mjs',
  'lib/app-origin.mjs',
  'lib/app-skills.mjs',
  'lib/approval-asked.mjs',
  'lib/approval-queue.ts',
  'lib/arabic-search.mjs',
  'lib/archive-stops.ts',
  'lib/arrivals.ts',
  'lib/attachment-preview.mjs',
  'lib/attachments.mjs',
  'lib/authored-title.tsx',
  'lib/backup.mjs',
  'lib/bidi.tsx',
  'lib/box-place.mjs',
  'lib/browser-supabase.ts',
  'lib/build-identity.mjs',
  'lib/business-lines-skill.mjs',
  'lib/business-lines.mjs',
  'lib/byte-range.mjs',
  'lib/call-gate.mjs',
  'lib/card-comment-limit.mjs',
  'lib/card-description.mjs',
  'lib/card-done-line.mjs',
  'lib/card-limit-stop.mjs',
  'lib/card-permissions.mjs',
  'lib/client-address.mjs',
  'lib/clipboard.ts',
  'lib/command-notes.ts',
  'lib/command-search.mjs',
  'lib/company-app-items.ts',
  'lib/company-apply.mjs',
  'lib/company-board-archive.mjs',
  'lib/company-board-bulk.mjs',
  'lib/company-board-cards.mjs',
  'lib/company-board-delete.mjs',
  'lib/company-board.mjs',
  'lib/company-boards.mjs',
  'lib/company-card-edit.mjs',
  'lib/company-card-files.mjs',
  'lib/company-card-recovery.mjs',
  'lib/company-card-restores.mjs',
  'lib/company-card-review.mjs',
  'lib/company-card-talk.mjs',
  'lib/company-card.mjs',
  'lib/company-engine.mjs',
  'lib/company-knowledge-skill.mjs',
  'lib/company-knowledge.mjs',
  'lib/company-learning.mjs',
  'lib/company-link.mjs',
  'lib/company-orchestration.mjs',
  'lib/company-owners.mjs',
  'lib/company-page-reads.ts',
  'lib/company-profiles.mjs',
  'lib/company-reader.ts',
  'lib/company-skill-hub.mjs',
  'lib/company-skill-items.ts',
  'lib/company-skill-page.mjs',
  'lib/company-skills.mjs',
  'lib/company-speech.mjs',
  'lib/composer-focus.ts',
  'lib/composer-mentions.mjs',
  'lib/composer-undo.mjs',
  'lib/conversation-access.ts',
  'lib/conversation-branch-adoption.mjs',
  'lib/conversation-branch.ts',
  'lib/conversation-drift.mjs',
  'lib/conversation-filter.mjs',
  'lib/conversation-frame.ts',
  'lib/conversation-links.mjs',
  'lib/conversation-list.ts',
  'lib/conversation-messages.ts',
  'lib/conversation-messages/files.ts',
  'lib/conversation-messages/first.ts',
  'lib/conversation-messages/speak.ts',
  'lib/conversation-messages/step.ts',
  'lib/conversation-moves.ts',
  'lib/conversation-projects.mjs',
  'lib/conversation-questions.ts',
  'lib/conversation-react.ts',
  'lib/conversation-rerun.ts',
  'lib/conversation-search.mjs',
  'lib/conversation-send.ts',
  'lib/conversation-session-marks.ts',
  'lib/conversation-start.mjs',
  'lib/conversation-steer.ts',
  'lib/conversation-steps.ts',
  'lib/conversation-title.mjs',
  'lib/conversation-turns-resume.mjs',
  'lib/conversation-writers.mjs',
  'lib/cookie-session.mjs',
  'lib/default-model.mjs',
  'lib/design-css.mjs',
  'lib/design-parts.mjs',
  'lib/diagnostics.mjs',
  'lib/early-enter.ts',
  'lib/early-errors.ts',
  'lib/early-frame.ts',
  'lib/embed-consent.ts',
  'lib/emoji-shortcodes.mjs',
  'lib/emoji-table.ts',
  'lib/empty-chat.mjs',
  'lib/engine-capabilities.mjs',
  'lib/engine-commands.mjs',
  'lib/engine-dashboard-activity.mjs',
  'lib/engine-dashboard-refusals.mjs',
  'lib/engine-dashboard-routes.mjs',
  'lib/engine-dashboard-words.mjs',
  'lib/engine-dashboard.mjs',
  'lib/engine-effort.mjs',
  'lib/engine-profiles.mjs',
  'lib/engine-read-plans.mjs',
  'lib/engine-record.mjs',
  'lib/engine-setting-labels.mjs',
  'lib/engine-settings.mjs',
  'lib/engine-targets.mjs',
  'lib/engine.mjs',
  'lib/engine/ad-spend.mjs',
  'lib/engine/agents.mjs',
  'lib/engine/app-read.mjs',
  'lib/engine/apps.mjs',
  'lib/engine/board.mjs',
  'lib/engine/bot-chat.mjs',
  'lib/engine/charts.mjs',
  'lib/engine/config.mjs',
  'lib/engine/contract.mjs',
  'lib/engine/curator.mjs',
  'lib/engine/engine-ops.mjs',
  'lib/engine/files.mjs',
  'lib/engine/gtmworks-plugin/__init__.py',
  'lib/engine/gtmworks-plugin/acts.py',
  'lib/engine/gtmworks-plugin/ad_spend.py',
  'lib/engine/gtmworks-plugin/app_read.py',
  'lib/engine/gtmworks-plugin/apps.py',
  'lib/engine/gtmworks-plugin/auto_load.py',
  'lib/engine/gtmworks-plugin/board.py',
  'lib/engine/gtmworks-plugin/connections.py',
  'lib/engine/gtmworks-plugin/dashboard/plugin_api.py',
  'lib/engine/gtmworks-plugin/edits.py',
  'lib/engine/gtmworks-plugin/generated.py',
  'lib/engine/gtmworks-plugin/hub.py',
  'lib/engine/gtmworks-plugin/image_fallback.py',
  'lib/engine/gtmworks-plugin/library.py',
  'lib/engine/gtmworks-plugin/lines.py',
  'lib/engine/gtmworks-plugin/look_script.py',
  'lib/engine/gtmworks-plugin/look_store.py',
  'lib/engine/gtmworks-plugin/marks.py',
  'lib/engine/gtmworks-plugin/names.py',
  'lib/engine/gtmworks-plugin/odoo_records.py',
  'lib/engine/gtmworks-plugin/plan.py',
  'lib/engine/gtmworks-plugin/profile_reads.py',
  'lib/engine/gtmworks-plugin/prompts.py',
  'lib/engine/gtmworks-plugin/quick_commands.py',
  'lib/engine/gtmworks-plugin/removals.py',
  'lib/engine/gtmworks-plugin/reserved.py',
  'lib/engine/gtmworks-plugin/routine_looks.py',
  'lib/engine/gtmworks-plugin/routines.py',
  'lib/engine/gtmworks-plugin/sales.py',
  'lib/engine/gtmworks-plugin/saves.py',
  'lib/engine/gtmworks-plugin/servers.py',
  'lib/engine/gtmworks-plugin/session_reads.py',
  'lib/engine/gtmworks-plugin/skill_locks.py',
  'lib/engine/gtmworks-plugin/stops.py',
  'lib/engine/gtmworks-plugin/subscription_accounts.py',
  'lib/engine/gtmworks-plugin/team_watch.py',
  'lib/engine/gtmworks-plugin/teamchat.py',
  'lib/engine/gtmworks-plugin/usage_outcomes.py',
  'lib/engine/gtmworks-plugin/webhooks.py',
  'lib/engine/gtmworks-plugin/zips.py',
  'lib/engine/handle.mjs',
  'lib/engine/handle/seen-agents.mjs',
  'lib/engine/handle/surfaces.mjs',
  'lib/engine/handle/task-bulk.mjs',
  'lib/engine/handle/task-delete.mjs',
  'lib/engine/handle/task-recovery.mjs',
  'lib/engine/handle/task-window.mjs',
  'lib/engine/media-backends.mjs',
  'lib/engine/memory.mjs',
  'lib/engine/moa.mjs',
  'lib/engine/model-failure.mjs',
  'lib/engine/models.mjs',
  'lib/engine/orchestration.mjs',
  'lib/engine/plan-board-tools.mjs',
  'lib/engine/plugin-package-write.mjs',
  'lib/engine/plugin-package.mjs',
  'lib/engine/plugin.mjs',
  'lib/engine/providers.mjs',
  'lib/engine/quick-commands.mjs',
  'lib/engine/read-batch.mjs',
  'lib/engine/read-paths.mjs',
  'lib/engine/read-scope.mjs',
  'lib/engine/routine-looks.mjs',
  'lib/engine/routines.mjs',
  'lib/engine/runs.mjs',
  'lib/engine/sales.mjs',
  'lib/engine/screen.mjs',
  'lib/engine/secret-scan.mjs',
  'lib/engine/sessions.mjs',
  'lib/engine/skill-hub.mjs',
  'lib/engine/skills.mjs',
  'lib/engine/souls.mjs',
  'lib/engine/speech.mjs',
  'lib/engine/tool-keys.mjs',
  'lib/engine/toolsets.mjs',
  'lib/engine/transport.mjs',
  'lib/engine/turns.mjs',
  'lib/engine/turns/branch.mjs',
  'lib/engine/turns/chats.mjs',
  'lib/engine/turns/commands.mjs',
  'lib/engine/turns/connections.mjs',
  'lib/engine/turns/events.mjs',
  'lib/engine/turns/handle.mjs',
  'lib/engine/turns/import.mjs',
  'lib/engine/turns/model.mjs',
  'lib/engine/turns/open.mjs',
  'lib/engine/turns/options.mjs',
  'lib/engine/turns/projects.mjs',
  'lib/engine/turns/reactions.mjs',
  'lib/engine/turns/read.mjs',
  'lib/engine/turns/references.mjs',
  'lib/engine/turns/requests.mjs',
  'lib/engine/turns/rerun.mjs',
  'lib/engine/turns/resume.mjs',
  'lib/engine/turns/retry.mjs',
  'lib/engine/turns/send.mjs',
  'lib/engine/turns/served.mjs',
  'lib/engine/turns/shelf.mjs',
  'lib/engine/turns/side.mjs',
  'lib/engine/turns/socket.mjs',
  'lib/engine/turns/steer.mjs',
  'lib/engine/turns/stop.mjs',
  'lib/engine/turns/subagents.mjs',
  'lib/engine/turns/team-files.mjs',
  'lib/engine/turns/watch.mjs',
  'lib/engine/version.mjs',
  'lib/engine/wake.mjs',
  'lib/engine/web-search.mjs',
  'lib/engine/webhooks.mjs',
  'lib/engine/wire.mjs',
  'lib/error-reporting.mjs',
  'lib/failure-notice.tsx',
  'lib/fetch-retry.mjs',
  'lib/file-preview.mjs',
  'lib/first-run-choice.ts',
  'lib/first-run-input.mjs',
  'lib/first-run.ts',
  'lib/foreign-log.mjs',
  'lib/frame-ancestors.mjs',
  'lib/good-morning-switch.mjs',
  'lib/graceful-close.mjs',
  'lib/held-sockets.mjs',
  'lib/home-data.mjs',
  'lib/html-words.mjs',
  'lib/hydrated.ts',
  'lib/i18n-client.tsx',
  'lib/i18n.mjs',
  'lib/install-env.mjs',
  'lib/install-batch-reads.mjs',
  'lib/install-kanban.mjs',
  'lib/install-proof.mjs',
  'lib/invite-link-cancel.ts',
  'lib/invitee-name.mjs',
  'lib/joined-socket.mjs',
  'lib/last-chat.ts',
  'lib/lead-opening.mjs',
  'lib/link.tsx',
  'lib/live-beat.mjs',
  'lib/live-runs.ts',
  'lib/live-steps.mjs',
  'lib/look-sources.mjs',
  'lib/made-agents.mjs',
  'lib/media-tags.mjs',
  'lib/member-activity.mjs',
  'lib/member-refusal.mjs',
  'lib/member-roles.mjs',
  'lib/menu-place.mjs',
  'lib/message-length.mjs',
  'lib/message-reactions.mjs',
  'lib/messages/areas.mjs',
  'lib/model-causes.ts',
  'lib/motion.ts',
  'lib/navigation.ts',
  'lib/new-id.ts',
  'lib/one-at-a-time.mjs',
  'lib/opens-here.ts',
  'lib/outside-assistant-cards.ts',
  'lib/outside-assistant-notes.ts',
  'lib/outside-assistant-gate.ts',
  'lib/outside-assistant-mark.mjs',
  'lib/outside-assistant-reply.mjs',
  'lib/outside-assistant-turn-tools.ts',
  'lib/outside-assistant.mjs',
  'lib/owner-link.mjs',
  'lib/owner-marks.mjs',
  'lib/page-alert.mjs',
  'lib/page-fade.ts',
  'lib/page-opening.ts',
  'lib/panel-cookies.ts',
  'lib/password.mjs',
  'lib/person-email.mjs',
  'lib/person-profile.mjs',
  'lib/person-use.mjs',
  'lib/personalities.mjs',
  'lib/project-marks.mjs',
  'lib/prompt-refresh.mjs',
  'lib/provider-entry.mjs',
  'lib/provider-limit.ts',
  'lib/provider-models.mjs',
  'lib/provider-switches.mjs',
  'lib/ran-out-accounts.mjs',
  'lib/raw-http.mjs',
  'lib/read-failed.ts',
  'lib/read-order.ts',
  'lib/ready-role-marks.ts',
  'lib/ready-roles.ts',
  'lib/redact.mjs',
  'lib/reference-text.mjs',
  'lib/rendered-search.mjs',
  'lib/reply-embeds.mjs',
  'lib/reply-files.mjs',
  'lib/reply-markdown.mjs',
  'lib/reply-speech.mjs',
  'lib/repository.mjs',
  'lib/request-body.mjs',
  'lib/role-templates.mjs',
  'lib/route-permissions.mjs',
  'lib/routine-runs.mjs',
  'lib/routine-schedule.mjs',
  'lib/routine-sentence.mjs',
  'lib/run-outcome.mjs',
  'lib/run-parts.mjs',
  'lib/running-routines.mjs',
  'lib/said-command.mjs',
  'lib/sandbox-command.mjs',
  'lib/screen-note-pictures.mjs',
  'lib/screen-stream.mjs',
  'lib/second-step.ts',
  'lib/secret-text.mjs',
  'lib/sending.ts',
  'lib/served-models.mjs',
  'lib/setting-search.mjs',
  'lib/setup-code.mjs',
  'lib/setup-link.mjs',
  'lib/shared-skills.mjs',
  'lib/side-job-names.mjs',
  'lib/side-jobs.mjs',
  'lib/sign-in-message.mjs',
  'lib/skill-invocation.mjs',
  'lib/skill-text.mjs',
  'lib/skills-page.mjs',
  'lib/skills-reaching.mjs',
  'lib/socket-person.mjs',
  'lib/standing-permissions.mjs',
  'lib/step-detail.mjs',
  'lib/stopped-turn.ts',
  'lib/subscription-providers.mjs',
  'lib/supabase-config.ts',
  'lib/supabase-settings.mjs',
  'lib/supabase.ts',
  'lib/tar-gz.mjs',
  'lib/task-drafts-skill.mjs',
  'lib/task-id.mjs',
  'lib/test-hooks.mjs',
  'lib/thinking-fold.ts',
  'lib/thinking-label.mjs',
  'lib/thinking-sound.ts',
  'lib/tool-key-groups.mjs',
  'lib/turn-cards.mjs',
  'lib/turn-filing.ts',
  'lib/unsent-draft.ts',
  'lib/updates.mjs',
  'lib/upkeep-schedule.mjs',
  'lib/uuid.mjs',
  'lib/voice-live-session.ts',
  'lib/voice-preferences.mjs',
  'lib/wake-capture.ts',
  'lib/wake-stream.mjs',
  'lib/web-role.mjs',
  'lib/web-upgrades.mjs',
  'lib/whole-answer.mjs',
  'lib/wired.tsx',
  'lib/work-date.mjs',
  'lib/work-sandbox-image.mjs',
  'lib/zip-stored.mjs',
];

/** The minutes of tests the stage plans for (#3536), on one runner's four lanes. Specs past it are left to `Full suite after
 * merge`. */
export const BUDGET_SECONDS = 20 * 60;
/** The browser test lanes a runner of the job has (its GTMWORKS_TEST_LANES). */
export const LANES = 4;
/** The minutes of tests one runner of the stage is given (#4182). On one runner alone the stage took 23.6 minutes at the
 * median of 80 green pull request runs of 2026-12-21 and 22, and was the last to end on most of them: about 4 minutes of
 * setup (the images, four lanes, the build), then all of its specs. So the specs are split over as many runners as give
 * each about as long to test as it took to set up, four at most (the budget above): fewer specs take fewer runners. */
export const RUNNER_SECONDS = 5 * 60;

/** Every area of the app, from its folders: the ones the map names and every folder under `app/c/[slug]/` and `app/api/`
 * that is not a route group, a slot or a dynamic segment. */
export function appAreas(root = '.') {
  const folders = dir => {
    try {
      return readdirSync(`${root}/${dir}`).filter(name => !/^[[(@]/.test(name) && statSync(`${root}/${dir}/${name}`).isDirectory());
    } catch {
      return [];
    }
  };
  return [...new Set([...Object.keys(AREA_SPECS), ...folders('app/c/[slug]'), ...folders('app/api'), ...folders('addons')])].sort();
}

/** A path inside a folder under `app/c/[slug]/` or `app/api/`, the folder's name captured. */
const APP_PATH = /^app\/(?:c\/\[slug\]|api)\/([^/]+)\//;

/** The area a changed path under `app/c/[slug]/` or `app/api/` names, whether or not its folder is still there: none for a
 * file at the top, a route group, a slot or a dynamic segment. */
export function appSegment(path) {
  const app = APP_PATH.exec(path);
  return app && !/^[[(@]/.test(app[1]) ? app[1] : null;
}

/** The areas a name starts in, as a whole name or before a `-`, a `.` or a `/`. */
const areasNamed = (name, areas) => areas.filter(area => name === area || ['-', '.', '/'].some(end => name.startsWith(`${area}${end}`)));

/** The areas a changed path belongs to: its app area, an Add-on area, a shared component's area, the shared shell's
 * cross-screen set, or every area a `lib/` file is named after (#3941). */
export function areasOf(path, areas) {
  if (APP_PATH.test(path)) {
    const area = appSegment(path);
    if (area) return areas.includes(area) ? [area] : [];
  }
  if (SHARED_SHELL.test(path)) return areas.includes('shell') ? ['shell'] : [];
  const addon = /^addons\/([^/]+)\//.exec(path);
  if (addon) return areas.includes(addon[1]) ? [addon[1]] : [];
  if (path.startsWith('components/')) {
    for (const [prefix, area] of Object.entries(COMPONENT_AREAS)) {
      if ((prefix.endsWith('/') ? path.startsWith(prefix) : path === prefix) && areas.includes(area)) return [area];
    }
    return [];
  }
  const lib = /^lib\/([^/]+)/.exec(path);
  if (lib) return areasNamed(lib[1], areas);
  if (path.startsWith('app/')) {
    const named = areasNamed(path.slice(path.lastIndexOf('/') + 1), areas);
    if (named.length) return named;
    return areas.includes('shell') ? ['shell'] : [];
  }
  return [];
}

const globRegex = glob => new RegExp(`^${glob.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

/** An area's spec files, by name, out of `specs` (the names in tests/). */
export function specsOf(area, specs) {
  const globs = (AREA_SPECS[area] ?? [`${area}*.spec.ts`]).map(globRegex);
  return specs.filter(spec => globs.some(glob => glob.test(spec)));
}

/**
 * The spec files a change runs, `{ run, left }`, both as `tests/<name>` in file order. `run` is every spec of the areas the
 * change touches (the app's folders and the ones its paths name, a deleted folder's included), and the layout walk when it
 * can alter what a screen draws, but the `repeated` ones, which the `specs` stage runs ten times. When they plan past
 * `budget` seconds on `lanes` lanes, `run` takes FIRST_SPECS, then the shortest first, each one that still fits, so a long
 * file never keeps the others out (#4272); `left` holds the ones that do not fit, which the full suite runs after the
 * merge. One spec always runs, however long. `runners` is how many runners share `run`, one for each RUNNER_SECONDS of it.
 */
export function selectSpecs(paths, { repeated = [], areas = appAreas(), specs = browserSpecs(), times = shardTimes(), budget = BUDGET_SECONDS, lanes = LANES } = {}) {
  const skip = new Set(repeated);
  // The app's areas, and every one a changed path names, its folder deleted or not (#3557).
  const named = [...new Set([...areas, ...paths.map(appSegment).filter(Boolean)])];
  const chosen = new Set();
  for (const area of new Set(paths.flatMap(path => areasOf(path, named)))) {
    for (const spec of specsOf(area, specs)) chosen.add(spec);
  }
  if (paths.some(path => DRAWS.test(path)) && specs.includes(WALK_SPEC)) chosen.add(WALK_SPEC);
  const all = [...chosen].filter(spec => !skip.has(`tests/${spec}`)).sort();
  const planned = files => plannedSeconds(files, times, lanes);
  let run = all;
  if (planned(all) > budget) {
    const rank = spec => (FIRST_SPECS.indexOf(spec) + 1) || FIRST_SPECS.length + 1;
    const seconds = new Map(all.map(spec => [spec, planned([spec])]));
    const order = [...all].sort((a, b) => rank(a) - rank(b) || seconds.get(a) - seconds.get(b) || a.localeCompare(b));
    run = [];
    // Again until nothing more fits: a file added can move the others to other lanes and make room for one passed over.
    for (let before = -1; before < run.length;) {
      before = run.length;
      for (const spec of order) if (!run.includes(spec) && planned([...run, spec]) <= budget) run.push(spec);
    }
    if (!run.length) run = order.slice(0, 1);
    run.sort();
  }
  const kept = new Set(run);
  const runners = Math.min(Math.ceil(planned(run) / RUNNER_SECONDS), run.length);
  return { runners, run: run.map(spec => `tests/${spec}`), left: all.filter(spec => !kept.has(spec)).map(spec => `tests/${spec}`) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'plan') {
    console.error('usage: node scripts/area-specs.mjs plan [<specs stage list, -z>] < <git diff --name-only -z>');
    process.exit(2);
  }
  const list = text => text.replace(/\0$/, '').split('\0').filter(Boolean);
  const paths = list(readFileSync(0, 'utf8'));
  const repeated = process.argv[3] ? list(readFileSync(process.argv[3], 'utf8')) : [];
  const { run, left, runners } = selectSpecs(paths, { repeated });
  console.log(run.length ? `The areas this change touches run ${run.length} browser spec file(s) once, on ${runners} runner(s): ${run.join(' ')}` : 'This change touches no app area with browser specs.');
  if (left.length) console.log(`Past the stage's ${BUDGET_SECONDS / 60} minutes, left to Full suite after merge: ${left.join(' ')}`);
  const lines = `area-specs-run=${run.length > 0}\narea-specs-shards=${JSON.stringify(Array.from({ length: runners }, (_, n) => n + 1))}\narea-specs=${run.join(' ')}\narea-specs-left=${left.join(' ')}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
}
