file: `ci-checkout.test.mjs`
promise: Every job of `.github/workflows/ci.yml` that checks the commit out checks it out once more when its first checkout fails, after a wait of 60 to 119 seconds, with the same action and options; the second checkout's failure fails the job, so a fault of GitHub's network the checkout's own tries outlast fails no job and opens no ticket (#3589).
runtime: 0.1 s
also guarded by: `ci-install.test.mjs` (the install job's own, #3579)
decision: new (#3589)
