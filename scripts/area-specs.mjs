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
// (`DRAWS`, #4272). The first run and fresh install journeys run on a change to any file the app is made of, whatever its name
// (`JOURNEY_SPECS`, #5096). A spec file named after a changed file runs too, whatever its area (`specsNamed`, #4182). Every tracked source file under app/, components/, addons/<name>/ and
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
import { appSource } from './ci-areas.mjs';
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

/** The first run and fresh install journeys (the `first-run` project of playwright.config.ts, which runs them after every
 * other spec). They set up an install and walk the app, so a change to any file it is made of (`appSource`,
 * scripts/ci-areas.mjs) runs them, on top of the budget: it never leaves them out, and they take no other spec's room (#5096). */
export const JOURNEY_SPECS = ['first-run.spec.ts', 'first-owner.spec.ts', 'fresh-install-journey.spec.ts'];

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
  // The Device app (#5783): its own spec, and the screens its door opens, whose specs run through both (tests/doors.ts).
  ...Object.fromEntries(['device', 'screens', 'actions'].map(area => [area, ['device-app*.spec.ts', 'device-work*.spec.ts', 'all-conversations*.spec.ts', 'sidebar-doors*.spec.ts']])),
  // What the install keeps of a person's open tabs (#5795): the strip's specs.
  'open-tabs': ['chat-tabs*.spec.ts'],
  // The pages of Work with a folder of their own are the whiteboards' (#5050).
  work: ['whiteboards*.spec.ts'],
};

/** Paths outside the app areas that browser spec files cover: shared components and the shared shell, each mapped to the
 * area whose specs drive it (#3941). A component not listed here maps to no area until it gets its decision. */
export const COMPONENT_AREAS = {
  'components/agent-face.tsx': 'agent-face',
  'components/face-life.ts': 'agent-face',
  'components/face-moments.tsx': 'agent-face',
  'components/app-tile.tsx': 'apps',
  // How the board carries a Task (#5415): the Kanban board's own, beside its components under paperclip/.
  'components/board-carry.ts': 'kanban',
  'components/board-carry-store.ts': 'kanban',
  'components/board-icon.tsx': 'board',
  'components/file-name.tsx': 'library',
  'components/logos.ts': 'company-sign-in',
  'components/shell-icon.tsx': 'shell',
  'components/paperclip/': 'kanban',
};

/** The shared shell's files (#3941): every screen draws them, so a change runs the cross-screen set. */
const SHARED_SHELL = /^(?:app\/shell(?:\/.*|\.tsx|\.css|-[\w-]+\.tsx)|app\/(?:frame|company-frame|window-parts|layout|page-frame)\.tsx|app\/c\/\[slug\]\/frame-read\.ts|app\/(?:tokens|globals)\.css|lib\/design-tokens\.mjs)$/;

/** The Device app's files: its folder, and what the server and the pages have for it. */
const DEVICE = /^(?:device\/|app\/device\/|lib\/(?:device-|page-read|document-marks))/;

/** Tracked source files under app/, components/, addons/<name>/ and lib/ that no browser spec drives but the journeys; a new source path must
 * map to an area, share its first word with a spec file's name (specsNamed) or be listed here (tests/area-specs.test.mjs, #3941),
 * a folder with its `/` for every file in it. */
export const NO_BROWSER_SPECS = [
  'lib/addable-people.mjs',
  'lib/approval-asked.mjs',
  'lib/approval-queue.ts',
  'lib/waiting-everywhere.ts',
  'lib/arabic-search.mjs',
  'lib/archive-stops.ts',
  'lib/arrivals.ts',
  'lib/attachment-preview.mjs',
  'lib/attachments.mjs',
  'lib/authored-title.tsx',
  'lib/backup-store.mjs',
  'lib/backup.mjs',
  'lib/bidi.tsx',
  'lib/box-place.mjs',
  'lib/browser-supabase.ts',
  'lib/build-identity.mjs',
  'lib/byte-range.mjs',
  'lib/call-gate.mjs',
  'lib/client-address.mjs',
  'lib/clipboard.ts',
  'lib/composer-focus.ts',
  'lib/composer-mentions.mjs',
  'lib/composer-undo.mjs',
  'lib/cookie-session.mjs',
  'lib/date-format.mjs',
  'lib/default-model.mjs',
  'lib/diagnostics.mjs',
  'lib/embed-consent.ts',
  'lib/emoji-shortcodes.mjs',
  'lib/emoji-table.ts',
  'lib/engine/ad-spend.mjs',
  'lib/engine/bot-chat.mjs',
  'lib/engine/charts.mjs',
  'lib/engine/config.mjs',
  'lib/engine/contract.mjs',
  'lib/engine/curator.mjs',
  'lib/engine/figures.mjs',
  'lib/engine/files.mjs',
  'lib/engine/gtmworks-plugin/__init__.py',
  'lib/engine/gtmworks-plugin/account_states.py',
  'lib/engine/gtmworks-plugin/acts.py',
  'lib/engine/gtmworks-plugin/ad_spend.py',
  'lib/engine/gtmworks-plugin/after_choice.py',
  'lib/engine/gtmworks-plugin/after_store.py',
  'lib/engine/gtmworks-plugin/after_tool.py',
  'lib/engine/gtmworks-plugin/app_read.py',
  'lib/engine/gtmworks-plugin/app_reach.py',
  'lib/engine/gtmworks-plugin/app_sign_ins.py',
  'lib/engine/gtmworks-plugin/app_box.py',
  'lib/engine/gtmworks-plugin/apps.py',
  'lib/engine/gtmworks-plugin/arabic_pdfs.py',
  'lib/engine/gtmworks-plugin/asked_calls.py',
  'lib/engine/gtmworks-plugin/askers.py',
  'lib/engine/gtmworks-plugin/auto_load.py',
  'lib/engine/gtmworks-plugin/background_input.py',
  'lib/engine/gtmworks-plugin/board.py',
  'lib/engine/gtmworks-plugin/board_manage.py',
  'lib/engine/gtmworks-plugin/builds.py',
  'lib/engine/gtmworks-plugin/code_output.py',
  'lib/engine/gtmworks-plugin/code_shell.py',
  'lib/engine/gtmworks-plugin/colleagues.py',
  'lib/engine/gtmworks-plugin/connections.py',
  'lib/engine/gtmworks-plugin/dashboard/plugin_api.py',
  'lib/engine/gtmworks-plugin/edits.py',
  'lib/engine/gtmworks-plugin/figure_ask.py',
  'lib/engine/gtmworks-plugin/figure_five.py',
  'lib/engine/gtmworks-plugin/figure_routes.py',
  'lib/engine/gtmworks-plugin/figure_store.py',
  'lib/engine/gtmworks-plugin/figure_tool.py',
  'lib/engine/gtmworks-plugin/figures.py',
  'lib/engine/gtmworks-plugin/file_versions.py',
  'lib/engine/gtmworks-plugin/generated.py',
  'lib/engine/gtmworks-plugin/given_up.py',
  'lib/engine/gtmworks-plugin/handed.py',
  'lib/engine/gtmworks-plugin/helper_images.py',
  'lib/engine/gtmworks-plugin/hub.py',
  'lib/engine/gtmworks-plugin/image_fallback.py',
  'lib/engine/gtmworks-plugin/kept_commands.py',
  'lib/engine/gtmworks-plugin/library.py',
  'lib/engine/gtmworks-plugin/lines.py',
  'lib/engine/gtmworks-plugin/listing.py',
  'lib/engine/gtmworks-plugin/live_message.py',
  'lib/engine/gtmworks-plugin/live_reply.py',
  'lib/engine/gtmworks-plugin/look_script.py',
  'lib/engine/gtmworks-plugin/look_store.py',
  'lib/engine/gtmworks-plugin/marks.py',
  'lib/engine/gtmworks-plugin/names.py',
  'lib/engine/gtmworks-plugin/odoo_records.py',
  'lib/engine/gtmworks-plugin/outward.py',
  'lib/engine/gtmworks-plugin/owned_commands.py',
  'lib/engine/gtmworks-plugin/patch_paths.py',
  'lib/engine/gtmworks-plugin/pause.py',
  'lib/engine/gtmworks-plugin/pause_ends.py',
  'lib/engine/gtmworks-plugin/pause_tool.py',
  'lib/engine/gtmworks-plugin/plan.py',
  'lib/engine/gtmworks-plugin/presses.py',
  'lib/engine/gtmworks-plugin/profile_reads.py',
  'lib/engine/gtmworks-plugin/prompts.py',
  'lib/engine/gtmworks-plugin/questions.py',
  'lib/engine/gtmworks-plugin/quick_commands.py',
  'lib/engine/gtmworks-plugin/reactions.py',
  'lib/engine/gtmworks-plugin/recall.py',
  'lib/engine/gtmworks-plugin/recordings.py',
  'lib/engine/gtmworks-plugin/reference_audio.py',
  'lib/engine/gtmworks-plugin/removals.py',
  'lib/engine/gtmworks-plugin/reserved.py',
  'lib/engine/gtmworks-plugin/reports.py',
  'lib/engine/gtmworks-plugin/granted.py',
  'lib/engine/gtmworks-plugin/made_routines.py',
  'lib/engine/gtmworks-plugin/results.py',
  'lib/engine/gtmworks-plugin/routine_after.py',
  'lib/engine/gtmworks-plugin/routine_gate.py',
  'lib/engine/gtmworks-plugin/routine_looks.py',
  'lib/engine/gtmworks-plugin/routine_history.py',
  'lib/engine/gtmworks-plugin/routine_prints.py',
  'lib/engine/gtmworks-plugin/routine_week.py',
  'lib/engine/gtmworks-plugin/routines.py',
  'lib/engine/gtmworks-plugin/sales.py',
  'lib/engine/gtmworks-plugin/sandbox_away.py',
  'lib/engine/gtmworks-plugin/skill_keys.py',
  'lib/engine/gtmworks-plugin/saves.py',
  'lib/engine/gtmworks-plugin/screen_page.py',
  'lib/engine/gtmworks-plugin/screen_turns.py',
  'lib/engine/gtmworks-plugin/servers.py',
  'lib/engine/gtmworks-plugin/session_reads.py',
  'lib/engine/gtmworks-plugin/session_store.py',
  'lib/engine/gtmworks-plugin/session_search.py',
  'lib/engine/gtmworks-plugin/settings_files.py',
  'lib/engine/gtmworks-plugin/told_files.py',
  'lib/engine/gtmworks-plugin/vault.py',
  'lib/engine/gtmworks-plugin/warm.py',
  'lib/engine/gtmworks-plugin/skill_box.py',
  'lib/engine/gtmworks-plugin/agent_plugins.py',
  'lib/engine/gtmworks-plugin/plugin_box.py',
  'lib/engine/gtmworks-plugin/skill_locks.py',
  'lib/engine/gtmworks-plugin/steers.py',
  'lib/engine/gtmworks-plugin/stops.py',
  'lib/engine/gtmworks-plugin/store.py',
  'lib/engine/gtmworks-plugin/subscription_accounts.py',
  'lib/engine/gtmworks-plugin/team_watch.py',
  'lib/engine/gtmworks-plugin/surface.py',
  'lib/engine/gtmworks-plugin/teamchat.py',
  'lib/engine/gtmworks-plugin/roster.py',
  'lib/engine/gtmworks-plugin/cards.py',
  'lib/engine/gtmworks-plugin/secret_call.py',
  'lib/engine/gtmworks-plugin/usage_outcomes.py',
  'lib/engine/gtmworks-plugin/vercel_env.py',
  'lib/engine/gtmworks-plugin/visits.py',
  'lib/engine/gtmworks-plugin/voice_note.py',
  'lib/engine/gtmworks-plugin/waiting.py',
  'lib/engine/gtmworks-plugin/side_job_refusals.py',
  'lib/engine/gtmworks-plugin/webhook_secrets.py',
  'lib/engine/gtmworks-plugin/webhook_tool.py',
  'lib/engine/gtmworks-plugin/webhook_turns.py',
  'lib/engine/gtmworks-plugin/webhooks.py',
  'lib/engine/gtmworks-plugin/work_faults.py',
  'lib/engine/gtmworks-plugin/whiteboards.py',
  'lib/engine/gtmworks-plugin/writers.py',
  'lib/engine/gtmworks-plugin/zips.py',
  'lib/engine/roster.mjs',
  'lib/engine/handle.mjs',
  'lib/engine/handle/company.mjs',
  'lib/engine/handle/names.mjs',
  'lib/engine/handle/seen-agents.mjs',
  'lib/engine/handle/surfaces.mjs',
  'lib/engine/handle/task-bulk.mjs',
  'lib/engine/handle/task-delete.mjs',
  'lib/engine/handle/task-recovery.mjs',
  'lib/engine/handle/task-window.mjs',
  'lib/engine/media-backends.mjs',
  'lib/engine/memory.mjs',
  'lib/engine/models.mjs',
  'lib/engine/orchestration.mjs',
  'lib/engine/pause.mjs',
  'lib/engine/plugin-package-write.mjs',
  'lib/engine/plugin-package.mjs',
  'lib/engine/plugin.mjs',
  'lib/engine/quick-commands.mjs',
  'lib/engine/read-batch.mjs',
  'lib/engine/read-paths.mjs',
  'lib/engine/read-scope.mjs',
  'lib/engine/runs.mjs',
  'lib/engine/sales.mjs',
  'lib/engine/same-read.mjs',
  'lib/engine/secret-scan.mjs',
  'lib/engine/souls.mjs',
  'lib/engine/speech.mjs',
  'lib/engine/tool-keys.mjs',
  'lib/engine/toolsets.mjs',
  'lib/engine/transport.mjs',
  'lib/engine/version.mjs',
  'lib/engine/visits.mjs',
  'lib/engine/wake.mjs',
  'lib/engine/wire.mjs',
  'lib/error-reporting.mjs',
  'lib/failure-notice.tsx',
  'lib/fetch-retry.mjs',
  'lib/file-changes.mjs',
  'lib/file-preview.mjs',
  'lib/fit-box.ts',
  'lib/foreign-log.mjs',
  'lib/former-members.ts',
  'lib/model-failure.mjs',
  'lib/new-task-key.ts',
  'lib/queued-rows.mjs',
  'lib/run-cause.mjs',
  'lib/same-name.mjs',
  'lib/shown-agents.ts',
  'lib/sent-ask.mjs',
  'lib/graceful-close.mjs',
  'lib/held-sockets.mjs',
  'lib/html-words.mjs',
  'lib/held-files.mjs',
  'lib/held-focus.ts',
  'lib/hydrated.ts',
  'lib/i18n-client.tsx',
  'lib/i18n.mjs',
  'lib/invitee-name.mjs',
  'lib/joined-socket.mjs',
  'lib/last-chat.ts',
  'lib/later.tsx',
  'lib/link.tsx',
  'lib/read-ahead.mjs',
  'lib/look-sources.mjs',
  'lib/made-agents.mjs',
  'lib/media-tags.mjs',
  'lib/menu-keys.ts',
  'lib/save-key.ts',
  'lib/menu-place.mjs',
  'lib/model-causes.ts',
  'lib/motion.ts',
  'lib/navigation.ts',
  'lib/new-id.ts',
  'lib/opens-here.ts',
  'lib/owner-link.mjs',
  'lib/owner-marks.mjs',
  'lib/panel-cookies.ts',
  'lib/person-email.mjs',
  'lib/person-profile.mjs',
  'lib/person-use.mjs',
  'lib/personalities.mjs',
  'lib/prompt-refresh.mjs',
  'lib/ran-out-accounts.mjs',
  'lib/raw-http.mjs',
  'lib/read-failed.ts',
  'lib/read-order.ts',
  'lib/read-whole.mjs',
  'lib/redact.mjs',
  'lib/reference-text.mjs',
  'lib/rendered-search.mjs',
  'lib/repository.mjs',
  'lib/route-permissions.mjs',
  'lib/route-permissions/',
  'lib/run-outcome.mjs',
  'lib/run-parts.mjs',
  'lib/running-routines.mjs',
  'lib/said-command.mjs',
  'lib/sandbox-command.mjs',
  'lib/second-step.ts',
  'lib/secret-text.mjs',
  'lib/sending.ts',
  'lib/served-models.mjs',
  'lib/setup-code.mjs',
  'lib/setup-link.mjs',
  'lib/shared-reads.mjs',
  'lib/shared-skills.mjs',
  'lib/side-job-names.mjs',
  'lib/side-jobs.mjs',
  'lib/silent-reply.mjs',
  'lib/silent-turn.ts',
  'lib/socket-person.mjs',
  'lib/step-detail.mjs',
  'lib/step-words.mjs',
  'lib/stopped-turn.ts',
  'lib/subscription-providers.mjs',
  'lib/supabase-config.ts',
  'lib/supabase-settings.mjs',
  'lib/supabase.ts',
  'lib/tar-gz.mjs',
  'lib/task-drafts-skill.mjs',
  'lib/task-id.mjs',
  'lib/task-news.ts',
  'lib/test-hooks.mjs',
  'lib/thinking-fold.ts',
  'lib/thinking-label.mjs',
  'lib/thinking-sound.ts',
  'lib/time-zone.mjs',
  'lib/tool-key-groups.mjs',
  'lib/top-modal.ts',
  'lib/turn-cards.mjs',
  'lib/turn-filing.ts',
  'lib/upkeep-schedule.mjs',
  'lib/uuid.mjs',
  'lib/voice-live-session.ts',
  'lib/voice-preferences.mjs',
  'lib/wake-capture.ts',
  'lib/wake-stream.mjs',
  'lib/whole-answer.mjs',
  'lib/wired.tsx',
  'lib/within-limit.ts',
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
  if (DEVICE.test(path)) return areas.includes('device') ? ['device'] : [];
  const lib = /^lib\/([^/]+)/.exec(path);
  if (lib) return areasNamed(lib[1], areas);
  if (path.startsWith('app/')) {
    const named = areasNamed(path.slice(path.lastIndexOf('/') + 1), areas);
    if (named.length) return named;
    return areas.includes('shell') ? ['shell'] : [];
  }
  return [];
}

/** Files whose browser specs carry another name than their own, by the start of the path. */
const SPEC_NAMES = {
  // The list of chats is the sidebar's (`sidebar-*.spec.ts`).
  'app/recent-chats.tsx': 'sidebar',
  'app/conversation-row.tsx': 'sidebar',
  'app/conversation-places.tsx': 'sidebar',
  'app/conversation-card.tsx': 'sidebar',
  'app/conversation-sheet.tsx': 'sidebar',
  'app/shell/rows.css': 'sidebar',
  'app/shell/row-facts.css': 'sidebar',
  // Acts on many: the Kanban's bulk bar, archive and delete go through it.
  'lib/in-parts.mjs': 'kanban',
  // The browsers a person's notifications go to (#4439).
  'lib/push-devices.mjs': 'plan-board-notifications',
  // That an Agent answered, told to the person who wrote (#5081).
  'lib/agent-answer-push.mjs': 'agent-answers',
  'lib/looking.mjs': 'agent-answers',
  'lib/team-chat-told.mjs': 'agent-answers',
  'app/chat-told.ts': 'agent-answers',
  'lib/beacon.ts': 'agent-answers',
  'lib/lists-at-start.ts': 'sidebar',
  'lib/session-words.ts': 'sidebar',
  'lib/together.mjs': 'connected-tools',
  'lib/session-word-reads.ts': 'sidebar',
  // The names of the boards open as tabs (#5171).
  'lib/tab-boards.mjs': 'board-tabs',
  'lib/side-frame.ts': 'beside',
  // A chat's Turns and sessions on the Engine, which only the chat's own specs drive.
  'lib/engine/turns': 'conversation',
  'lib/engine/sessions.mjs': 'conversation',
  // The Company's saved sign-ins, driven by their Settings page's spec (#5403); a socket's one exchange carries them.
  'lib/engine/saved-sign-ins.mjs': 'settings-sign-ins',
  'lib/engine/socket-talk.mjs': 'settings-sign-ins',
  'lib/saved-sign-ins.mjs': 'settings-sign-ins',
  'app/api/saved-sign-ins/': 'settings-sign-ins',
  'lib/sign-in-site.mjs': 'settings-sign-ins',
  // A sent image on the sender's screen and on another Member's (#4534).
  'lib/sent-images.ts': 'team-chat',
  // A compaction's summary folded into a message, drawn by a Team chat and a private Conversation (#4624).
  'lib/compaction-carrier.mjs': 'team-chat',
  // A message's words as one plain line: an answered message's line and the Agent's previews (#5083).
  'lib/plain-line.mjs': 'team-chat',
  // The bell's lines for a person mentioned in a Team chat (#5084).
  'app/shell-mentions.tsx': 'team-chat',
  // The door every send and live read passes (#4494); the takeover itself is measured alone (tests/takeover.spec.ts).
  'lib/holding': 'conversation',
  'lib/takeover.mjs': 'conversation',
  'lib/passed-on.mjs': 'conversation',
  // When an open page may load itself for a new version (#5814).
  'lib/quiet-moment.ts': 'page-loads-itself',
  'lib/new-release.ts': 'page-loads-itself',
  // Whether the install answers, and what the Device app keeps for when it does not (#5796).
  'lib/install-reach.ts': 'device-app-offline',
  'lib/kept-reads.ts': 'device-app-offline',
  'lib/messages/areas/connection': 'device-app-offline',
  'app/reach-line': 'device-app-offline',
};

const wordsOf = name => name.replace(/\.(?:d\.mts|tsx?|mjs|css|json|py|spec\.ts)$/, '').split(/[/.-]/).filter(Boolean);
const sameWord = (one, other) => one === other || `${one}s` === other || one === `${other}s`;

/** The words a source file is named by: its path under app/, lib/, components/ or addons/, without the folders that only sort
 * (`c/[slug]`, `api`, `engine`, `messages/areas`, an Add-on's `public`, `page`, `store` and `routes`). None for any other file. */
function nameWords(path) {
  const alias = Object.keys(SPEC_NAMES).find(start => path.startsWith(start));
  if (alias) return SPEC_NAMES[alias].split('-');
  const inside = /^(?:app\/(?:c\/\[slug\]\/|api\/)?|lib\/(?:engine\/|messages\/areas\/)?|addons\/|components\/)(.+)$/.exec(path);
  return inside && !path.startsWith('lib/whats-new/') ? inside[1].split('/').filter(part => !/^(?:[[(@].*|public|page|store|routes)$/.test(part)).flatMap(wordsOf) : [];
}

/** The spec files named after a path (#4182), each with how many words from the start the two names share:
 * `app/conversation/shelf.tsx` and `lib/conversation-shelf.mjs` share two with `conversation-shelf.spec.ts` and one with every
 * other `conversation-*.spec.ts`. A chat's own files named no area, so a change to them ran none of its 37 specs. */
export function specsNamed(path, specs) {
  const words = nameWords(path);
  return new Map(specs.map(spec => {
    const name = wordsOf(spec);
    let shared = 0;
    while (shared < words.length && shared < name.length && sameWord(words[shared], name[shared])) shared++;
    return /** @type {const} */ ([spec, shared]);
  }).filter(([, shared]) => shared));
}

const globRegex = glob => new RegExp(`^${glob.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

/** An area's spec files, by name, out of `specs` (the names in tests/). */
export function specsOf(area, specs) {
  const globs = (AREA_SPECS[area] ?? [`${area}*.spec.ts`]).map(globRegex);
  return specs.filter(spec => globs.some(glob => glob.test(spec)));
}

/**
 * The spec files a change runs, `{ run, left }`, both as `tests/<name>` in file order. `run` is every spec of the areas the
 * change touches (the app's folders and the ones its paths name, a deleted folder's included), every spec named after a file it
 * touches (specsNamed), the layout walk when it can alter what a screen draws, and the journeys when it touches a file the app
 * is made of (JOURNEY_SPECS), but the `repeated` ones, which the `specs`
 * stage runs ten times. When they plan past `budget` seconds on `lanes` lanes, `run` takes FIRST_SPECS, then the ones that share
 * two words or more with a changed file, then the areas' own, then the rest, in each the shortest first and each one that still
 * fits, so a long file never keeps the others out (#4272); `left` holds the ones that do not fit, which the full suite runs after the
 * merge. One spec always runs, however long, and the journeys always do, beside the
 * budget; an empty list, a change nobody could read, runs the journeys. `runners` is how many runners share `run`, one for each RUNNER_SECONDS of it.
 */
export function selectSpecs(paths, { repeated = [], areas = appAreas(), specs = browserSpecs(), times = shardTimes(), budget = BUDGET_SECONDS, lanes = LANES } = {}) {
  const skip = new Set(repeated);
  // The app's areas, and every one a changed path names, its folder deleted or not (#3557).
  const named = [...new Set([...areas, ...paths.map(appSegment).filter(Boolean)])];
  // Each spec with how near it is to the change: the words it shares with a changed file's name, an area's own between one and two.
  /** @type {Map<string, number>} */
  const near = new Map();
  const add = (/** @type {string} */ spec, /** @type {number} */ by) => near.set(spec, Math.max(near.get(spec) ?? 0, by));
  for (const area of new Set(paths.flatMap(path => areasOf(path, named)))) {
    for (const spec of specsOf(area, specs)) add(spec, 1.5);
  }
  for (const path of paths) for (const [spec, shared] of specsNamed(path, specs)) add(spec, shared);
  if (paths.some(path => DRAWS.test(path)) && specs.includes(WALK_SPEC)) add(WALK_SPEC, 1.5);
  const kept = spec => !skip.has(`tests/${spec}`);
  const journeys = JOURNEY_SPECS.filter(spec => specs.includes(spec) && kept(spec) && (near.has(spec) || !paths.length || paths.some(appSource)));
  const all = [...near.keys()].filter(spec => kept(spec) && !journeys.includes(spec)).sort();
  const planned = files => plannedSeconds(files, times, lanes);
  let run = all;
  if (planned(all) > budget) {
    const rank = spec => (FIRST_SPECS.indexOf(spec) + 1) || FIRST_SPECS.length + 1;
    const seconds = new Map(all.map(spec => [spec, planned([spec])]));
    const order = [...all].sort((a, b) => rank(a) - rank(b) || near.get(b) - near.get(a) || seconds.get(a) - seconds.get(b) || a.localeCompare(b));
    run = [];
    // Again until nothing more fits: a file added can move the others to other lanes and make room for one passed over.
    for (let before = -1; before < run.length;) {
      before = run.length;
      for (const spec of order) if (!run.includes(spec) && planned([...run, spec]) <= budget) run.push(spec);
    }
    if (!run.length) run = order.slice(0, 1);
  }
  const left = all.filter(spec => !run.includes(spec));
  run = [...run, ...journeys].sort();
  const runners = Math.min(Math.ceil(planned(run) / RUNNER_SECONDS), run.length, Math.ceil(budget / RUNNER_SECONDS));
  return { runners, run: run.map(spec => `tests/${spec}`), left: left.map(spec => `tests/${spec}`) };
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
