---
status: accepted
date: 2026-12-03
---

# Hermes is never patched, and every ticket carries its charter

Omar's decisions of 2026-12-03 (vault, gtmworks decisions 0118 and 0119, #1332). It amends [ADR 0022](0022-hermes-first-then-the-smallest-change.md) item 3 and leaves [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)'s three homes as they are.

## Context

- "Hermes first" ([ADR 0022](0022-hermes-first-then-the-smallest-change.md), [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)) was read once and then trusted. Nothing in a ticket made its writer or its builder answer for it: on 2026-12-03 a ticket asked for gtmworks's own word list for an Agent's steps, which Hermes already words (#1329, since rewritten).
- ADR 0022 item 3 ended its order with a change to Hermes's own code, carried as a small patch on the pinned Engine image. Omar: we do not change Hermes's own code, so that its updates give us no trouble.

## Decision

1. **Hermes's own code and image are never changed.** No patch and no fork: the Engine is the pinned release as published. What Hermes needs and lacks is a setting, a plugin, a skill or an API call; failing those, it is asked of Hermes's maintainers. ADR 0022 item 3's last step, the patch on the pinned Engine image, is ended.
2. **Every ticket carries the Hermes charter** at the end of its acceptance list, word for word as `docs/agents/issue-tracker.md` holds it, with its Home line filled in by the writer from the pinned Engine's source or Hermes Desktop's. A ticket whose Home line cannot be filled is not ready and does not get `ready-for-agent`.
3. **A pull request is opened only with its ticket's acceptance list ticked**, the charter's four lines included, each with where it was proved: a test, a file and line, a screenshot. One step of the required `check` fails a pull request whose body holds an unticked box (`scripts/pr-body-ticked.mjs`); it reads the pull request's body, and only for a findings line left unticked with its answer's link, the findings ticket and the comment that link names (#3130, #3136).

## Considered options

- **A second agent reading every ticket against Hermes's source.** Refused as too costly (decision 0119).
- **Keep the patch as the last step.** Rejected: a patched image must be carried across every pin bump, which is the update trouble the decision avoids.

## Consequences

- The charter is checked by the people and agents who read the ticket and the pull request, plus the one unticked-box check. A Home line filled in wrongly is not caught by a machine.
- The unticked-box check is the only part that is not text. If it gets in the way, it is one step of `check` to remove, and the rest stands.
- A body edited to tick its boxes is read again by the next push: the step reads the body the event carried.
- The pinned Engine image carries one patch from before this decision, the Owner's order of subscription accounts (`scripts/engine-pool-order.sh`, #621). How it goes is Omar's to decide (#1334); until then it is the only one, and no other is added.
