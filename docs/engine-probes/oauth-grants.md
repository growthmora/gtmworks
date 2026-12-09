# How does an Administrator list and end one Member's Outside assistant grant on the pinned Supabase Auth? (#2140)

**The grant is `auth.oauth_consents` and its sessions are `auth.sessions`; ending it is `revoked_at=now()` on that one
row, deleting that Member's sessions with that `oauth_client_id`, and deleting an approved code not yet exchanged. The
admin API's client endpoint is not the way: its delete only hides the client, revokes nobody's grant and deletes no
session, and a client can serve several Members.**

Measured on 2026-12-09 on `supabase/gotrue:v2.197.0@sha256:1736a63078f5922b198c4cbe50f80ab9a2d3b54fe8b7b6cfb2e9dc5dbbc12c6b`,
the image `docker-compose.install.yml` pins, on `supabase/postgres:17.6.1.136@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00`
with the image's own auth schema and the auth server's own migrations. Run it again with
`sh docs/engine-probes/oauth-grants/run.sh` (about a minute): it stands up both containers, runs `oauth-grants/probe.mjs`,
prints the lines below and removes everything it made. Every answer is compared with the one written here; a different
answer exits non-zero.

| Step | What the pinned Auth answered |
| --- | --- |
| A client registers itself (`POST /oauth/clients/register`) | One row in `auth.oauth_clients`, named `Claude` |
| A Member approves it on the consent screen | One active row in `auth.oauth_consents`: `user_id`, `client_id`, `granted_at`, `revoked_at` null |
| Approving the same client again | The same consent is reused and the screen is skipped; no second row |
| The issued token | `GET /user` 200; `GET /user/oauth/grants` lists the client |
| Its OAuth session | `auth.sessions` holds a row with that `user_id` and `oauth_client_id`; a browser session has none |
| Ending it through the grant's row and sessions | `update auth.oauth_consents set revoked_at=now()` marks one consent; `delete from auth.sessions where user_id… and oauth_client_id…` removes its sessions |
| Its access token after | `GET /user` **403 `session_not_found`**: the next `/mcp` call is refused with the OAuth error that makes a client sign in again |
| Its refresh token after | `POST /oauth/token` **400 `refresh_token_not_found`** |
| The next sign-in | The consent screen is asked again, and a new grant works |
| Another Member's grant for the same client | Its consent, session and token stand |
| `DELETE /admin/oauth/clients/{id}` | **204**, and the other Member's grant row, session and token all still stand (`GET /user` 200); `/user/oauth/grants` then hides the deleted client, so a person can no longer revoke that grant there. The Administrator's list matches the consent, so it keeps the row and its Revoke |
| An approved code, never exchanged, after the consent and sessions ended | `POST /oauth/token` **still answers 200** and issues a new session: the code outlives the revoke |
| That code after its approved authorization row is deleted too | **400 `invalid_grant`** |
| The `service_role` Postgres role | It has no `usage` on `auth` nor update/delete on `auth.oauth_consents` or `auth.sessions`: the service role key cannot end a grant either |

# What gtmworks does with it

gtmworks stores no OAuth row of its own. A migration adds two security-definer functions, owned by the migration role,
that read and write the Auth schema above; each checks `is_company_owner` again on every call and lists only active
Members of the Company. `company_outside_assistants` lists an Administrator's Company's grants with the assistant's name,
the Member, `granted_at` and gtmworks's own last-use row; a grant whose client Auth soft-deleted stays in the list,
because the probe found its access still stands and its Revoke must stay reachable. `revoke_company_outside_assistant`
ends the grant the page listed, matched by `granted_at`, so a replacement approved since a stale page read is not touched:
it marks the consent revoked, deletes the sessions that client opened for that Member, deletes an approved code not yet
exchanged, and forgets the last-use row. Pending authorizations and the Member's browser sessions stay. The client row is
untouched, so another Member who approved the same client keeps their assistant. `/mcp` already proves the token is a live
session on each call (`personOf` asks Auth's own `GET /user`), so a deleted session refuses the assistant's very next
call, and the 30-day check reads the session's start.

# The three statements the functions run

```sql
-- Listed: every active grant of that active Member, with the client's name, even when Auth soft-deleted the client.
select k.id, k.client_name, g.granted_at
from auth.oauth_consents g
join auth.oauth_clients k on k.id=g.client_id
where g.user_id=<the Member> and g.revoked_at is null;

-- Ended: the one grant the page read, with its sessions and an approved code not yet exchanged. Pending authorizations
-- stay, as does anything a new grant opened.
update auth.oauth_consents set revoked_at=now()
 where user_id=<the Member> and client_id=<the client> and granted_at=<what the page read> and revoked_at is null;
delete from auth.sessions where user_id=<the Member> and oauth_client_id=<the client>;
delete from auth.oauth_authorizations
 where user_id=<the Member> and client_id=<the client> and status='approved' and authorization_code is not null;
```

# The alternatives the probe rules out

- **The admin API's client delete.** It soft-deletes `auth.oauth_clients.deleted_at` and nothing else (`OAuthServerClientDelete`
  → `deleteOAuthServerClient`). The consent's `revoked_at` stays null, the sessions stay, and the Member's existing token
  still acts; only a new authorize or refresh fails, and a client may be shared by several Members, so deleting it is not
  one Member's grant either.
- **The user-facing grant calls.** `GET/DELETE /user/oauth/grants` already work for the person's own grant (the account
  page's Revoke, #2134); they are the signed-in person's alone and take no other person's id, so an Administrator cannot
  use them on a Member's behalf.
- **The `service_role` key.** It reaches only the exposed `public` schema; it has no rights on `auth`, as the probe's line
  15 shows. The migration's security-definer functions are the door.
