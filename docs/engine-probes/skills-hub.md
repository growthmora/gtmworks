# What the pinned Engine's skills hub does, for one Agent and for the Company (#1259)

**Everything the Skills screen needs is there, through the Engine's own hub routes and two of gtmworks's plugin.** An
Administrator searches the hub, reads a Skill's description, its whole SKILL.md, its file list and the Engine's own scan
before anything is installed; installs it on one Agent's profile or on the Company's shared space, which every Agent reads
as it reads a shared Skill, an Agent made afterwards included; sees an update and takes it; and removes it. The Engine has
no route that says which hub Skill has an update, nor one that updates one Skill alone (its own update takes every update
of a profile at once), so gtmworks's plugin does both with the Engine's own code (`lib/engine/gtmworks-plugin/hub.py`). No
account and no key is needed. Nothing a Skill holds runs on the Engine: the managed configuration now holds the Engine's
inline shell off (`skills.inline_shell: false`).
Measured on 2026-12-02 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's `scripts/engine-managed.yml` and gtmworks's
plugin mounted as an install mounts them.

Run it again with `sh docs/engine-probes/skills-hub/run.sh` (about two minutes, no Work sandbox). Profiles and the shared
space are made by gtmworks's own code, and every hub call is gtmworks's own driver (`lib/engine/skill-hub.mjs`). A step
that gets another answer than the one below exits non-zero. **Run it again at each Engine pin bump**: the plugin's routes
lean on the Engine's hub internals (`tools.skills_hub_install.check_for_skill_updates`, `tools.skills_hub.HubLockFile`,
`hermes_cli.skills_hub._has_local_edits`, `hermes_cli.web_routers._common.spawn_profile_action`,
`hermes_cli.web_server_profiles._config_profile_scope` and `_hub_action_name`).

**What this stack cannot show.** The probe's stack has no route out, so the hub's online sources (skills.sh, GitHub,
ClawHub, LobeHub, the Hermes index, well-known and URL sources) cannot answer. The Skills it installs are the Engine's own
catalogue, the official optional Skills the image ships (the `official` source, read from `/opt/hermes/optional-skills`),
and two catalogue Skills the probe writes into the container's catalogue stand for a hub Skill and its later version. An
install's Engine has the route out (its `engine` network is not internal, `scripts/engine-template.yml`), so there the
online sources answer as the Engine's own code says below; their answers were read from the source, not measured.

| Question | Answer |
| --- | --- |
| 1. The hub's routes and what each answers | `GET /api/skills/hub/sources?profile=` lists the sources (`official`, `hermes-index`, `skills-sh`, `well-known`, `url`, `github`, `clawhub`, `lobehub`, `browse-sh`) and the profile's installed hub Skills. `GET /api/skills/hub/search?q=&profile=` searches every source at once within 30 s and answers `{results:[{name,description,source,identifier,trust_level,repo,tags}],source_counts,timed_out,installed}`. `GET /api/skills/hub/official` lists the Engine's own catalogue from its disk. `GET /api/skills/hub/preview?identifier=` answers the Skill's `skill_md` and `files` without installing, 404 for one no source has. `GET /api/skills/hub/scan?identifier=` runs the install-time scan without installing: `{verdict, policy: allow/ask/block, findings[]}`. `POST /api/skills/hub/install {identifier}`, `POST /api/skills/hub/uninstall {name}` and `POST /api/skills/hub/update` each start `hermes -p <profile> skills …` in the background and answer `{ok, pid, name}`; `GET /api/actions/<name>/status` answers `{running, exit_code, lines}`. **With no route out the Engine's search finds nothing, even in its own catalogue** (its catalogue search fails when it cannot list the catalogue's live copy), so gtmworks matches the catalogue route too. A missing identifier's preview asks every online source before it answers 404, which with no route out outlasts the read (`unreachable`). |
| 2. Where an install writes | Into the profile's own Skills folder under the Skill's category (`/opt/data/profiles/<profile>/skills/<category>/<name>/`, SKILL.md and every file of the Skill), recorded in that profile's own hub lock file `skills/.hub/lock.json` (source, identifier, trust, scan verdict, content hash, install path) and audit log. Only that profile lists it, as `provenance: hub`. |
| 3. What the Engine checks or refuses at install | Every install is fetched into quarantine and scanned (`tools/skills_guard.py`: exfiltration, injection, destructive, persistence, network, supply chain, structure). The source's trust and the verdict decide (`INSTALL_POLICY`): `builtin` (the official catalogue) allows any verdict; `trusted` blocks `dangerous`; `community` blocks `caution` and `dangerous`. The routes never pass `--force`, so a block stands. A Skill already installed is not installed again (exit 0, "already installed"); one the hub cannot give exits 1. gtmworks shows the scan's verdict, the Engine's policy and each finding before the install. |
| 4. A Skill for every Agent, locks included | **Yes, as a shared Skill is.** Installed on the Company's shared space (`cs-<company id>`), it is in every Agent's Skills (`provenance: external`), the main Agent and an Agent made afterwards included, through each profile's one line that reads the space's folder (ADR 0040). It is **not locked**: the locks of the Company's own shared Skills are written for them by name, and a hub Skill gets none, so an Agent may change it with its own `skill_manage`, as any shared Skill it is not refused. The hub then sees it as edited. gtmworks adds no lock (ADR 0020). |
| 5. An update, and a Skill a person edited | The Engine installs the hub's version over the Skill, quarantined and scanned again. **A Skill changed where it is installed is kept**: `hermes skills update` skips it ("you have local edits") and still exits 0; only `--force` replaces it, edit and all. The Engine's own update route takes every update of a profile at once, under one action name (`skills-update`) for every profile, and says of none whether it has one. gtmworks's plugin checks a profile's hub Skills (`GET /api/plugins/gtmworks/hub-skills?target=`: each with `update_available` and `edited`) and updates one (`POST /api/plugins/gtmworks/hub-updates {target,name,force}`), as the Engine's own `hermes skills check` and `update <name> [--force]`. The Skills screen says an edited Skill's update replaces the change, and forces it only when the Administrator takes it anyway. |
| 6. Removal | The Engine removes a hub Skill from the profile it was installed on, folder and record, and no Agent lists it after. It refuses a Skill its hub record does not hold, the Company's own shared Skills included (exit 1). |
| 7. An account or a key | **None.** The official catalogue is on the Engine's disk; the online sources answer anonymous requests over the route out (GitHub at 60 requests an hour; `GITHUB_TOKEN` or `GH_TOKEN` in the Engine's environment raises it to 5,000, `tools/skills_hub_github.py`). Nothing the install lacks. |
| 8. Where a Skill's scripts run | A hub Skill's scripts are files on the Engine's disk, which an Agent reads with `skill_view`. Nothing runs them on the Engine: the Engine's inline shell (`skills.inline_shell`, off by default) would run a SKILL.md's `` !`command` `` on the Engine as the Skill is read, so the managed configuration now holds it off for every profile, over a profile's own `true`. The Engine's config route keeps a managed key out of a profile (a write answers ok and saves nothing). The Agent runs a script with its own commands, in the Work sandbox, where the file sync is off (#393): it writes the script there from what `skill_view` gave it. |

# 1. The chosen approach

- **The Engine's routes first, the plugin where they stop** (ADR 0039). Search, preview, scan, install and uninstall are
  the Engine's own routes. The update check and the update of one Skill are the plugin's two routes, which call the
  Engine's own check and spawn its own `hermes skills update <name>` the way its dashboard spawns its hub actions, so the
  end of every change is read the same way, from the Engine's action status.
- **gtmworks stores no list of installed Skills** (ADR 0033). Which hub Skills a profile holds is read from the profile's
  own hub lock file each time, and the outcome of every change is read back from it, never taken from an exit code alone.
- **For the Company, the shared space.** A Skill for every Agent is installed on the Company's shared space, which every
  Agent already reads (ADR 0040): an Agent made afterwards has it with nothing written to it.
- **Changes on one Engine, one after another.** The Engine names a hub action by its verb and the Skill alone, for every
  profile, so two changes of one Skill at once on two profiles would read each other's status; gtmworks's driver makes
  them in turn.
- **The inline shell, held off.** The ticket's rule that a Skill's scripts run where an Agent's commands run is ADR 0018's;
  the one way a SKILL.md could run a command on the Engine is now a managed key (`lib/agent-toolsets.mjs` managedSettings
  holds it with the reason "Every Agent's commands run in the Company's work sandbox").

**Not chosen.** The Engine's own update route: it takes every update of a profile at once, so one Administrator's update
of one Skill would change others unlogged. Locking a Company's hub Skill on every profile, as the Company's own shared
Skills are: no problem has been named (ADR 0020).

# 2. The run

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
managed configuration: this release's scripts/engine-managed.yml (skills.inline_shell false); gtmworks's plugin mounted read-only; no route out of the stack
made cs-11111111111111111111111111111111 with its locked Skills, and co-111… (main Agent), ag-aaa… and ag-ccc… reading it, by gtmworks's own code
question 1: GET /api/skills/hub/sources: official, hermes-index, skills-sh, well-known, url, github, clawhub, lobehub, browse-sh; the index available false
question 1: GET /api/skills/hub/search?q=hub-probe answers 200 with 0 results, counts {"hermes-index":0,"github":0,"well-known":0,"url":0,"skills-sh":0,"lobehub":0,"browse-sh":0,"official":0,"clawhub":0}, timed out []
question 1: GET /api/skills/hub/official lists 144 Skills from the Engine's own disk, hub-probe among them true
question 1: gtmworks's search (the Engine's search and its catalogue matched): found, official/probe/hub-probe (builtin)
question 1: preview and scan before any install: found; "The probe's hub Skill."; its SKILL.md holds VERSION-ONE true; files ["SKILL.md","scripts/hello.sh"]; scan caution/allow
YES question 1: search, the catalogue, preview and scan answer without installing anything; a missing identifier is unreachable (the preview asks every online source before it answers 404, and with no route out that outlasts the read); the Engine's own search found 0 with no route out, the catalogue route found it
question 2: installHubSkill on ag-aaa…: installed as hub-probe; ag-aaa… lists it hub/unlocked; ag-ccc… lists it false, the main Agent false, the space false
question 2: written to /opt/data/profiles/ag-aaa…/skills/probe/hub-probe/ (SKILL.md and scripts/hello.sh: true), recorded in its skills/.hub/lock.json: source official, trust builtin, verdict caution, content hash sha256:26c0e8ea45e31f8c
YES question 2: an install writes into that profile's own Skills folder, under the Skill's category, and records it in the profile's own hub lock file; only that Agent lists it, as a hub Skill
question 3: the scan of hub-risky: dangerous, policy allow, 3 findings (exfiltration, supply_chain); its trust is builtin, so the Engine's policy table allows it (builtin: allow, allow, allow)
question 3: installing hub-probe again: exists (nothing sent); an identifier the hub does not have: refused; the profile's hub audit log's last line: 2026-12-02T12:44:58Z INSTALL hub-probe official:builtin caution sha256:26c0e8ea45e31f8c
YES question 3: every install is quarantined and scanned first, and the Engine's policy by the source's trust decides: builtin allows any verdict, trusted blocks dangerous, community blocks caution and dangerous (tools/skills_guard.py INSTALL_POLICY); a Skill already installed is not installed again, and one the hub cannot give is refused
question 4: installHubSkill on the space: installed; listed by co-111… external/unlocked, ag-ccc… external/unlocked, ag-bbb… external/unlocked (ag-bbb… made afterwards, configured)
question 4: ag-ccc…'s own skill_manage patch of it: {"success": true, "operations_applied": 1, "results": [{"name": "hub-probe", "action": "patch", "file_path": null, "succ; the space's copy now says "twice" true; the space's record says edited true
YES question 4: installed on the Company's shared space, a hub Skill is in every Agent's Skills, also an Agent made afterwards, as a shared Skill; it is not locked, so an Agent may change it as any shared Skill it is not refused, and the hub then sees it as edited
question 5: after the hub's copy changed, the plugin's check: ag-aaa… [{"name":"hub-probe","identifier":"official/probe/hub-probe","source":"official","trust":"builtin","update":true,"status":"update_available","edited":false}]; the space [{"name":"hub-probe","identifier":"official/probe/hub-probe","source":"official","trust":"builtin","update":true,"status":"update_available","edited":true}]
question 5: updateHubSkill on ag-aaa…: updated; its SKILL.md holds VERSION-TWO true
question 5: on the space, edited: updateHubSkill edited (nothing sent); the Engine's own POST /api/skills/hub/update (action "skills-update", the same name for every profile) exited 0 and skipped it for its local edits true; the edit kept true
question 5: forced: updated; the space's SKILL.md holds VERSION-TWO true and the edit false
YES question 5: the Engine updates a hub Skill by installing the hub's version over it, scanned again; it keeps a Skill changed where it is installed, answering success, unless the update is forced, which replaces the change. Its own update route takes every update of a profile at once and says of none whether it has one, so the plugin checks and updates one Skill
question 6: removeHubSkill on the space: removed; still listed by co-111… false, ag-ccc… false, ag-bbb… false; on ag-aaa…: removed
question 6: a Skill not installed from the hub: removeHubSkill absent (nothing sent); the Engine's own uninstall exited 1 ("Error: 'company-knowledge' is not a hub-installed skill (may be a builtin)"), the Company knowledge kept true
YES question 6: the Engine removes a hub Skill from the profile it was installed on, and no Agent lists it after; it refuses to remove a Skill its hub record does not hold
question 7: everything above ran with no account and no key of any hub source (the Engine's .env holds: TERMINAL_MODAL_IMAGE TERMINAL_TIMEOUT TERMINAL_LIFETIME_SECONDS BROWSERBASE_PROXIES BROWSERBASE_ADVANCED_STEALTH BROWSER_SESSION_TIMEOUT BROWSER_INACTIVITY_TIMEOUT WEB_TOOLS_DEBUG VISION_TOOLS_DEBUG MOA_TOOLS_DEBUG IMAGE_TOOLS_DEBUG); the sources it lists: official, hermes-index, skills-sh, well-known, url, github (rate limited false), clawhub, lobehub, browse-sh
YES question 7: no account or key is needed: the official catalogue is on the Engine's own disk, and the online sources answer anonymous requests (GitHub at 60 an hour; GITHUB_TOKEN or GH_TOKEN raises it to 5,000, tools/skills_hub_github.py), which needs the route out an install's Engine has and this stack lacks
question 8: PUT /api/config with skills.inline_shell true answered {"ok":true} and the profile's file holds it false
question 8: the profile's own config.yaml holds inline_shell: true true; the configuration the Engine reads for it holds False
question 8: re-installed on ag-aaa… (installed); with the profile's own skills.inline_shell set true, skill_view of the Skill keeps "!`id -un`" unexpanded true, ran nothing (no "hermes" in its place) true; skill_view of scripts/hello.sh gives its text true
YES question 8: a hub Skill's scripts are files on the Engine's disk that the Agent reads with skill_view; nothing runs them there: the managed configuration holds skills.inline_shell off over a profile's own true, and the Agent runs a script with its own commands, in the Work sandbox, where the file sync is off (#393)
```
