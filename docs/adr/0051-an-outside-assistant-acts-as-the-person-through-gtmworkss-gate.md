---
status: accepted
date: 2026-12-08
---

# An Outside assistant acts as the person, through gtmworks's gate

Omar's decision of 2026-12-08 (vault decisions 0154 and 0155, a grill of eleven questions in two rounds). His ask: an MCP between gtmworks and anything else, such as Hermes or Claude, exactly as there is one between Hermes and T3 Code. He confirmed it is a real problem in his work, so it is an exception to [ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md) item 4. It is not built yet; a spec carries it.

> Amended by [ADR 0077](0077-screen-notes-stay-in-the-install-and-an-outside-assistant-files-them.md) (2026-12-22): item 6 gains tools for Screen notes, used by an Administrator's Outside assistant. Its rights are unchanged.

> Amended by [ADR 0107](0107-an-outside-assistant-leaves-its-person-a-question-that-only-the-person-answers.md) (2026-12-30): item 6 gains tools that leave the person a question in their Inbox. An assistant never answers a question that waits there, an Agent's or its own.

## Context

- Omar works in Claude and Hermes all day. To give an Agent work, or answer one, he has to open gtmworks in a browser. T3 Code already works the way he wants: a remote MCP endpoint at `/mcp`, OAuth with dynamic client registration, PKCE and a consent step, a token kept for 30 days, and about 60 tools.
- gtmworks is already an MCP client: any remote MCP server ([ADR 0021](0021-any-remote-mcp-server-and-every-app-with-all-its-tools.md)) and command servers in the Work sandbox ([ADR 0024](0024-command-mcp-servers-run-in-the-work-sandbox.md)). This decision is the other direction.
- The external-agent API was removed (vault decision 0042, #341): Company keys `gtmw_agt_`, Card run keys `gtmw_run_` and webhooks, acting as no person. `docs/api/README.md` keeps it as a record only.
- [ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md): the gatekeeper is the only part that knows who the person is; the Engine stores no author for a message.
- Read on 2026-12-08 in the pinned Engine (Hermes v0.23.0, the same image in every Engine): running Hermes as an MCP server is the `mcp-serve` plugin, which no Engine has installed; the image holds only its catalogue entry (`/opt/hermes/plugin-catalog/mcp-serve.yaml`, pointing at `NousResearch/hermes-official-plugins` at `6389dd08`). Its source at that commit:
  - it serves over stdio only, with no address a remote client can reach (`bridge.py`, `run_stdio_async`);
  - it has no sign-in, so whoever starts it acts as the Engine's operator, with no Role and no name;
  - it serves one profile per process;
  - its ten tools read and send on the profile's messaging platforms; none starts an Agent's Turn or writes into a Conversation's session;
  - its approval tools answer nothing: nothing in `bridge.py` adds to the list they read.

## Decision

1. **An Outside assistant acts as the person who signed it in.** Their Role and the Agents picked for them apply; it never does more than that Role does in the browser ([ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md)), and never sees another person's private Conversation. What it does is the tools of item 6; an act with no tool there, such as managing Members or changing a setting, stays in the browser, or with the main Agent where its team tools reach it.
2. **It is a feature of the product for every Member of every install.** It is on for every Company, with no switch; a limit comes only after a real problem.
3. **The MCP server lives in gtmworks's web server, behind the gate**, at the install's own address followed by `/mcp`. A client on the same machine reaches a loopback install at `http://localhost:<port>/mcp`; a client elsewhere, such as claude.ai, needs the install served over HTTPS at a public address. gtmworks adds no HTTPS of its own for it. It calls the Engine as the browser's screens do, and the gate checks the person's membership and Role on every call. The Engine's `mcp-serve` plugin is not used. This is Hermes's architecture choice, recorded in vault decision 0154.
4. **Sign-in is OAuth only.** The client registers itself, the browser opens gtmworks's sign-in and a consent screen, and no key passes through chat. A connection lives 30 days and renews itself. The person sees their Outside assistants on their account page and revokes any at once; an Administrator sees and revokes those of their Company's Members.
5. **One connection reaches every Company the person is a Member of**; each tool names its Company. Leaving a Company ends the reach into it at once.
6. **The tools, in the spec's order:**
   1. sign-in, consent, the account page with Revoke, and the list of Companies and Agents;
   2. the Conversation: start one, send in it, read its replies and Steps, wait for the Agent's reply, steer or stop it, answer a Permission request;
   3. the Team chat: read and write;
   4. Cards: read, make, move, comment and review;
   5. the Activity log: read.

   There are no tools for settings. An Administrator asks the main Agent in a private Conversation, which holds the team tools ([ADR 0043](0043-the-main-agent-manages-the-team-through-the-plugins-tools.md)), and tool 2 opens that Conversation. The Plan board is left out while it is paused (vault decision 0146).
7. **What an Outside assistant sends carries a small mark naming it** ("from Claude", "from Hermes"), in a private Conversation and in a Team chat. The Activity log names the Outside assistant on every act.
8. **The removed external-agent API stays removed.** No Company keys, Card run keys or webhooks come back; every `/api/v1` path keeps answering 404. The difference is the actor: that API acted as no person, and an Outside assistant is a person's own door.

## Expected effect

Measured by how many times a week a person gives an Agent work or answers one from an Outside assistant, counted from the Activity log, two weeks after it works on the live install.

## Considered options

- **Hermes's `mcp-serve` plugin behind the gate.** Rejected: it serves stdio only, has no sign-in and acts as the operator, serves one profile per process, and starts no Agent's Turn.
- **A Company key, as the removed API had.** Rejected: it acts as no person, so no Role, no name and no picked Agents apply, which is what decision 0042 removed.
- **A personal token pasted into the client.** Rejected: the token is copied and pasted, and clients on the web such as claude.ai expect OAuth.
- **Hermes reaching the Engine over the host's `ssh srv`.** Rejected: it passes no gate, writes no name and serves Omar alone.
- **One connection per Company, chosen at consent.** Rejected: a person in several Companies would add one server per Company to each client.
- **A switch per Company, turned on by an Administrator.** Rejected under ADR 0020: an Administrator can already revoke any Member's Outside assistant.

## Consequences

- gtmworks's web server carries an OAuth authorisation server and the `/mcp` route. The connections are about people and live in gtmworks's database, as home 3 of [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md); the spec lists their table on `supabase/register.json`.
- Every tool goes through the same gate code as the screen it mirrors, so a Role change, a removed membership or a revoke reaches the Outside assistant on its next call.
- The Activity log gains the Outside assistant's name on each act; the metric is read from it.
