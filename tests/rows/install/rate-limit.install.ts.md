file: `install/rate-limit.install.ts`
promise: On a real install behind the HTTPS proxy, repeated wrong passwords hit the auth rate limit and the page says so.
promise: (install job)
runtime: in install job
also guarded by: sign-in-rate-limit.test.mjs (the page and logs without an install)
decision: keep (decision 0015 install checks)
