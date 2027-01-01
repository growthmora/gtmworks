---
status: accepted
date: 2026-12-31
---

# gtmworks's screens run on the person's own device, as one app over the API, and each install serves its own

The screens of a Company are pages the server draws. This records that they become one app that runs on the person's device, the
**Device app**, that a **Desktop program** holds one install or several in one window, and how the move is made while people work
(Omar, 2026-12-31). It amends [ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md), item 1: an installed program is built.

**Decided; the move has begun.** The Device app opens All conversations since #5783, the Agents, an Agent's page,
the Skills, the Library and Settings since #5793, a Conversation, a new chat and the Team chat since #5791, and
Work's boards, the Inbox, Home, Numbers and the Activity log since #5792, behind a switch on each device.
Since #5796 it opens and goes on while the install does not answer: a service worker keeps its files
(`device/worker.js`), the last reads are kept for the signed-in person alone (`device/kept.ts`), one place of a page knows whether the
install answers (`lib/install-reach.ts`), and a new release is brought behind the screen and taken at a quiet moment. The Desktop program
(`desktop/`, #5782) opens the pages as they are, shows what waits on the person in every install (#5797), and comes with the
releases, from which it updates itself (#5798).

## Context

- ADR 0036 kept the browser as the team's one interface and built no installed program, because one install served one team. A person
  now works in several installs, each on a server of its own, and has a tab, a sign-in and a count for each.
- 17 Company pages are drawn by the server, and each move between them waits on it. About 410 client files already run in the
  browser and ask about 150 paths of the API. What the server alone draws is small: 53 files of about 3,000 lines.
- 37 server actions can be called by a page of the same build only.
- Tried on 2026-12-31, in throwaway code:
  - Every client component bundled outside Next.js: 4,693 modules, with no server-only module left and two Next.js modules to answer,
    `next/navigation` and `next/link`.
  - A program with two stand-in installs, each in a storage of its own: two sign-ins, two local storages and two sockets kept apart
    with the session cookie as it is; with one install stopped, its address opened from the device, and the sign-in held on its return.

## Decision

1. **One code, two doors.** The Device app imports the components the pages use. No screen is written twice, and the look is the same.
2. **One read for each screen.** What a page reads moves into one function that returns plain data. The page calls it, and
   `GET /api/screens/<screen>` answers it. Server actions are answered at `POST /api/actions/<name>`, from a list, by the gate they have.
3. **The sign-in does not change.** The Device app is served from the install's own address, so the session cookie, the rule against
   another site's writes and the sockets hold as they are. No second kind of token is made.
4. **Each install serves its own Device app**, and the device keeps its files. Screens and server are always of one release, and two
   installs may be on two. The Desktop program holds no gtmworks screen; what it asks an install (`/api/device/v1/...`) carries a
   version, gains fields and never loses one.
5. **Screens move one at a time.** A device chooses its door; an address that has not moved opens the page the server draws, in the same
   window. A new Company screen is built on the Device app, held by a check in CI.
6. **The end.** When every screen has moved and 14 days of ordinary work pass with the old pages unopened, they are removed. The pages a
   link opens (sign-in, first run, invitations, passwords, an Outside assistant's consent) stay in the browser. Whether an install also
   opens the Device app in an ordinary browser is decided then.

## Alternatives not taken

- **A program that opens today's pages, and nothing more.** It gathers the installs, and keeps every wait and every cut.
- **A new program with screens of its own.** A second gtmworks, always behind the first.
- **The screens inside the program.** One program would have to speak to every release of every install; T3 Code does so and ships its
  program and its servers in step. Here each install follows releases by itself.
- **A Next.js static export.** It cannot hold addresses that are not known when it is built, nor server actions.
- **A token for the program.** Not needed while the screens come from the install's own address. A phone app may need one, and decides it.

## Consequences

- Until the end, a screen is proved through both doors, by the same browser specs.
- An install can run code in the Desktop program, as a site can in a browser tab: sandboxed, with no access to the computer or to
  another install.
- An address the person has never opened needs the install to answer once.
- Removing the pages leaves the web process in place, since it answers the API: it saves code and proof, and little memory.
- The second web process kept for the pages of the release before
  ([ADR 0088](0088-the-pages-move-to-a-new-release-beside-the-ones-that-serve.md)) may no longer be needed at the end; the last ticket says.
