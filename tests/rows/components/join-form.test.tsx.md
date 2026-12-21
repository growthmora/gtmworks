file: `components/join-form.test.tsx`
promise: An Invite link's page opens on making an account and swaps to signing in with the account you have; a failed signed-in join comes back on the sign-in form with its error, never under the new-account form.
promise: The join page names the inviter, the Role and the Agents only for an open link, fills the name from the invite and lets the Person edit it. (#3993)
promise: (#950, #952)
runtime: 1 s
also guarded by: invite-link.spec.ts (the whole page through the server)
also guarded by; components/add-member-section.test.tsx (the other Team form)
decision: new (#952)
decision, extended (#3993)
