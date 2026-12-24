---
status: accepted
date: 2026-12-23
---

# One sign-in of an App is shared by the Agents an Administrator picked

Built by #4449. It replaces one line of [ADR 0016](0016-the-engine-profile-is-the-agent.md), "An app's sign-in is per
profile", and leaves the rest of it: the Engine profile is still the Agent.

## Context

- Hermes v0.23.0 keeps an App's browser sign-in in the profile's own `mcp-tokens` folder (`tools/mcp_oauth.py`,
  `_get_token_dir`), so an Administrator who picked three Agents signed in to the vendor three times.
- Some vendors let only the newest connection of one account work: signing in for the second Agent signed the first one out.
- A copy of the sign-in is no answer. With a vendor that gives a new refresh token at each renewal, the first copy to renew
  is the only one that goes on working ([copied-app](../engine-probes/copied-app.md)).

## Decision

1. **The sign-in's files are kept once, and each picked Agent's profile links to them.** They are in
   `mcp-tokens/shared/` at the Company's own Engine (ADR 0018: one Engine per Company), named after the App and the
   address it is at: two servers under one name are two sign-ins (#2607). A profile's `<app>.json`, `.client.json`, `.meta.json`
   and `.json.refresh.lock` are links. Hermes writes a renewed token through a link and holds its renewal lock on the file
   the link leads to, so every Agent renews one token, one at a time, in one process or in two.
2. **No token is ever copied.** A sign-in made in one profile is moved to the shared place, and a link is left where it was.
3. **A link to the lock is what says an Agent was picked.** Hermes's new sign-in removes the token, client and address
   files of its profile and leaves the lock, so the links are made again from it when the sign-in finishes, and an Agent
   nobody picked has none. gtmworks's database keeps nothing of it: the Agents that share a sign-in are read from the
   Engine, and what is kept about people is only who started a sign-in, as before.
4. **The sign-in still runs in one Agent's profile, by Hermes's own route,** the first picked. When it finishes, whichever of
   the vendor's way back and the page that follows it comes first shares it; the other changes nothing more.
5. **Turning an App off takes that profile's links. The last one takes the sign-in too,** and so does deleting the last Agent
   that had it.
6. **Agents signed in on their own before this keep working as they are.** They move to the shared sign-in at the next
   Connect or Reconnect of that App, with no window when one of their sign-ins still works.
7. **It lives in gtmworks's plugin** (`lib/engine/gtmworks-plugin/app_sign_ins.py`), beside Hermes's code, which is not
   changed (ADR 0039). An App with a key or a token stays a copy per Agent: there is nothing to renew.

## Consequences

- An App reaches the vendor as one connection whichever of its Agents calls it: the vendor cannot tell them apart, and
  signing out at the vendor signs out all of them. An Agent that needs another account of the same vendor is not possible
  under one App name; it can be added as an own server at another address or name.
- A Hermes release that keeps sign-ins elsewhere, or that writes a token without following a link, breaks this. The probe
  ([shared-app-sign-in](../engine-probes/shared-app-sign-in.md)) is run when the pinned version changes.
- A sign-in that fails or is cancelled is put back by Hermes as files of that profile's own. The plugin makes them links
  again, at once when gtmworks asks and at the Agent's next turn otherwise.
- The Engine holds an App in memory for some minutes after it is turned off. An empty sign-in is left in the links' place until
  the Engine starts again, so what holds the App loads it and has nothing to renew. With no file there it renewed what it
  held: the token came back in the profile after Remove, and the Agents that kept the App were left with a refresh token
  already used ([app-life](../engine-probes/app-life.md), L).
- A backup holds no link ([ADR 0048](0048-a-backup-leaves-out-what-an-engine-rebuilds-and-every-link.md)), so a restore brings
  back the sign-in and not who was picked. As the Engine starts, a sign-in that no Agent has goes to every Agent that has the
  App on at its address and no sign-in of its own (`give_back`): in every other case the last Agent to lose it takes it along.
