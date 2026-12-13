file: `pr-body-ticked.test.mjs`
promise: A pull request opens only with its ticket's acceptance list ticked, the Hermes charter included (ADR 0044): one step of `check`, on a pull request only and before the verdict, fails a body that holds an unticked box (`- [ ]`, `* [ ]`, `+ [ ]`, numbered, nested, in a blockquote or in an HTML comment) and names each one; a ticked body, a box quoted in a fenced code block, bracketed prose and an empty or missing body pass; a fence closes only on the opener's character, at least as long, with nothing after it, four spaces open no fence, a backtick run with a backtick after it is inline code, and a fence in a blockquote ends with the quote; no comment marker, in a code span or across lines, hides a box after it; it reads the body from the event and asks for no `pull-requests` permission.
promise: (#1332)
promise: An unticked line passes only when it is a findings line (`<title> — from <source>`) with the link to a comment (`#issuecomment-`) on an issue the body closes by a closing keyword, in this repository: no link, the issue's own address, a comment on another issue, an issue only mentioned, another repository's, a charter line or an ordinary acceptance line fails (#3130).
promise: The step reads the closed issue and the comment the link names over `gh api` with the job's token (`issues: read`): the line passes only when the issue carries the findings-ticket mark, lists the line's title and holds the comment; a missing comment, a comment on another issue, an issue without the mark, a line the ticket does not list or a read that fails each fail with the reason, and a ticked body reads nothing (#3136).
promise: A line copied as the ticket wrote it passes though its title holds ` — from `, and one whose source was changed, or that adds one more ` — from ` part, does not (#3185); the refusals of the closing rule use the ticket's own title, so only that rule refuses them (#3170).
runtime: 0.5 s
also guarded by: —
decision: new
decision, extended (#3130)
decision, extended (#3136)
decision, extended (#3170)
