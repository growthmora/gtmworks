---
status: accepted
date: 2026-12-24
---

# A vendor that takes no public way back gets a loopback one, and the person pastes the last page's address

Built by #4621. It adds to [ADR 0080](0080-one-sign-in-of-an-app-is-shared-by-the-agents-an-administrator-picked.md) and
changes nothing for a vendor that takes gtmworks's own way back.

## Context

- An App registers itself at its vendor (OAuth dynamic client registration) with the address the vendor sends the person
  back to. gtmworks gives its own, `<APP_ORIGIN>/api/apps/callback/<app>`.
- Some vendors (Vercel is one) register an App only when that address is on a short list of their own or is a loopback one,
  `http://127.0.0.1:<port>/…`, as a program on the person's computer has (RFC 8252, 7.3). They answer
  `400 invalid_redirect_uri` to ours, so no App of theirs could be connected from any install.
- A vendor may refuse the address without naming it (#5888). Buffer registers an App with the loopback address, and answers
  ours with `400 invalid_client_metadata`, "Invalid public MCP client registration request" (asked on 2027-01-01). That is
  OAuth's general error for a field it does not accept (RFC 7591, 3.2.2): it does not prove that the vendor registers no App.
- Hermes v0.23.0 registers, authorizes and trades the code with whatever `oauth.redirect_uri` the server's entry says, and
  checks `state` itself. gtmworks is a web page: it cannot listen on the person's computer.

## Decision

1. **Refused for its address, a sign-in is started once more in the same press with `http://127.0.0.1:47613/callback`**
   (`lib/app-loopback.mjs`). Nothing listens there and nothing has to: the vendor's last page does not open, and its
   address holds the answer. `invalid_client_metadata` with no word on the address counts as such a refusal, for every App
   and every server added by address; words that say registration is not offered do not, as no address changes them.
2. **The person copies that address and pastes it into the App's page.** It goes in a request's body to the path the
   vendor's own way back uses: the person's own open sign-in, still an Administrator, only `code`, `state`, `error` and
   `iss` read, `state` checked by Hermes. It is in no log, no database row and no address of gtmworks's.
3. **One fixed address, not a free port each time.** gtmworks tells the sign-in's own address from any other a person pastes,
   and the Engine's settings say that an App needs it, so its next sign-in begins there: gtmworks keeps nothing. RFC 8252 has
   vendors take any port.
4. **gtmworks's own way back is tried first,** unless the App is known to need the other; whichever is refused, the other
   follows. An App that signs in with the install's own client (Meta, #914) has its
   address registered at the vendor and keeps to it.
5. **Only an App's own page takes the paste.** An Agent's details, and the box an Agent puts in a chat
   ([ADR 0083](0083-an-app-is-connected-in-the-chat-and-an-agent-reports-a-fault-itself.md)), open that page.

## Consequences

- These Apps take one step more than the others: a paste. A vendor that later takes gtmworks's own way back is asked for it
  only once it refuses the loopback one.
- A program of the person's own that listens on that port would be sent the code. It is of no use to it: the sign-in is
  bound to a secret only Hermes holds (PKCE) and to its `state`.
- A vendor that takes neither signs in only Apps it has approved, and the page says so, when either answer names the address.
  When neither does, the page says what it says of a vendor that registers no App.
- Which Apps an Agent has that nobody signed in to is now read from the Engine's files by gtmworks's plugin
  (`GET /app-sign-ins/waiting`), not guessed from the words of a test: after a failed first try those are the same as for a
  sign-in that ended, and a test made while a sign-in is open takes its place in Hermes
  ([shared-app-sign-in](../engine-probes/shared-app-sign-in.md), L1 and L2).
