---
status: accepted
date: 2026-12-17
---

# A page checks its sign-in with the database, not the auth server

Decided by Hermes on #3672, as a technical choice that keeps the sign-in check as strong as it was. It came from measuring a Member's page through a frozen candidate in the pair handoff (`./ci.sh install pair-handoff`).

## Context

Every page, and `/api/session`, found out who was signed in by asking Supabase Auth's `GET /user` with the session's access token (`lib/supabase` `signedInUser`). The proxy asked again before each request, only to refresh a lapsed session. Auth answers `/user` from its own tables. It refuses a session that a sign-out deleted (everywhere or here: `signOut({scope:'global'|'local'})`, a password link) and a person it has shut out (`banned_until`, which a closed account and a retired legacy Agent are given).

Under the pair proof's load that answer was the slowest wait in a page's path. Across the run, `/user` averaged 73–80 ms against PostgREST's few ms. In the half second while a frozen candidate was retired, it averaged 334 ms (265–423 ms) against PostgREST's 54 ms. A Member's page that a frozen candidate held has to be drawn again on A within what is left of the 1000 ms limit, about 250 ms in the worst case measured. One round to Auth there took longer than that.

The app does not hold the install's JWT secret (#446, `lib/install-env.mjs` `HOST_ONLY_ENV`). With it, a break-in into the app could mint a token for anyone. So the app cannot check a token's signature itself.

## Decision

1. **The proxy refreshes and does not check.** `proxy.ts` reads the session from its cookie with `getSession()`, which refreshes one whose access token ran out and writes the new tokens, as `getUser()` did. It asks Auth nothing else. Nothing in the proxy refused a request on its answer.
2. **A page reads who the token names, then asks the database.** `signedInUser` takes the session's access token and refuses at once one that could never pass: wrong audience or role, another issuer, past its expiry, or no person or session named (`lib/session-token.mjs`). It then calls `public.session_person()` with that token, in the same round as the page's first reads (beside the reader's Companies).
3. **The database's API checks the signature, and the database names the person.** PostgREST answers only a token signed with the install's secret and not expired. `session_person()` then answers what only Auth's tables know: the token's session row still exists for its person and is not past its `not_after`, the person is not banned or deleted, and the audience is `authenticated`. It answers with that person's id and email from Auth's own row, or null for no one. The page takes the person from this answer and from nothing else. The client sends whichever token its session holds when the call goes out, so if that answer is for someone other than the token it first read (a refresh between the two), the result is no one. The function is `security definer`, executable by `authenticated` only, and changes nothing.
4. **Nothing is drawn before it answers.** No one or a refusal is signed out, exactly as an Auth refusal was. A call the database did not answer (no answer, a timeout, a 5xx) says nothing of the session: the page draws nothing of the person's and says it could not be read (`lib/read-failed`), never that they are signed out. Role, Company and board access stay live through row-level security on every read, as before.

Auth is still asked where its own answer is the point: a sign-in, a refresh, the Account screen and the Outside assistant's OAuth flow.

## Considered options

- **Verify the signature in the app with the JWT secret.** Rejected: the secret stays with the installer and the database (#446).
- **Check only the signature and expiry (PostgREST's own check).** Rejected: a session ended elsewhere, or a closed account, would keep drawing pages until its access token expired (an hour), which weakens the check.
- **Asymmetric signing keys, so the app could verify with a public key.** Not taken here: it changes how Auth, PostgREST, Storage and Realtime are configured in every install. That is an install change of its own, not this page's.
- **Keep Auth's `/user` and shorten the rest.** Measured: after the page's other rounds were cut, one Auth round alone was longer than the time left in the failure window.

## Consequences

- A page's sign-in check is one PostgREST call, beside its first reads, in place of two Auth rounds in series (the proxy's and the page's).
- The check is as strong as before: a sign-out everywhere, a closed account and a deleted person are refused on the next page. `tests/page-sign-in-check.spec.ts` proves each against the real stack, with a bad signature, an expired token and a wrong audience.
- A session cookie that Auth no longer knows is no longer cleared by the proxy on the next request. The page still treats it as signed out, and the next sign-in replaces it.
- `public.session_person()` reads Auth's `sessions` and `users` tables. A future Auth release that renames them would fail the check closed (everyone signed out), and the database's checks would show it before a release.

## Addendum: a Company page's reads go with the sign-in check (2026-12-17)

Decided by Hermes on #3672 after three runs of the pair proof with the check above. Two of the three kept both slow-candidate cases inside 1000 ms; the third missed by 15 ms. The worst case is about one healthy render on the candidate, plus about 400 ms to see the freeze, plus A's render under the burst. Both apps run the same page code, so time cut from a render comes off that sum twice.

After the change above, a Member's Company home still asked its reads in two rounds. The first was the sign-in check, the reader's Companies and their own row. The second was about a dozen reads the Shell and the page need once the Company is known: the Members, whether they made the install, the Agents, their looks, each Agent's face state, the reader's Conversations, the Agents they are shown, the team chats they opened, the Add-ons on, their sidebar view and what waits on them. Each was its own request to PostgREST, and each took a share of the web process's one thread on a busy install.

5. **One read of the Company's, in the first round.** `public.company_page_reads(slug)` answers all of them in one call, named by the Company's address, so the page asks it beside the sign-in check before either answers (`lib/company-page-reads`, started by `companyOf`). It is `security invoker`: every row is read as the reader's own request read it, under the same row-level security, and every function it calls answers as it did. It names the person it read for, and a page takes it only once the sign-in check has named that same person. Nothing is drawn or handed on before. It is executable by `authenticated` only, changes nothing, and is never kept or shared past the request; its parts are found only by the request whose client asked them.
6. **The reads it folds stay.** Each reader takes its part from it when one was started for that Company in the request, and reads the part itself otherwise: a failed call, a route handler, the sidebar's poll. A page whose combined read failed is drawn as before, in two rounds.

Measured on the stand-in (`tests/member-page-reads.spec.ts`), the requests a Member's Company home asks went from 21 in 4 rounds (before #3672), to 15 in 2 rounds (the check above), to 4 in 1 round. The server's own read of the Company's Engine record is kept by the server once read and is not counted.

A known follow-up, kept as it is here (decided by Hermes on #3672): the Conversations part of `company_page_reads` has no limit. The read it folds paged 1,000 rows at a time but read every page, so it was unbounded in total too. A Member with very many Conversations gets them in one answer per page drawn. A limit would change which Conversations the sidebar and All conversations list, so it needs its own decision.

## Addendum: Auth signs with a key of the install's own (2026-12-23, #4456)

Auth gives a client that asks for `openid`, as ChatGPT does, an ID token only when it holds an asymmetric key. So the installer now makes each install an ES256 key, which signs every token, and keeps the install's secret as a key that only verifies (`lib/install-env.mjs`). PostgREST and Storage hold the secret and the public part, so in point 3 a token signed by either passes. Only Auth holds the private key.

The decision above stands. The app could now check a signature with the published key, but a signature alone still misses a session ended elsewhere and a closed account, the reason that option was rejected. The key is hard to take back: a release from before it refuses the tokens it signed until they expire (`docs/install.md`).
