file: `components/settings-part-read.test.tsx`
promise: A Settings part's kept read belongs to the signed-in reader who asked for it (#898): a read asked for one person that lands after another signs in in the same tab is neither shown to the new person nor kept for them, a part drawn again is given only the new person's own kept read, and a part still on screen when the reader changes stops showing the first reader's read.
promise: A part with nothing shown asks the web process for its last read beside its own read (#2477), shows it at once still reading and takes the new read when it lands (#2477).
promise: A part the browser already shows is not asked of the web process (#2477).
promise: A partial read drawn with nothing kept is asked again after the pause a failed read waits, and the whole read replaces it (#2997).
promise: A part the page drew with a kept read shows it at once, asks no one for it, and takes the new read when it lands (#2477).
promise: A good read that says something is missing (a stopped Engine's sign-ins, Models whose choices are unread) replaces what is shown and is still asked again after the failed-read pause, and the found read then replaces it (#3109).
promise: A part of the section the page was drawn for that it brought nothing of asks the Engine at once, its first read naming the drawing (`since`), the read behind a kept part waits for it, and a read asked again after a failed one names none (#3216).
runtime: 3.5 s
also guarded by: settings-engine-wait.spec.ts (the parts in the running app)
decision: new
decision: extended (#2997)
decision, extended (#3216)
