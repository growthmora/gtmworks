---
status: accepted
date: 2026-12-06
---

# A backup leaves out what an Engine rebuilds, and every link

> Amended 2026-12-30: decision 2 no longer leaves out a file's second name. It cost an Agent's work: Git makes a copy of a
> repository on the same disk out of second names, and after a restore that copy had lost its objects ("bad object
> HEAD"). A file with several names is now in the archive under each of them, as a file of its own.

From #1803. Every update that drops tables backs the whole install up and checks the archive first (#1295), and that
check refuses any link member, so a restore never writes outside the volumes it replaces (#378, C15). An Engine that
has installed a tool holds thousands of links, so on every install that runs Agents the check failed and no such update
could pass: the live install stayed on one release from 2026-12-04, with a `*.failed-check` archive for each try.

## Context

- An Engine's data volume (`/opt/data`, `HERMES_HOME`) holds, beside what its Company owns, what the Engine's package
  manager (`pm/`, Hermes v0.23.0) makes by itself:
  - `cache/uv/`: the uv cache, about 160 links per Engine, relative ones into `cache/uv/archive-v0/`. Hermes seeds it
    from its image (`uv-cache/`) and treats it as throwaway (`pm/packages.py`, `uv_cache_dir`).
  - `installs/<key>/`: the dependency environments the Engine's own install committed, under `environments/`, each a
    venv of about 13,000 files whose `bin/python` is an absolute link into the Engine's image
    (`/opt/hermes/tools/python-…`), with `facts.json` beside them naming the one selected.
  - `environments/<name>/`: isolated tool environments (`pm.ensure_environment`), venvs linked the same way.
- An absolute link points into the image of the release that made it, not into the volume: the issue's second rule
  (a link whose target leaves its volume is left out or refused, never followed) leaves no venv working once its
  interpreter's link is gone, so these cannot be kept with their links.
- `facts.json` is the completion record of the environment it names: with that environment missing, Hermes refuses to
  start any process of that install ("dependency environment is missing or outside this install",
  `pm/environments.py`, `_recorded_venv`). Leaving out `installs/*/environments` alone would leave an Engine that
  never starts after a restore. Without `installs/<key>/` at all, the Engine starts as a new Engine of its image does,
  on the environment its image ships, which every install proof's Engines already run.

## Decision

1. **A backup leaves out what an Engine rebuilds**: each Engine's `cache/`, `installs/` and `environments/`, the three
   folders at its volume's root, whole. A folder of the same name deeper in the volume (a skill's own `cache/`) is kept.
2. **A backup leaves out every other link in an Engine's volume**, as it already did in a work folder (#399): each
   symbolic link, wherever its target points. A file with several names is no link in the archive: it is held under
   every name, each a file of its own, made so in the staging copy once nothing is held any more.
3. **A restore still refuses any link member**, so an archive never makes a restore follow a link or write outside the
   volumes it replaces; its refusal names the first refused entry (`Unsafe backup path. The first refused entry: …`).

## Consequences

- The archive is smaller by every Engine's tool environments and cache (about 13,000 files each), and a restore writes
  that much less.
- A file with several names takes its size in the archive's copy, and on the disk after a restore, once for each name.
- After a restore, an Engine runs on its image's own environment: a tool environment or an extra it had installed is
  installed again the next time it is asked for (`hermes pm install`, `pm.ensure_environment`), from the network. An
  update replaces the image those environments were built against anyway.
- A link an Agent kept in its Engine's volume outside those folders is not in the archive; the file it pointed to is.
  Whatever gtmworks or the Engine keeps as a link must be made again from what is in the archive as the Engine starts: an
  App's shared sign-in is ([ADR 0080](0080-one-sign-in-of-an-app-is-shared-by-the-agents-an-administrator-picked.md)).
