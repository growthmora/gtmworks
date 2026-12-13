file: `finding.test.mjs`
promise: A finding goes to its area's one open triage issue: an area with none gets one, titled `Findings to triage: <area>` and labelled `needs-triage` and its `area:` label, the finding its one acceptance line with its source and its body one comment (#2903).
promise: A second finding of the area is one more line before the charter and one more comment, and a finding whose title is already listed is a comment only (#2903).
promise: An area that is no `area:` label read from GitHub is refused before any write, with the list and what each covers; an area's triage issue is found by `needs-triage` and its label, whatever its title, on any page of the open list (#2903).
promise: An issue moved on by triage (`ready-for-agent`, `needs-info`, `wontfix`, closed) is never written again, even when it moves between the list and the write: the issue is read again first, a line goes on the body as it is then, and the next finding opens a new issue (#2903).
promise: The details comment goes before the line, so a filing cut between them is completed by its retry (#2903).
promise: The areas listed are every `area:` label with what it covers and its open triage issue; a finding with no area, title or source is refused before any call; and the command line files a body read from a file and lists the areas through `gh api` alone (#2903).
promise: A finding's category is carried by the issue it opens; a title is matched whole by the hidden identity at its line's end (a hand-written line by its text before ` — from `), so neither a source nor a title holding ` — from ` mistakes one finding for another; and a body longer than GitHub keeps is cut with a line that says so (#2903).
promise: A title holding half an emoji is still filed, and an `area:` label spelt with capitals is matched without case and kept as GitHub spells it (#2903).
promise: Findings filed one after another while GitHub's list does not yet show a new issue converge on the lowest-numbered one: a filing that opened an issue waits for the list, files in an earlier one when it finds it, and closes its own as a duplicate (#2903, #2927).
promise: An area's triage issue is the one carrying the hidden mark this script writes in each issue it opens, so an ordinary report labelled `needs-triage` and the area (even one titled as the finder titles) is never taken for it (#2927).
promise: A finding whose line would pass GitHub's 65,536 characters of a body is filed as its comment alone, which says the list is full, the command exiting 0 and printing so, and later findings of the area are filed the same way in its one issue (#2927).
runtime: 0.4 s
also guarded by: `disorder.test.mjs` (the nightly run files through it)
decision: new (#2903)
decision, extended (#2927)
