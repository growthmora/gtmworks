---
status: accepted
date: 2026-12-01
---

# Every toolset of the Engine has its state and its reason written

Omar's decisions 0053 and 0099 (spec #1126, #1120): nothing is kept from Agents for no reason. This record lists every
toolset of the pinned Engine with its state for an Agent, and for each one that is not on, why, and what would let it on.
It carries [ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md) and [ADR 0040](0040-the-engine-holds-every-agents-tools-once.md):
the lists themselves are `lib/agent-toolsets.mjs`, and the Engine's managed configuration names them.

## Context

- The pinned Engine was Hermes v0.23.0 (`scripts/engine-template.yml`): `toolsets.py` named 59 static toolsets. The
  `hermes-*` entries are whole Hermes surfaces — its CLI, its API server, one messaging bot per platform — and not a
  toolset of a session; the 36 that remained are the toolsets this record decided. Nineteen are on for every Agent, six
  are kept off, and eleven were not offered.
- Hermes v1.1.0 (#4864, `tools/toolsets.py`) took Yuanbao and Feishu out of its core, into plugins of its catalogue:
  `yuanbao`, `feishu_doc` and `feishu_drive` are no toolsets any more, and their rows went. It adds none, so 33 remain,
  eight of them not offered.
- Two of the nine kept off were the video tools, `video` (analysing a video) and `video_gen` (making one), with no
  reason written anywhere, and one of the twelve not offered was `x_search` (spec #1120). A toolset could stay off only
  because nobody had read its tools.
- `connections` was kept off because it acts in connected accounts without a gtmworks approval (ADR 0014, ADR 0018).
  Spec #1124's probe (`docs/engine-probes/connections-tool.md`) measured that it only starts an App's sign-in, for an App
  gtmworks wrote into the profile with its own way back, and that the person finishes it through gtmworks once the
  plugin hands the answer to the flow waiting in the gateway; #1133 turned it on, for an Administrator's Conversation
  only.
- A tool that runs code an Agent supplies inside the Engine's own container, or writes at a path an Agent names on the
  Engine's disk, stays off; anything else is not withheld for no reason. `video`, `video_gen` and `x_search` were read
  in the pinned image and run on it (`docs/engine-probes/toolsets.md`): each runs inside the Engine's container, none
  executes code an Agent supplies, and each writes only where the Engine puts its own files.

## Decision

1. **`video`, `video_gen`, `x_search` and `connections` are on for every Agent**, on every platform the install's
   managed configuration names (`api_server`, `cli` and, since #1355, `cron`). The run on the pinned Engine found:
   - `video`'s `video_analyze` reads a video the Agent names through the `ssh` terminal backend and copies it only into
     the Engine's own `cache/video/temp_video_files`, then sends it to the vision model from the Engine's container. An
     install's backend is `ssh`, so a path on the Engine's disk is not a path an Agent can name.
   - `video_gen`'s `video_generate` (and xAI's edit/extend tools) sends a prompt to the configured provider. OpenRouter
     saves the result under the Engine's own `cache/generated/videos` of the profile; xAI keeps it at its own URL and
     returns that, saving nothing locally; neither is a path the Agent names. A local image is read through the terminal
     backend, except a file under the profile's own media caches, which the Engine wrote itself and reads from its own
     disk; every other Engine path is refused by the Engine's own confinement step. The xAI edit/extend tools take a
     public HTTPS URL only, so the xAI plugin's local-media branch is reached only by a `local` terminal backend, which an
     install never runs.
   - `x_search` sends one authenticated HTTPS request to xAI's Responses API from the Engine's container and writes
     nothing. It needs xAI credentials; giving a tool its key is another ticket of #1126, and a tool that is on may
     still lack its key.
   None of them runs code an Agent supplies in the Engine's container, so none is withheld.
2. **The six that stay off stay off for the reason in the table**, and the list `agent.disabled_toolsets` keeps them
   off even if a later edit of a platform list names one. Since #5402 `browser` is not in that list, which would take the
   plugin's `browser_vault` away with it: `approvals.tools` refuses each of its other tools by name instead (ADR 0098). `browser` and `tts` are the two that could act on or write to
   the Engine's own disk; the Desktop program's `project`, `desktop_ui`, `catalog` and `onboarding` are not a gtmworks
   surface.
3. **A toolset that is not offered stays not offered for the reason in the table**: a subset or composite of tools
   already named (`search`, `debugging`, `safe`, `coding`), a surface gtmworks does not have (`context_engine`,
   `bot_room`), and Hermes's messaging platforms (`discord`, `discord_admin`).
   The messaging platforms and the Desktop program's toolsets are not withheld for no reason: gtmworks answers people
   in its own interface and uses the Engine's Bot Chat for a team chat (#37), and it has no Desktop session.
4. **This table is the record, and a check holds it in place.** `tests/agent-toolsets.test.mjs` reads these rows and
   fails when one is missing, unstated, or disagrees with `lib/agent-toolsets.mjs`; the install proof reads
   `toolsets.py` from the pinned Engine the install runs and fails when it finds a toolset these rows lack. A bump of
   the pin that gains a toolset therefore fails until this record names it and says why.
5. **A Routine's run gets the same list (#1355).** A Routine runs on the Engine's `cron` platform, which took Hermes's
   default while the managed file named only `api_server` and `cli`: 16 toolsets, without `kanban`, `video`,
   `video_gen`, `x_search` and the plugin's, so a Routine could not read the board its Agent reads in a Conversation.
   The managed file names `platform_toolsets.cron` with the same list as the other two, Hermes's own key, and
   `lib/agent-toolsets.mjs` (`managedPlatforms`) names the three platforms. The plugin's toolset is on there too: its
   tools act only in a session an Administrator's private Conversation marked, and no person marks a Routine's run, so
   they refuse there. Hermes itself keeps `clarify` out of a run with no person to ask. A shorter list for Routines is a
   limit, added only after a real problem (ADR 0020).
6. **A tool that is on may still lack its key.** Turning on a toolset does not configure a provider, a command or an
   account; giving a tool its key is another ticket of #1126.
7. **An Agent speaks and reacts through gtmworks's plugin, and `tts` and `desktop_ui` stay off (2026-12-24, #4567).** Omar's
   spec #4560 asks for a voice note in the Agent's own voice and a reaction to a person's message. Hermes has both, each in a
   tool gtmworks cannot offer as it is: `text_to_speech` takes a path, and `react_to_message` comes with the Desktop's panes,
   only in a Desktop session. So the plugin registers `gtmworks_voice_note`, which takes words and nothing else, and
   `gtmworks_react`, which takes one of the six emojis gtmworks draws, and each calls Hermes's own function
   (`docs/engine-probes/voice-and-reactions.md`). The rule of the Context stands: no Agent names a path on the Engine's disk.
   Turning `tts` on and refusing the path in a `pre_tool_call` hook was rejected: the tool would still ask the Agent for a
   path, a speed and a voice, a profile whose provider has no key would lose the tool with no word to the person, and a
   plugin that did not load would leave the path open.
   An Agent hears the same way (#4782): Hermes has no tool that does, so `gtmworks_listen` gives its own
   `transcribe_recording` a file a person attached in the chat, and never one the Agent chooses
   (`docs/engine-probes/listen.md`).

## The 36 toolsets of the pinned Engine

| Toolset | State for an Agent | Why | What would let it on |
| --- | --- | --- | --- |
| `web` | on | — | — |
| `x_search` | on | Read-only X search: one authenticated HTTPS request from the Engine's container, no write, no code an Agent supplies (probe, section 2). | — |
| `vision` | on | — | — |
| `video` | on | Video analysis: reads the video through the terminal backend, copies it only into the Engine's own cache, sends it to the vision model from the Engine's container (probe, section 2). | — |
| `image_gen` | on | — | — |
| `video_gen` | on | Video generation: OpenRouter saves its result under the Engine's own `cache/generated/videos` of the profile, while xAI keeps it at its own URL; neither path is one an Agent names. A local image under the profile's own media caches is read from the Engine, a sandbox path through the terminal backend, and every other Engine path is refused; the xAI edit tool takes a public URL only (probe, section 2). | — |
| `skills` | on | — | — |
| `todo` | on | — | — |
| `memory` | on | — | — |
| `session_search` | on | — | — |
| `clarify` | on | — | — |
| `cronjob` | on | — | — |
| `terminal` | on | — | — |
| `file` | on | — | — |
| `code_execution` | on | — | — |
| `computer_use` | on | — | — |
| `kanban` | on | — | — |
| `delegation` | on | — | — |
| `connections` | on | Since #4561 it puts a box in the chat that an Administrator presses (ADR 0083). Before: starts an App's sign-in, which only an Administrator's Conversation may ask for; the link comes back to gtmworks and the person finishes it there, and Hermes writes only the App's entry and its sign-in in that profile (probe #1129, C11). Its own callback answers `expired` for such a flow, so gtmworks's plugin hands the answer to the flow waiting in the gateway (C6, C7). | — |
| `browser` | off, but for `browser_vault` | `browser_exec` runs Python an Agent supplies inside the Engine's own container; an Agent's browser is the one on its Screen. `browser_vault` alone is on (#5402, [ADR 0098](0098-a-company-has-one-vault-of-saved-sign-ins-and-a-box-in-the-chat-asks-for-one.md)): it runs none of the Agent's code, and fills a sign-in the Company saved with no password in its answer. gtmworks's plugin registers it in its own toolset, on the page of the Agent's Screen; the toolset stays in no list and its other tools are refused by name (`approvals.tools`). | A browser that drives the Screen's own browser inside the work sandbox and runs none of the Agent's code in the Engine. |
| `tts` | off | An Agent speaks with gtmworks's `gtmworks_voice_note` (#4567): `text_to_speech` writes an audio file at the path an Agent names, on the Engine's disk, and takes a speed and a voice from the Agent. The plugin's tool calls the same Hermes function with the words alone, so the sound lands in the profile's own audio folder, in the saved voice (item 7). | Hermes's tool offered with no path to name. |
| `project` | off | Hermes's Desktop program's named workspaces, which make folders on the Engine's disk; gtmworks has no Desktop session. | Hermes's Desktop program as a surface, or projects kept in the work sandbox. |
| `desktop_ui` | off | An Agent reacts with gtmworks's `gtmworks_react` (#4567): the Desktop program's panes, reactions and appearance; gtmworks has no Desktop session. The plugin's tool calls Hermes's own `react_to_message` function for a person's message of the chat it is in (item 7). A page's buttons and a spot marked on it need no tool: gtmworks draws them itself (ADR 0086). | The same affordances for the Agent's Screen, inside the sandbox. |
| `catalog` | off | Hermes gives its one tool, `manage_catalog`, to a session of its Desktop alone: with the toolset on, a chat of gtmworks is not given it, and it opens no card (`docs/engine-probes/skill-box.md`, K1). For a Skill, gtmworks's plugin has the tool instead, `gtmworks_offer_skill`: it opens the same card, and an Administrator's press installs it through the Skills hub's own route (#4563, ADR 0083). For a plugin it has `gtmworks_offer_plugin`, the same card, and the press is the Agent's own route (#4564, ADR 0087). | Hermes drawing the card for a client that is not its Desktop; the plugin's tool then goes. |
| `onboarding` | off | First-run cards for the Desktop program's onboarding chat; gtmworks has its own setup. | Nothing planned: gtmworks does its own first run. |
| `search` | not offered | Web search alone, already inside `web`; naming it too adds no tool. | A case where web extraction must be withheld and search kept; the lists can name `search` instead of `web`. |
| `context_engine` | not offered | The runtime tools of a context engine; gtmworks configures none. | A context engine gtmworks turns on, with its own record. |
| `bot_room` | not offered | Verified text-only group chat turns of Hermes's Bot Room; the Company's team chat is the Engine's Bot Chat (#37). | A gtmworks surface that is a Bot Room, with its own record. |
| `debugging` | not offered | A composite of `terminal`, `web` and `file`, all already on; naming it adds nothing, and Hermes strips the whole composite when it is disabled. | Nothing: its tools are named directly. |
| `safe` | not offered | A composite of `web`, `vision` and `image_gen`, all already on; the same subtraction rule. | Nothing: its tools are named directly. |
| `coding` | not offered | A posture the Engine selects in a code workspace; its non-core delta is empty, so naming it changes nothing. | A code-workspace surface in gtmworks. |
| `discord` | not offered | A messaging platform's read and participate tools; gtmworks answers people in its own interface, not a Discord bot. | A ticket that runs the Company on Discord, with its account and approval. |
| `discord_admin` | not offered | Discord server management; the same reason. | The same Discord ticket. |

## Considered options

- **Keep the video tools and X search off until a key or a provider exists.** Rejected: no reason was written for the
  video tools, and a tool with no provider fails with a clear message; withholding a tool until it is configured is what
  decisions 0053 and 0099 end. A key is a later ticket, not a reason to hide the tool.
- **Offer every toolset, and let an Administrator switch one off.** Rejected: a toolset no Agent gets is a boundary
  (`browser` runs the Agent's code in the Engine's container, `tts` writes where the Agent says), not a preference, and a
  managed list is every profile's list (ADR 0040).
- **Name the `hermes-*` bundles too.** Rejected: each is a whole Hermes surface — a CLI, an API server, a messaging bot —
  whose tools are already named by the toolsets in this table; naming one would offer the same tools under a second name
  and turn on a platform gtmworks does not run.

## Consequences

- The two lists of `lib/agent-toolsets.mjs` and `scripts/engine-managed.yml`, on all three platforms, change together, and
  `tests/agent-toolsets.test.mjs` holds them and this table to each other.
- The install proof's `check-install-profiles.mjs` reads an Agent's toolsets on the pinned Engine and finds the newly
  turned-on three; it also reads the Engine's own `toolsets.py`, so a pin bump that gains a toolset is red here until
  this record lists it.
- `video_analyze`, `video_generate` and `x_search` are behind the Engine's tool bridge (`tool_search` and `tool_call`)
  until a provider or key is configured, because Hermes defers a tool that is neither a core tool nor a session surface;
  they are offered to every Agent's Run either way.
- An Agent can now ask the Engine to analyse a video or make one, and to search X; each spends its provider's quota, and
  a video generation can take minutes of a Run.
- A generated video is written to the Engine's own `cache/generated/videos`. Its delivery is built by #1141, a product
  surface of its own and not part of this decision: the Library's `videos` root reads that folder with the `images`
  root's guards and access, and a reply's `MEDIA:` line naming a video directly inside it is attached through that root.
- Giving these tools their keys is another ticket of #1126; nothing here configures a provider or a credential.
