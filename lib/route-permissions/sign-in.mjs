export const signIn = {
  routes: {
    'app/api/config/route.ts': { GET: 'public' },
    'app/auth/callback/route.ts': { GET: 'public' },
    'app/first-run/submit/route.ts': { POST: 'setupCode' },
    // Whether the caller's own session reaches the server (#2438): it says only that, and only of the caller.
    'app/api/session/route.ts': { GET: 'public' },
    // A first-Owner link (#383, ADR 0019) is reached by whoever holds it: the route finds the link by the secret's hash,
    // refuses one already used, and spends it in the same transaction that makes the Company.
    'app/first-owner/submit/route.ts': { POST: 'ownerLink' },
    // An Invite link (#950, ADR 0019) is reached by whoever holds it: the route finds the link by the secret's hash, and
    // claim_invite_link spends it once, in the transaction that makes the Member.
    'app/join/submit/route.ts': { POST: 'inviteLink' },
    // A password link (#954, ADR 0019) the same way: claim_password_link spends it once, ends the Member's sessions, and
    // the route sets the password and signs the Member in.
    'app/password/submit/route.ts': { POST: 'passwordLink' },
  },
};
