---
status: accepted
date: 2026-12-24
---

# An Agent asks a person before it starts a build

Omar's decision of 2026-12-24, from a grill of four rounds: an Agent manages its Company's software work as a project manager
does. It writes specs and tickets with the GitHub App and follows them, writes no code, and a build starts on a person's
press. Not built yet; a spec carries it. It adds to
[ADR 0083](0083-an-app-is-connected-in-the-chat-and-an-agent-reports-a-fault-itself.md), whose item 8 checks gtmworks's own
repository and says "No other repository is checked".

## Context

- In the way of working gtmworks's skills teach, the label `ready-for-agent` on an issue starts a build: whatever hands out
  work picks it up with no person in between.
- GitHub gives the right to write issues and the right to label them together, so a token cannot allow one without the other.
- An Agent reads pages, issues and customers' messages that strangers wrote. Their words can lead it to give that label.
- Hermes has the stop already: a plugin's `pre_tool_call` hook may answer `approve`, and the Turn waits for the person's
  answer ([plugin-approval](../engine-probes/plugin-approval.md)).

## Decision

1. **An Agent opens, edits and comments on issues freely** in the repositories its token reaches.
2. **A call that puts `ready-for-agent` on an issue waits for a Permission request**, in every repository, whether it makes the
   issue or labels one that is there. The request names the repository and the issues' titles. gtmworks's plugin raises it with
   Hermes's own gate.
3. **Only "Allow once" lets it through, from an Administrator.** "Always allow" is not offered: each request is its own.
4. **Where no person can answer, the call is refused**: a Routine, a Task's Run and a Run an event started. The Agent leaves the
   issues without the label and says so.
5. **On gtmworks's own repository nothing changes**: a report never carries the label (ADR 0083 item 8).
6. **What hands out the builds stays outside gtmworks.** GitHub is the source of the tickets. A Kanban board may show the work;
   it does not start it.

## Considered options

- **Let the Agent give the label by itself.** Faster, and the usual answer of
  [ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md). Rejected for now by Omar: what it starts reaches a live
  site that takes payments. It is looked at again after the first ten tickets.
- **Keep GitHub read only and have a person or another assistant copy the tickets.** Rejected: carrying words between two places
  is the problem this is for.
- **Move the handing out of builds into gtmworks.** Rejected: when gtmworks is down, nothing could build its repair.
- **Start a build by moving a Task on the Kanban board.** Put off: the Run it starts has no person in it, so the move itself would
  have to prove who made it.

## Consequences

- A Company whose build starts from another label is not covered. The label becomes a setting when one asks.
- A build waits for a person to be there.
- Each bump of the Engine pin checks the hook's `approve` answer again, with the probe named above.
