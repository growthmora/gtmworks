---
status: accepted
date: 2026-12-12
---

# A Member's admission to the Plan board's own files is kept for a minute

From #2801 and Hermes's answer on it (2026-12-12). It respects
[ADR 0045](0045-the-plan-board-is-an-add-on-a-container-behind-gtmworkss-gate.md) (the Plan board is reached only through gtmworks's
gate) and extends what #1773 did for a visitor of a public board.

## Context

A Plan board page opened cold (a person's first visit, and every browser test) asked the gate for about 137 files: about
45 stylesheets and about 90 ES modules, under `/c/<slug>/plan/addon/assets/<hash>/`. The gate admitted the person again
for each of them, one round trip after another: their session, the route's permission, the Company by its address, the
Plan board's turn-on, their standing and their language. On a loaded CI shard a board's first read came about 10 s after
the click that opened it. The files under `assets/<hash>/` are the same code for every person and every Company and hold
no Company's data; a visitor's lookup for them was already kept for a minute (#1773).

## Decision

1. **The page asks for fewer files.** Its stylesheets are served as one, the files joined in the order they were linked
   (`addons/plan-board/assets.mjs`, `sheetsOf`), and its head names every module its scripts import in a
   `<link rel="modulepreload">`, so the browser asks for them all at once instead of in waves.
   *Amended by #3452 (2026-12-15):* the modules are no longer served one by one. A board's page still asked for about 95
   of them, six at a time on HTTP/1.1 through the gate, and its first Plan card waited for the last (2.7 s median, 3.3 s
   p95 cold on the #3419 fixture board), its modules being one knot of static imports. The Add-on bundles them with
   `rolldown` as it starts (`assets.mjs`, `pageScript`): each kind of page has one script, `built/<kind>.js`, which runs
   the modules the page ran before in their order (rolldown's `strictExecutionOrder`), and their code is written into a
   few chunks under `built/`: `common` (the app and a person's top bar), `board` (a board's page), and one for each module
   imported only when it is needed. The head names the script and its chunks in `<link rel="modulepreload">`. They are
   served under `assets/<16 hex>/`, whose name is made from every file, the chunks included; the gate's patterns for the
   page's files (`visitorPath`, `memberFile`, `visitorFile`) take `built/<name>.js`. The modules stay in
   `public/` as they are written and are still served at their own address. `rolldown` is a dependency of the Add-on's
   own package.
2. **A granted admission is kept for 60 seconds, for the page's own files alone.** A GET or HEAD with a session that is
   admitted in full (the page itself, or one of its files) is kept, so the files a cold page asks for at once
   find it; it answers only a path under `assets/<16 hex>/` of the page's files' shape. It is kept in the web server's memory
   (`lib/plan-board-gate.mjs`, `planBoardKeptFile`), by a hash of the session's access token (never the token) and the
   Company's address, so one admission is never shared between sessions or Companies, and at most 2,000 are kept. A
   refusal is never kept.
3. **Everything else asks every time.** A page, the API, a socket, a file of a card, an import, an upload and a file at
   its own address (not under the assets name) are asked about in full on each request.

## Consequences

- A removed Member, a person whose Role changed, or a Plan board turned off can still read the Add-on's static files for
  up to 60 seconds after the change, while every read and write of the Company's data is refused at once. They gain
  nothing they did not already hold in their browser's cache, which keeps those files for a year (#1887).
- Signing out clears the cookie, so the browser no longer sends the session the admission is kept by.
- `tests/plan-board-gate.test.mjs` proves the window with an injected clock: after a removal, the data is refused at once
  and the files once the minute has passed.
