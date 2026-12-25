# What a stranger, a page or a person with little standing can reach

A security review of gtmworks on a local copy with its demo data, begun on 24 December 2026 and finished in a second session the same day; its last fix, which waited for the owner's answer, was merged on 25 December. It starts where `lab/access-bugs-report` stopped. No live install and no service of anybody else's was asked anything. The work has ended, and this is its last state.

A fault is written here only as what is now checked, and an install has a check once it is updated. What is not fixed, or needs a decision, went to the owner privately and is not described here.

## Fixed

| What is now checked | State |
|---|---|
| An Agent recalls in a chat only the past sessions that chat's person may read. | #4873, merged |
| An answer in the main Agent's Team chat is held to ADR 0085, as in a private Conversation. | #4868, merged |
| A password link asks about every place its Member has, a Guest's standing included. | #4869, merged |
| The answers of Auth, REST and Storage, served at gtmworks's own address, carry the headers of the app's own files. | #4859, merged |
| A page draws its pictures, fonts and stylesheets from gtmworks alone. | #4905, merged |
| A Company Viewer comments on no Plan card, whichever way the comment comes. | #4876, merged |
| A write from a page of another site is refused once, for every route. | #4906, merged |
| The pages' switch takes a build's name only in a build's own letters. | #4950, merged |
| The gateway runs nginx's current stable release, 1.30.9. | #4954, merged |
| The threat model and the production log page say what the code does today. | #4955, merged |
| The database runs PostgreSQL's current minor release, 17.12. | #4961, merged |
| In a private Conversation the main Agent's team tools act only in a Turn the person's own message started (ADR 0085). | #5091, merged |

**One thing a person may notice.** In a Team chat, a Routine or a Task, an Agent no longer brings up words from a private Conversation, since everybody there reads the answer (#4873). A Member who is also a Guest of another Company needs someone with a place in both to make their password link (#4869). In a private Conversation, work that goes on by itself and then wants to make or change an Agent asks the person for one more message (#5091).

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

- **What `main` took in while the review ran** (24 December, 12:00 to 17:06 UTC): the server, plugin, sandbox, installer and Plan board changes, read for the same questions. One place needed a check (#4950). The rest held: the files brought into the sandbox, the search inside chats, the sub-agents' marks, the live boards, the shared reads of a board, and the names told apart. Changes of looks and tests alone were not read line by line.
- **The move of every Engine to Hermes v1.1.0** (#4889), which came in as this review ended. Everything above that names the pinned Engine was tried on v0.23.0. On v1.1.0 the change of gtmworks's plugin and of its managed settings was read for the parts that hold a promise: recall, the right to the team tools, a person's yes, webhooks, sign-ins of Apps, and what goes into the sandbox. Tried in its image: every form of a Task's news is still known as one, a Team chat's new name brings no other tools, and a Run an outside event started still has its three reading tools and no App. No fault was found. Hermes's own code was not read again.
- **The images an install runs:** nginx, PostgreSQL, Auth, Storage and Node, held against what their makers and one web search say is fixed. Auth and Storage are past the fixes found; for the REST service the search found none. The move of the database was tried here on one set of data, forward, back and from nothing. Its image is about 1.3 GB larger. Before it merged, one commit of its branch saw commands into the sandbox come back too late, in two attempts of one run. The cause was not found; two later whole runs and two by hand did not show it (#4961).
- **The whole history for keys:** every branch since the first public commit, for the common shapes of a key. Ten lines matched, all test markers or Supabase's public key for local use.

## Promises of the threat model that hold

- No Company reached another's rows, files, Engine or keys by any way tried.
- No server action, route or function did an act above the caller's Role.
- The Engine's key and the install's secrets are in no answer, log line or error report found, and in no commit of the repository's history.
- The sandbox's exit refuses private, shared, link-local, loopback and metadata addresses in every form tried, checks the address it connects to, and lets out ports 80 and 443 alone.
- The web app has no way to the host but the few numbers and names the updater checks, and no container mounts the Docker socket.
- Link cards, imports and push messages open no private address, by redirect or by a name that changes.
- An App's sign-in, a removal and a public report are held at the tool, not in the prompt.

## Promises that did not hold as written

Each fix above restores one. The threat model is corrected in #4955 where the code has moved on: which routes an Engine calls, the limits of the two anonymous log routes, and functions that are gone. Some of its sentences wait for the owner's decision, and are left as they are until then.

## Not judged here

- What a real model does when words in a page or an event try to lead it. Only what its tools allow was judged.
- Safari and Firefox: neither is on the machine this ran on.
- A live install: its proxy, its provider's network and firewall, and its GitHub settings.
- Anything before 12 November 2026: the repository begins there, with its first public commit.
- The known faults of the Engine's and the sandbox's own images, and of the system packages inside every image.
- The warnings GitHub lists for the app's own packages concern Windows, a cloud function and tools used only to build and test. None is reached in an install. Node is one release behind (22.23.5; 22.24.0 is out), whose fixes are, by their titles, mostly for uses gtmworks does not have.

## Found on the way, and not about security

- The first writes to a new Agent's plugin store could fail when several came at once: #4962, fixed by another session (#4967).
- The end of a background command in the sandbox could be told without its last words: #4985, already fixed by the move to Hermes v1.1.0 (#4889).

## Waiting for the owner

Five private reports were written in the first session, and the owner has them. The one question the second session left was answered on 25 December 2026 and is built (#5091).
