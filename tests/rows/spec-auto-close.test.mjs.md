file: `spec-auto-close.test.mjs`
promise: The decision is a pure function of the parent's state and `sub_issues_summary` (#2548): an open parent with every sub-issue closed closes, one with a sub-issue still open, none or no summary is left alone, a parent already closed is left alone, a reopened ticket under a closed parent reopens it, and an issue with no parent does nothing.
promise: The run, with a recording `gh` over a map, a spec and its tickets, closes the spec with a comment naming the count and the ticket, then the map in the same run, reopens both when a ticket reopens, makes only the parent read and the issue read per level, waits for the parent's summary to count the close before it reads it (GitHub counts it about 3 s late), and writes a warning without throwing when a read, a comment or a close fails (#2548).
promise: The workflow runs on `issues: closed, reopened` with `issues: write` and `contents: read`, checks out the one script, and the script runs from the event file as the workflow runs it (#2548).
runtime: 0.2 s
also guarded by: —
decision: new (#2548)
