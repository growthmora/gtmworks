file: `finding.test.mjs`
promise: A finding goes to its area's one open triage issue: an area with none gets one, titled `<Area>: findings to triage` and labelled `needs-triage`, the finding its one acceptance line with its source and its body one comment (#2903).
promise: A second finding of the area is one more line before the charter and one more comment, and a finding whose title is already listed is a comment only (#2903).
promise: Area names that differ only in case or spacing find the same issue, which is found by its body's marker, never by its title, on any page of the open list (#2903).
promise: An issue moved on by triage (`ready-for-agent`, `needs-info`, `wontfix`, closed) is never written again: the next finding opens a new issue (#2903).
promise: The open areas are listed once each; a finding with no area, title or source is refused before any call; and the command line files a body read from a file and lists the areas through `gh api` alone (#2903).
promise: A finding's category is carried by the issue it opens, a source holding ` — from ` still finds its title listed, and a body longer than GitHub keeps is cut with a line that says so (#2903).
runtime: 0.3 s
also guarded by: `disorder.test.mjs` (the nightly run files through it)
decision: new (#2903)
