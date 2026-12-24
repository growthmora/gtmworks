---
status: accepted
date: 2026-12-24
---

# An Agent offers a plugin of Hermes's catalogue in the chat, and one that breaks is switched off by itself

#4564, spec #4560. A Skill gives an Agent instructions; a plugin gives it a tool. The box of
[ADR 0083](0083-an-app-is-connected-in-the-chat-and-an-agent-reports-a-fault-itself.md) offers one the same way, an
Administrator presses it, and the plugin stays only if it runs. Measured on the pinned Engine:
`docs/engine-probes/agent-plugins.md`.

## Context

- Hermes has a catalogue of plugins, each pinned to a commit a person reviewed, and its own download, scan, install, switch
  and removal. Its request for one, `manage_catalog`, answers its Desktop alone, as for a Skill (ADR 0083, decision 9).
- The managed configuration held `plugins.enabled: [gtmworks]`. A managed list replaces a profile's own, so no other plugin
  could load on any Agent.
- A plugin is other people's code. By default Hermes runs it in the gateway's own process and in the management process: one
  that ends its process takes every Agent of the Company with it.
- Hermes's own "load it now" unloads every plugin of the profile and loads each again. gtmworks's own plugin counts the
  profile's running Turns in that process, so that would lose count under them.

## Decision

1. **A profile's own `plugins.enabled` says which plugins its Agent has.** gtmworks's plugin loads by its kind instead: its
   `plugin.yaml` says `backend`, which Hermes loads for every profile with no list. `plugins.disabled` stays pinned empty, so
   nothing in a profile switches gtmworks's off. gtmworks keeps no list of an Agent's plugins (ADR 0033).
2. **A catalogue plugin's code runs in Hermes's plugin host** (`plugins.isolation: host`), a process of its own for each
   profile. One that crashes, hangs or ends its process takes no Agent with it. It is still in the Engine's container, as the
   Engine's user, beside the Company's sign-ins, and every box says so. Each Company has its own Engine (ADR 0018).
3. **A change touches the one plugin that changed.** The plugin's `settle` loads or unloads it alone, in each of the two
   processes, as Hermes's own host does after a crash. No Turn is cut, and no Engine is started again.
4. **A plugin is proved before it stays.** After an install, or a switch turned on, both processes must answer and run it, then
   and a moment later. "Runs" means it loaded, added something, its process is up, and its server of tools connected. One that
   fails is switched off again, and the box, the Agent and the Activity log say so. Until it is proved the Engine has it on
   trial, and the waiting Turn does not go on with it. If gtmworks stops half way, or an answer is lost, the Engine switches it
   off by itself after four minutes.
5. **The person who pressed is checked, never the message.** `/api/agent-plugins` asks the database whether this session is an
   Administrator's before the Engine is asked. The Agent names a plugin and nothing else. The press sends the commit its box
   showed: a catalogue that moved on since is refused.
6. **Four kinds are not offered, and are refused by the Engine's side when asked for by name:**

   | Not offered | How it is known | Why |
   | --- | --- | --- |
   | For Hermes's Desktop screen | the catalogue's category `desktop`; files with no part for an Agent | gtmworks does not draw that screen |
   | Adds a messaging platform | the category `platform`; its manifest's kind; a call that registers one in its code | people talk to Agents in gtmworks |
   | Moves the terminal | words of its line in the catalogue; a call that registers a terminal in its code | commands run in the Work sandbox (ADR 0018) |
   | Pays for things | words of its line or its manifest: a wallet, a stablecoin, a payment protocol, a purchase; a tool named for one | paying stays a person's act |

   The code is read at the pinned commit before the box is drawn, and again at the install before Hermes puts a file in the
   profile. Nothing in the catalogue says a plugin pays, so that rule reads words, and reads wide: one that only looks at
   wallets is kept out too. A tool named for paying that neither named is seen
   once the plugin is loaded, and it is switched off. Listings that name money and pay for nothing are named one by one (`PAYS_NOTHING`).
   Also refused, as not running on this Engine: one that takes the name of a plugin the Engine ships, gtmworks's own included, and
   a memory store or a model provider, which Hermes gives an Agent by a setting of its own.
7. **A key goes from the box to the Agent's own `.env` on its Engine**, through gtmworks's server. It is in no message, prompt,
   answer or log. The box shows only the names of the keys. A key typed
   for a plugin goes with it when it is removed, unless another plugin's box was given it too.
8. **A Run an outside system's event started gets no plugin's tool** ([ADR 0078](0078-a-public-door-for-an-outside-systems-signed-event.md)).
   Hermes gives a plugin's tools to every kind of Run, so gtmworks's hook refuses the call there.
9. **An update of the Engine keeps the plugins.** They are in the Engine's volume. One that no longer fits is left out or
   switched off by Hermes itself, which records why, and the Agent's Tools say it in those words.

## Consequences

- A plugin host is about 32 MB for each process of the Engine and each Agent with a plugin.
- A plugin that names Python packages has them resolved with everything the Engine runs on: about half a minute, and about
  620 MB on the Engine's disk for each new set.
- The plugin host is started again for a plugin that brings a package or a key, as it sees only those of its start. Calls it is
  answering are waited for, 20 s at most. One that takes longer, or comes in that second, is answered with an error, and its Turn
  goes on.
- A plugin whose server of tools needs a sign-in in a browser cannot get one here: it is switched off, and its line says that an
  App with a sign-in is connected on the Apps screen.
- Hermes's plugin host does not run a plugin that needs the platform's live objects. Those are the ones that are not offered.
- Each bump of the Engine pin runs `docs/engine-probes/agent-plugins/run.sh` again: the host, the catalogue and the calls it
  leans on are Hermes's.
