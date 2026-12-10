file: `invite-link.spec.ts`
promise: An Administrator makes an Invite link in the Team dialog with a name, a Role (never Administrator) and an Agent, and copies it once; a link preview's GET leaves it unused; the new Person opens it in a fresh browser, sees the Company and the Role, joins with name, email and password, lands in the Company signed in and sees only the chosen Agent and the main one; a Person who already has an account signs in on the same page and joins with the link's Role and Agents; an existing Member who opens a link keeps their Role and Agents and the link stays unused; joining and making are in the Company log; a second use is refused, and of two sends at the same moment one joins and the other leaves no account.
promise: A pending link lists in the Team table with its label, Role, maker and end; Cancel stops it at once, takes it out of the table and writes the log; a cancelled and an ended link each open the clear page and are refused on submit; a new link for the same Person after one is cancelled joins, and a used link leaves the list while the Person shows as a Member.
promise: A Company worked alone lists the same pending link with Cancel in its short Team dialog and on Members settings, where a made link joins the list at once.
promise: A Person whose email invitation was ended joins through a new link with the same email, taking over the unused account it left, while an account someone has used or one in a Company is still refused and left as it was, and a spent or cancelled link changes nothing.
promise: (#950, #951, #952, #966)
runtime: —
also guarded by: invite-link.test.mjs (the secret, the hash, the form's fields and the signed-in join without a browser)
also guarded by; components/invite-link-section.test.tsx (the form, the copy and the refusal)
also guarded by; components/team-table.test.tsx (a pending link's row and its Cancel)
also guarded by; components/team-dialog.test.tsx (the short list of a Company worked alone)
also guarded by; supabase/tests/invite_links.sql (the rows: no Administrator link, only the hash, one Company's Administrator only, the claim once, an existing account, an existing Member, ended links, the pending list and cancel)
also guarded by; supabase/tests/invite_link_unused_account.sql (which accounts count as unused, and putting one back)
decision: new (#950)
decision, extended (#951, #952, #966)

## Cases

| `invite-link.spec.ts` "the Administrator makes an Invite link, a preview leaves it unused, and the new Person joins once, seeing only the chosen Agents" | stays | A journey across two people and the server: the Team dialog's make and copy, the preview's GET, the join page, the new Member's sidebar, the log rows and the refused second use. |
| `invite-link.spec.ts` "a Person with an account signs in on the link page, joins with the link’s Role and Agents, and uses it up" | stays | A journey with an account made before the link: the page's sign-in alternative, the browser's own sign-in, the server claiming the link for that Person, their sidebar and the log row. |
| `invite-link.spec.ts` "an existing Member who opens a link keeps their Role and Agents, and the link is left unused" | stays | What an existing Member sees and what the database keeps: the claim's refusal, the unchanged Role and Agent, the unused link, and the signed-in page's own answer. |
| `invite-link.spec.ts` "two sends of one link at the same moment: one Person joins and the other is refused with no account left behind" | stays | What only the server and the database can show together: the claim's lock under two real requests, and the losing request's account removed. |
| `invite-link.spec.ts` "pending links list their label, Role, maker and end; Cancel stops one at once; a cancelled or ended link opens the clear page; a new link for the same Person after one is cancelled joins" | stays | The Team table's pending row and its Cancel, the log row, the clear page and the refused submit for a cancelled and an ended link, and a remake joining before the link leaves the list for the new Member. |
| `invite-link.spec.ts` "a Company worked alone lists its pending Invite link in the Team dialog and in Members settings, cancels it in both, and a link made in settings joins the list at once" | stays | The two views a Company worked alone has instead of the Team table: its short Team dialog and Members settings both list the waiting link and cancel it, and a link made on Members settings joins its list without a reload. |
| `invite-link.spec.ts` "an ended email invitee joins with the same email through an Invite link, taking over the unused account; a used account is still refused" | stays | What only the server, Auth and the database show together: Auth's refusal of the taken email, the server's test of the account, the takeover with the typed password, the join, the sign-in with that password, and every used account left exactly as it was. |
