# What a stranger, a page or a person with little standing can reach

A security review of gtmworks on a local copy with its demo data, begun on 24 December 2026. It starts where `lab/access-bugs-report` stopped. No live install and no service of anybody else's was asked anything. This page is kept current until the work ends.

A fault is written here only as what is now checked, and an install has a check once it is updated. What is not fixed, or needs a decision, went to the owner privately and is not described here.

## Fixed

| What is now checked | State |
|---|---|
| An Agent recalls in a chat only the past sessions that chat's person may read. | #4873, merged |
| An answer in the main Agent's Team chat is held to ADR 0085, as in a private Conversation. | #4868, merged |
| A password link asks about every place its Member has, a Guest's standing included. | #4869, merged |
| The answers of Auth, REST and Storage, served at gtmworks's own address, carry the headers of the app's own files. | #4859, merged |
| A page draws its pictures, fonts and stylesheets from gtmworks alone. | #4905, open |
| A Company Viewer comments on no Plan card, whichever way the comment comes. | #4876, open |
| A write from a page of another site is refused once, for every route. | #4906, open |

**One thing a person may notice.** In a Team chat, a Routine or a Task, an Agent no longer brings up words from a private Conversation, since everybody there reads the answer (#4873). A Member who is also a Guest of another Company needs someone with a place in both to make their password link (#4869).

## What was checked, and how

- **Server actions:** all 37, called directly as nobody, a Viewer, a Contributor, a Manager, a Guest, a removed Member and another Company's Administrator, with ids that were not theirs and values the page never sends. Each refused what it should.
- **The database's functions that write:** all 197 a signed-in person may call, called directly as the same people, each undone afterwards. An outsider changed nothing but their own name, choices and account.
- **Reached with no session:** the event door, the setup, first-Administrator, Invite, Guest and password links, browser errors, waits, health and config. Read line by line; sizes and rates tried.
- **What an Agent reads:** the plugin and its pinned settings, read against ADRs 0018 to 0087, and the recall tool, an outside event's Run and the address checks tried on the pinned Engine with no model.
- **What the browser draws:** Markdown, diagrams, SVG, HTML, PDF and other files, file names, Agent-made pages, link cards, video, messages between frames and the headers that hold them. Tried in Chromium.
- **Addresses the server opens:** every outgoing request of the web app and the worker, with private, local and metadata addresses in every spelling, redirects, and names that change between the check and the use.
- **Live connections:** the Screen, boards, voice, the Engine's dashboard, the Plan board and the live reads of a chat: who may open one, and what ends it.
- **The Plan board:** its gate, roles, share, calendar and email links, files, import and sockets.
- **The sandbox and its exit:** the exit's rules run here; two Companies and the probe from inside a real sandbox run by the install jobs on this review's own pull requests.
- **The host:** the installer, updater, backup and restore, compose and template files, what a request from the database can make the host do, workflows, how images and actions are pinned, and the repository's history.

## Promises of the threat model that hold

- No Company reached another's rows, files, Engine or keys by any way tried.
- No server action, route or function did an act above the caller's Role.
- The Engine's key and the install's secrets are in no answer, log line or error report found, and in no commit of the history that was available here.
- The sandbox's exit refuses private, shared, link-local, loopback and metadata addresses in every form tried, checks the address it connects to, and lets out ports 80 and 443 alone.
- The web app has no way to the host but the few numbers and names the updater checks, and no container mounts the Docker socket.
- Link cards, imports and push messages open no private address, by redirect or by a name that changes.
- An App's sign-in, a removal and a public report are held at the tool, not in the prompt.

## Promises that did not hold as written

Each fix above restores one. The threat model is being corrected where the code has moved on: which routes an Engine calls, the limits of the two anonymous log routes, and functions that are gone. Some of its sentences wait for the owner's decision, and are left as they are until then.

## Not judged here

- What a real model does when words in a page or an event try to lead it. Only what its tools allow was judged.
- Safari and Firefox.
- A live install: its proxy, its provider's network and firewall, and its GitHub settings.
- The history before 12 November 2026, which this copy does not hold.
- Known faults in the images of nginx, Auth, REST and Storage. The two dependency warnings in the app's own packages concern Windows and a cloud function, and are not reached here.

## Waiting for the owner

No private report could be sent from this session. What needs one is in the session's last message.
