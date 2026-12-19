file: `cloud-session.test.mjs`
promise: A cloud session's machine (#485)
promise, with stand-ins for npm, docker, dockerd, pgrep and ps: outside a cloud session (`CLAUDE_CODE_REMOTE` not `true`) the SessionStart hook `scripts/cloud-session-setup.sh` runs nothing; inside one it starts `dockerd` detached once and runs `npm ci` only when `package-lock.json` changed or `node_modules` is missing; `docker` waits for the daemon it started and names the failure when `dockerd` is not installed; before it starts dockerd it removes a `containerd.pid` or `docker.pid` whose pid is not a running `containerd` or `dockerd`, with containerd's sockets, and leaves a live daemon's pid files and those outside a cloud session alone, and a running dockerd is not started twice (#522)
promise; `browser` installs Chromium only when Playwright's own build is missing; `.claude/settings.json` runs the hook at session start (the skills are vendored, `matt-skills.test.mjs`)
promise; `npm run cloud:up`, `cloud:down` and `cloud:verify` name their scripts, `docs/agents/cloud-verify.md` exists and AGENTS.md points at it, and `cloud:up` refuses an unknown argument before starting anything; `next dev` keeps every page it compiled (`onDemandEntries`) and the journey compiles its pages before it walks them, so no dev-server reload drops a press mid-walk; `stamp` records CI's restored node_modules as the lock file's so `deps` installs nothing, and fails with no node_modules (#1221)
promise; AGENTS.md's "Cloud sessions" tells a session to ask Hermes in a comment on its issue whose first words are `ASK-HERMES:`, with its default, where Hermes's answer arrives and that it can take an hour, and the rule near the top points a cloud session there (#1518).
promise; the journey asks the routes a Conversation uses once before it walks, so no first compile keeps the reply to its first message off the page (#2738)
promise; AGENTS.md's "Browser spec, run locally:" line runs one spec on its own lane with `npx playwright test <file>`, `docs/agents/cloud-verify.md` says the `cloud:up` app has no email, photos or maps, and a Playwright config of a session's own (`playwright.local.*`, `playwright.*.local.*`) is ignored while `playwright.config.ts` is kept (#2868)
promise; `docs/agents/pull-requests.md` has "An acceptance line this session cannot prove": the line leaves the pull request at once on an `ASK-HERMES:` default of `Refs #<n>` instead of `Closes`, ending with its completion criterion, and AGENTS.md's "Read when" leads a pointer line with that trigger (#3725)
runtime: 0.5 s
also guarded by: `npm run cloud:up` and `npm run cloud:verify`
also guarded by, run by hand in a cloud session
decision: new (#485)
decision, stale pid files (#522)
decision, stamp (#1221)
decision, ASK-HERMES (#1518)
decision, extended (#2738)
decision, browser spec run locally (#2868)
