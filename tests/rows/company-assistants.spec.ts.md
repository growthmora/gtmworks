file: `company-assistants.spec.ts`
promise: An Administrator sees the Outside assistants of their Company's Members in Settings › Members, each with when it was granted and last used, and Revoke ends one so its next `/mcp` call is refused; an Administrator of another Company sees none of them.
runtime: 25 s
also guarded by: outside-assistant.spec.ts (the account page's own list and Revoke)
also guarded by, supabase/tests/company_outside_assistants.sql (the database functions that guard the same list and revoke)
decision: new (#2140)

## Cases

| `company-assistants.spec.ts` "an Administrator sees and revokes a Member's assistant, and its next call is refused" | stays | The administrator's own seam: the Members section names the Member's assistant with its grant and last use, Revoke removes it, and the next call with that assistant's token is 401 `invalid_token`, so the client is sent to sign in again. |
| `company-assistants.spec.ts` "an Administrator of another Company sees none of these Members' assistants" | stays | The list is the Company's alone: an Administrator of Elsewhere sees their own empty panel, and the Members section of RS Learning, where they are a Manager, has no panel. The database functions refuse the same caller in supabase/tests/company_outside_assistants.sql. |
