# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

## Triage and starter labels

| Label | Meaning |
| --- | --- |
| `needs-triage` | Maintainer needs to evaluate this issue |
| `needs-info` | Waiting on the reporter |
| `ready-for-agent` | Fully specified, an agent can build it unattended |
| `ready-for-human` | Needs a person to build it |
| `good first issue` | Small and self-contained, a good first pull request |
| `help wanted` | Outside pull requests welcome |
| `flaky` | A browser test that passed only on its retry, recorded automatically on `main` or in the merge queue |
| `wontfix` | Will not be done |

A `good first issue` needs no deep knowledge of the Engine. Its body says the file to open, the change wanted, and a test or check that shows it works. Keep a few open at all times: when the last is taken, a newcomer sees an empty list.

`help wanted` says an outside pull request is welcome; the work may still need comfort with a hard part of the code. An issue can carry both labels. `ready-for-human` is not this: it is an internal triage role for work a person on the team must do.
