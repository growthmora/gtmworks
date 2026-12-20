---
status: accepted
date: 2026-12-20
---

# Tests reach the app through the production front door

Recorded on #3789, the design cause behind #3788.

## Context

A person reaches an install through its gateway: Caddy or another HTTPS proxy, then the install's nginx (`docker-compose.install.yml`'s `gateway`, `scripts/install-nginx.conf`), then the web server. The browser suite reached the web server directly on its own port (`playwright.config.ts`'s `baseURL`, `scripts/web.sh`), and only the install suite's handful of journeys went through the gateway. Every limit and rule of the gateway (header and body sizes, read timeouts, socket upgrades, the headers it sets and drops, its path rewrites) was invisible to the hundreds of page tests.

#3788 was the result: a signed-in page's answer carried more header than nginx's default buffer, the gateway answered 502 for every signed-in person on the team page, and every check had passed.

## Decision

1. **Tests reach the app through the production front door.** Each browser lane's address (`tests/lane.mjs` `originOf`, 127.0.0.1:3000+n) is the install's own gateway: the image the install pins, `scripts/install-nginx.conf` and `scripts/install-gateway-real-ip.sh` mounted unchanged, the install's entrypoint and command (`scripts/lane-gateway.mjs`). The web server listens behind it, on 3100+n, as `web:3000` listens behind an install's. One file, two users; there is no test copy of the gateway's rules to drift. `tests/lane-gateway.test.mjs` fails when the lane's gateway and the install's differ in image, mounts, entrypoint or command.
2. **A gateway refusal names itself.** An answer nginx makes itself (the web server unreachable, its answer's head too big or too slow) is the one kind that writes a line in nginx's error log; an answer of the web server's own, a 500 included, writes none. Each lane keeps its gateway's error log in `playwright-report/gateway[-n].log`, and the suite's teardown (`tests/offline-teardown.ts`) fails the run naming each such line of the run, by request and reason, so it never reads as a flaky page.
3. **A new proxy layer joins the test path in the same pull request.** A pull request that puts another layer between a person and the web server (a proxy, a gateway rule in a new file, a CDN-like cache) makes the browser suite pass through it too, the way this one did the gateway.

## What it does not cover yet

- Realtime: the gateway routes no `/realtime/v1`, an install runs none and the app opens no channel, so the lanes' Realtime is not joined. Since #3791 and #3814 the browser and the web server reach the lane's Auth, REST API and Storage through the gateway's `/auth/v1`, `/rest/v1` and `/storage/v1`, the lane's Auth naming the lane's address as its tokens' issuer, as an install's does; the worker and the Plan board, which start before the gateway, still reach the stack's own address.
- The HTTPS proxy in front of the gateway is the production-shaped suite's (`playwright.proxy.config.ts`, `scripts/proxy-stack.sh`), not every lane's.

## Considered options

- **A test copy of the gateway's rules in a dev proxy.** Rejected: a copy drifts, and the fault it misses is the one the copy left out.
- **Run the whole suite against an install.** Rejected: an install has one stack, while the suite's lanes run side by side on stacks of their own (#69); the install suite keeps its own journeys.
- **Read a refusal from the response in each test.** Rejected as the only check: a request a page's code makes (a prefetch, a Server Action) fails out of the test's sight, while nginx logs every refusal it makes.

## Consequences

- A browser run needs Docker for the gateway, as it already does for its Supabase stacks; the image is pulled once per machine, from `mirror.gcr.io` first (`scripts/docker-image.mjs`).
- Each lane ends on SIGTERM (`gracefulShutdown`), so its gateway removes its containers and frees the lane's address; a gateway a killed run left is removed at the next start.
- A request now costs one more local hop, a fraction of a millisecond; the navigation budgets are measured through the gateway, as a person meets them.
