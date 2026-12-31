file: `company-card-files.test.mjs`
promise: A Card's files through gtmworks on the wire fake (spec #831, #843): a person's file is added to the Card as a Kanban attachment on the Engine under the person's name and read back by its key on the Card, a picture served as an image and anything else as a download; a file past the Engine's 25 MB cap is refused before anything reaches the Engine; another Card's file, a Card of an Agent hidden from the reader and a key of no shape are missing, and no file is asked of the Engine for them; a file the Agent named by a MEDIA line is read from its own work folder in the work sandbox (the Engine's ssh workspace)
promise, one outside that folder is never asked for, and with the sandbox stopped it cannot be read now; a Card with no Agent the board would not show the reader has no file for them to add or read, while an Administrator adds and reads one (#912)
promise; a video the Engine generated for the Agent, named by its path in the Agent's own generated videos folder, is listed ready and read from the Engine's disk, while another Agent's is unservable and never asked for (#1141)
promise; a file an earlier Run's summary named is listed once on the Card by a key naming no path, opens through the same guarded read, one outside the Agent's folders is listed by name and never asked for, a person of another Company opens nothing by the key, and the Run's words on the Runs tab name each file where its line was (#1435)
promise; a bare path in the Agent's own work folder in a Card's note, an earlier Run's summary or a comment is its file as a tag is, named once beside its tag, the note showing the file's name in its place and a missing one listed and read as missing (#1319)
promise; a person removes their own file from the Task on the Engine with a comment under their name, an Agent's named file is not one to remove, and another Card's key or a Card of a hidden Agent removes nothing (#2158)
promise; a file of the Company's shared folder a worker handed in is ready and opens, while another Company's, another Agent's, a hidden name, a `..` and an `attachments/` copy stay refused; an Agent's comment, summary or Run that names files by relative paths lists those that are there, each folder listed once, a person's comment and a hidden Agent's never, and a listing that fails or never answers leaves the words and the window drawn (#5772).
runtime: 3 s
also guarded by: company-card.test.mjs (the files the Card lists)
also guarded by, kanban-card-files.spec.ts (the Card window on the page)
also guarded by, kanban-task-window.spec.ts (the window's sections)
decision: new (#843)
decision, extended (#912, #1435, #1319)
decision, extended (#2158, #5772)
