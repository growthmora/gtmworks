file: `components/update-progress.test.tsx`
promise: Update now's progress window drawn (#3098): a confirmed request opens it waiting for the server with one request, the host's stages show with a measured bar or one with no percentage, it minimizes to a strip and comes back with the same attempt after a reload, a lost read shows reconnecting and keeps the last state, an earlier attempt's result is kept out, each result stays until closed (updated with Reload, already current, failed kept, put back or unconfirmed), an older host's update reads without steps, in English and Arabic, and nobody else sees anything.
runtime: 25 s
also guarded by: update-progress.test.mjs (its rules)
decision: new
