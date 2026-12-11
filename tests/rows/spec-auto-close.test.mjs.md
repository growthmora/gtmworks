file: `spec-auto-close.test.mjs`
promise: The decision is a pure function of the parent's state and `sub_issues_summary`: an open parent with every sub-issue closed closes, one with a sub-issue still open, none or no summary is left alone (#2548).
promise: A parent already closed is left alone when a ticket closes, an issue with no parent does nothing, and a reopened ticket under a closed parent reopens it but under an open one does nothing (#2548).
promise: The run, with a recording `gh` over a map, a spec and its tickets, closes the spec with a comment naming the count and the ticket, then the map in the same run, and reopens both when a ticket reopens (#2548).
promise: Each level makes only the parent read and the issue read, none when the parent is already closed or the ticket has none, and every call is written to the log (#2548).
promise: Each level waits for the parent's summary to count the close before it reads it, because GitHub counts it about 3 s late (#2548).
promise: A failed read, close or comment writes a warning and throws nothing; a failed close ends the climb and posts no comment, and a failed comment still lets the close happen (#2548).
promise: A parent already in the state the event asks for is passed through, so a map left behind by a climb that failed there is closed or reopened by the next sibling's event (#2606).
promise: A parent whose `repository_url` is another repository's is left alone with a warning, whatever its number (#2606).
promise: A parent read that fails for a reason other than "no parent" is a warning, not a silent stop (#2548).
promise: The workflow runs on `issues: closed, reopened` with `issues: write` and `contents: read`, checks out the one script, and the script runs from the event file as the workflow runs it (#2548).
runtime: 0.2 s
also guarded by: —
decision: new (#2548)
