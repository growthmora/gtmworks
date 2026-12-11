file: `person-profile.test.mjs`
promise: A person's username and bio as the About form sends them (#2582): a username of lowercase letters, numbers and underscores up to 30 is kept, trimmed, and a bio up to 500 characters with it, a bio of nothing but space is none; no username is "usernameRequired", a capital, space, dash, @, dot or Arabic letter or one over 30 is "usernameInvalid", a bio over 500 characters (counted in characters, not bytes) is "bioTooLong" and a bio that is not text is "bioInvalid".
runtime: 0.1 s
also guarded by: plan-board-account.spec.ts (the form, its errors and the saved row in the browser through the gate)
decision: new (#2582)
