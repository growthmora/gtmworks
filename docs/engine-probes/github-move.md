# What an installed server and the one-line install see after the repository moves to an organization (#1216)

Run by Hermes on 2026-12-02, 04:03Z to 04:20Z, on a throwaway public repository, `omarabdo516/move-drill-1216`,
moved to `growthmora` with the transfer API. Every answer below is from a run; the commands are kept beside this
record: `probe.sh` reads every address an installed server and the one-line install read, with no token, and the
three workflows are the drill repository's own. The repository and both of its packages were deleted afterwards.

## Verdict

**The release channel follows the move by itself; the `main` channel does not.** Every old address an installed
server or the one-line install reads keeps answering after the move, with the current content. But the image of a
build made after the move lands under the new owner, in a new package, while the old package stays where it was and
never changes again. An install on the `main` channel reads `ghcr.io/<old owner>/gtmworks:main`, so it sees no newer
build after the move and stops updating, with no error.

Production is such an install today: its `.install-release` is
`ghcr.io/omarabdo516/gtmworks:main@sha256:d737c77b…`, and its `gtmworks.sh` holds `repository=omarabdo516/gtmworks`
(read over `ssh srv`, 2026-12-02).

So a build that teaches an installed server the new owner must reach `main`, and production must update to it,
**before** the transfer (#1217 before #1218). The README's one-line install needs no change at the moment of the move:
its old address keeps answering.

Four things the transfer leaves for #1218 to put back by hand:

1. **The tag ruleset's bypass list arrives empty.** `release tags: admins only` arrives with its rules, but without
   its bypass for the repository admin role, so after the move nobody, the organization's owner included, can push a
   `v*` tag. Put the bypass back right after the transfer.
2. **The first image pushed after the move makes a new, private package.** `ghcr.io/growthmora/gtmworks` and
   `ghcr.io/growthmora/gtmworks-sandbox` must be made public once in the browser before the first release's install
   test can read them anonymously (the README already says this for the first push).
3. **Every GitHub App stops acting on the repository.** Six act on gtmworks today and must be installed on the
   organization: Claude, CodeRabbit, Cursor, Supabase, Vercel and the ChatGPT Codex Connector.
4. **The repository's self-hosted runner** `omar-pc-ci_gtmworks` (label `pc-ci`) was not tested: the drill repository
   had none. No workflow on `main` asks for it today (`CI_RUNNER` is `ubuntu-latest`, and no workflow reads it).
   Read `gh api repos/growthmora/gtmworks/actions/runners` after the move.

## The five answers

### 1. The raw-file address under the old owner

It answers 200 directly, with no redirect, and serves what the repository holds now: a `scripts/get.sh` changed on
`main` after the move, and the same file under the tag `v0.0.2`, created after the move, both came back from
`raw.githubusercontent.com/omarabdo516/…`. The one-line install and an installed server's `gtmworks update`, which
read `get.sh` by this address, keep working.

### 2. The releases API under the old owner

It answers 301 to `https://api.github.com/repositories/<id>/releases?…`, and that answers 200 with every release,
`v0.0.2` included, published after the move. `curl -fsSL` (`scripts/get.sh`) and `fetch` (`lib/updates.mjs`) follow
it. The other old addresses also lead to the repository:

| Address under the old owner | First answer | Final answer |
| --- | --- | --- |
| `raw.githubusercontent.com/<old>/<repo>/main/…` and `/<tag>/…` | 200 | 200, current content |
| `api.github.com/repos/<old>/<repo>/releases` | 301 to `/repositories/<id>/releases` | 200, every release |
| `github.com/<old>/<repo>/releases/download/<tag>/<file>` | 301 to the new owner | 200, the file |
| `api.github.com/repos/<old>/<repo>/tarball/<tag>` | 301 to `/repositories/<id>/…` | 200 from `codeload`, new owner |
| `codeload.github.com/<old>/<repo>/tar.gz/<tag>` | 200 | 200 |
| `github.com/<old>/<repo>` | 301 to the new owner | 200 |
| `git push` to `git@github.com:<old>/<repo>.git` | accepted | |

GitHub allows 60 API reads an hour from one address with no token. The drill used up this server's 60, which came
back at 04:20Z; an installed server's update check shares that budget.

### 3. The images

- **Published before the move:** still pulled, anonymously, from the old path. `docker run
  ghcr.io/omarabdo516/move-drill-1216:before` printed `before from omarabdo516/move-drill-1216` after the move. The
  package stays with the personal account, public, and loses its link to the repository: the packages API gives it
  `"repository": null`.
- **Published after the move:** the same workflow, with `IMAGE: ghcr.io/${{ github.repository }}`, pushed to
  `ghcr.io/growthmora/move-drill-1216` (run log: `repository=growthmora/move-drill-1216`). That is a new package
  owned by the organization, linked to the repository and **private**: an anonymous read answered 403 `DENIED`, and
  `docker pull` with no login answered `unauthorized`. From inside the repository's own workflow it ran:
  `after from growthmora/move-drill-1216`.
- **The old path's `:main` stays where it was:** after the move, `ghcr.io/omarabdo516/move-drill-1216:main` still
  ran `before from omarabdo516/move-drill-1216`, while `ghcr.io/growthmora/move-drill-1216:main` ran `after …`. This
  is what leaves a `main`-channel install behind.

On the personal account, the first image pushed from the public repository was anonymously readable at once; on the
organization it was not.

### 4. The ruleset, the secret and the settings

| What | After the move |
| --- | --- |
| Ruleset `main: CI required (native path)`, a copy of gtmworks's | Arrives, active, rules unchanged (the `pull_request` rule gains the organization's `dismissal_restriction`, off). A direct push to `main` was refused with `GH013`. |
| Ruleset `release tags: admins only`, a copy of gtmworks's | Arrives, active, rules unchanged, **bypass list empty** (`current_user_can_bypass: never` for the organization's owner). A `v0.0.2` tag was refused with `GH013` until the bypass for the repository admin role was put back; then the tag and its release were made. |
| Secret `DRILL_SECRET` | Arrives: the check of a pull request opened after the move printed `secret DRILL_SECRET: present`. |
| Variable `DRILL_VAR` | Arrives with its value, `before-move`. |
| Immutable releases | Arrives on (`enabled: true`). |
| Auto-merge and delete branch on merge | Arrive on. A pull request opened after the move merged by auto-merge once its `check` was green. |
| `GITHUB_TOKEN` with `packages: write` | Pushes to the new owner's path, and could delete both packages, the organization's and the personal account's that had lost its link. |

### 5. The Apps

A pull request opened before the move got check suites from `claude`, `coderabbitai`, `cursor`, `supabase` and
`vercel`, and a comment from `coderabbitai[bot]`; they are installed on all of the personal account's repositories.
A pull request opened after the move got only `github-actions`. On gtmworks, the last five merged pull requests also
show `chatgpt-codex-connector[bot]`. Each must be installed on `growthmora`; what each asks for, from
`gh api apps/<slug>`:

| App | Permissions it asks for |
| --- | --- |
| Claude (`claude`) | actions, checks, contents, discussions, issues, pull requests, workflows: write; repository creation and repository hooks: write; administration, members, merge queues, metadata, statuses, vulnerability alerts: read |
| CodeRabbit (`coderabbitai`) | checks, contents, issues, pull requests, statuses, workflows: write; actions, discussions, members, merge queues, metadata: read |
| Cursor (`cursor`) | actions, checks, contents, discussions, issues, merge queues, pull requests, workflows: write; administration, deployments, emails, members, organization custom roles and properties, packages, pages, metadata, statuses: read |
| Supabase (`supabase`) | actions, checks, pull requests, workflows: write; contents, metadata: read |
| Vercel (`vercel`) | administration, checks, contents, deployments, issues, pull requests, repository hooks, statuses, workflows: write; actions, emails, members, metadata: read |
| ChatGPT Codex Connector (`chatgpt-codex-connector`) | actions, contents, issues, pull requests, workflows: write; checks, emails, metadata, statuses: read |

## How it was run

```sh
# The drill repository: scripts/get.sh read by its raw address, a release with install.sh, an image published by a
# workflow (image.yml), a check that reports whether the secret arrived (ci.yml), and gtmworks's two rulesets copied.
gh repo create omarabdo516/move-drill-1216 --public --source . --push
openssl rand -hex 16 | gh secret set DRILL_SECRET -R omarabdo516/move-drill-1216
gh variable set DRILL_VAR -R omarabdo516/move-drill-1216 --body before-move
gh api repos/omarabdo516/gtmworks/rulesets/<id> --jq '{name,target,enforcement,conditions,rules,bypass_actors}' \
  | gh api -X POST repos/omarabdo516/move-drill-1216/rulesets --input -       # for each of the two rulesets
gh api -X PUT repos/omarabdo516/move-drill-1216/immutable-releases
gh workflow run image.yml -R omarabdo516/move-drill-1216 -f tag=before
gh release create v0.0.1 -R omarabdo516/move-drill-1216 install.sh
sh probe.sh omarabdo516                                                         # before the move

# The move, then the same reads under both owners.
gh api -X POST repos/omarabdo516/move-drill-1216/transfer -f new_owner=growthmora
sh probe.sh omarabdo516; sh probe.sh growthmora
gh api repos/growthmora/move-drill-1216/rulesets/<id>                         # compared with gtmworks's
gh workflow run image.yml -R growthmora/move-drill-1216 -f tag=after
gh workflow run packages.yml -R growthmora/move-drill-1216                    # reads both packages from inside
DOCKER_CONFIG=$(mktemp -d) docker run --rm ghcr.io/<owner>/move-drill-1216:<tag>   # no login
gh api repos/<owner>/<repo>/commits/<branch>/check-suites --jq '.check_suites[].app.slug'   # the Apps
gh api apps/<slug> --jq .permissions

# Afterwards.
gh workflow run packages.yml -R growthmora/move-drill-1216 -f delete=yes       # both packages
# The repository itself was deleted in the browser (the CLI's token has no delete_repo scope).
```
