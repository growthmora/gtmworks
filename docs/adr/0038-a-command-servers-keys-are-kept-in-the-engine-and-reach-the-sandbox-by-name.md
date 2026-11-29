---
status: accepted
date: 2026-11-29
---

# A command server's keys are kept in the Engine and reach the sandbox by name

> Since 2026-11-26 (#902) the Role these ADRs call **Owner** is named **Administrator / أدمن**: same Role, new word; the code keeps `owner`.

Omar's decision of 2026-11-29 (spec #1019, ticket #1021; vault `businesses/rs-learning/decisions/2026-11-29-rs-academy-team-analyst-diagnosis-and-connections.md`, rs 0082 Q33): a command MCP server that needs an API key, a service-account file or a Page token must be connectable from the apps sheet, and its key must never be left on a command line or on the Company's work disk. This record keeps [ADR 0024](0024-command-mcp-servers-run-in-the-work-sandbox.md)'s route and changes its consequence that "the sandbox … holds no key": a running server's keys are now in the sandbox's memory. It is reversible.

## Context

- [ADR 0024](0024-command-mcp-servers-run-in-the-work-sandbox.md) runs any command server in the Company's work sandbox, over the Engine's own `ssh` route, and the Engine profile is the only record ([ADR 0016](0016-the-engine-profile-is-the-agent.md), [ADR 0021](0021-any-remote-mcp-server-and-every-app-with-all-its-tools.md)). Its card took a command and arguments only, so Odoo, Google Analytics and the Meta Page — each a ready-made server that needs a key to start — could not be connected. A key in an argument would be on a command line in the Engine's container and in the sandbox; a key in the work folder would be on the Company's disk for every Agent and every backup.
- The pinned Engine (Hermes v0.23.0) already has the two halves this uses: a stdio server's `env` values may be `${VAR}` references, rendered from the active profile's own secret scope when the server starts (`tools/mcp_tool_config.py`), and its `ssh` terminal passes secrets on by `SendEnv` names with the values only in the ssh client's environment (`tools/environments/ssh.py`, `tools/environments/remote_common.py`). gtmworks writes keys through the Engine's own `.env` route (`PUT /api/env`, writing keys stays open under [ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md) item 4).

## Decision

- **Where a key is kept.** Each value is written into the Agent profile's own secrets through the Engine's `.env` route, under a name gtmworks derives with the fixed prefix: `GTMW_KEY_<SERVER>__<NAME>`. The server entry's `env` holds only `${GTMW_KEY_…}` references, which the Engine renders from that profile's own value when it starts the server. gtmworks never reads a value back, keeps no copy in its own database or logs, and no answer to the browser carries one.
- **What the Administrator gives.** In the command card, one or more key rows, each a name — the environment variable the server reads — and a value, hidden while typed and never shown again. A name matches `[A-Z_][A-Z0-9_]{0,63}` and a value is any text with no NUL; anything else is refused before the Engine is asked, as the command and its arguments are. Duplicate names are refused.
- **How a value reaches the sandbox.** The Engine starts `ssh` with the prefixed names in its own environment and names each one on its route (`-o SendEnv=GTMW_KEY_…`). The sandbox's sshd accepts only `GTMW_KEY_*` (`sandbox/sshd_config`), and the one remote command maps each prefixed name to the name the server reads, then unsets the prefixed one before `exec`. The names travel on the command line; the values only in the ssh client's environment and the sandbox's process environment.
- **The card.** `sandboxCommandOf` still reads the command and arguments back from the server entry; the key names come from the entry's mapping, and the card lists the names only, never a value.
- **Test and Add.** Test starts the server with its keys under a temporary server name, lists its tools, and leaves neither the server nor its keys; an underscore is doubled in a key's stored name, so the probe `odoo_probe` and a real `odoo-probe` never share a secret name. Add writes the keys and turns the server on for the Agents picked; turning it on for another Agent asks for the values again, since gtmworks has no copy, with one hidden input for each key name the card reads.
- **Removing.** Removing the server deletes its keys from every profile it was on, recognised by the server's own prefix; the same prefix makes a later save of that server drop a key row the Administrator took away.
- **A key as a file** is ticket #1022's: a file key is written under `/dev/shm` in the sandbox for the server's life, never under `/work`. Rotating a key and copying the server to another Agent without retyping are #1023's; the ready Odoo, Google Analytics and Meta Page entries are #1024's.

## Consequences

- A running server's keys are in the sandbox's memory (its process environment), where any Agent's terminal in the same Company could read them. This is accepted under [ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md) because the first keys are read-only (Omar, 2026-11-29, س5); a limit comes after a real problem.
- A key is on no command line in the Engine's container or in the sandbox, nowhere under `/work`, and in no answer, log row or Activity entry; the Activity log names the server, never a value (each change by key name is #1023's). The install job proves the rest with a keyed server and a hash of the value it received.
- The Engine's `.env` route removes CR and LF, and non-ASCII characters, from a value before saving it (`hermes_cli/config.py`), so the keys this record covers are one-line ASCII tokens; a file key (#1022) has to account for that in how it carries its content.
- The Engine's own volume holds the keys with the rest of its profile data, as it already holds every provider key; a backup of the Engine includes them, and a backup of the work folder holds none.
- Removing a server deletes its keys from every profile it was on; removing an Agent removes its Engine profile, its keys included. A copy that a later version writes for another Agent follows the same rule.
- The work sandbox still holds no gtmworks secret of its own: these keys belong to the command server the Administrator connected, not to gtmworks.
