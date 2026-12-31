file: `routine-sentence.test.mjs`
promise: One sentence for a Routine read into a name, a task and a schedule (#205): the reference's own Egyptian Arabic example sentences and their English forms, every day, every hour, every week on a named day, every month, with a time of day, each asserting the name and the cron expression; a sentence that does not say fully when gives no schedule (Omar, 2026-11-18: it asks for a time, nothing defaults to daily)
promise, only what it did say; a number in the task is no time unless it is marked as one or comes right after the "every" (never one before it)
promise, and a marked time wins over it; "every week on Monday" and, in Arabic, that and "every day Monday" run on Monday; a day of the month other than the first (with or without "the" or a suffix)
promise, more than one time of day or day of the week, an hourly sentence that names a time of day, an explicit "every …" over a frequency word that describes the task, and any scheduling word left in the task that no schedule here holds (except, weekdays, twice, every other, until, and the Arabic for except and twice) asks, "every morning" with no hour, and an impossible clock such as 25:90 each ask rather than becoming another schedule (#517 review)
promise; twelve at night (said in Arabic, "every night at 12") is midnight, not noon, and a said p.m. stays noon; a stated UTC or GMT is the Routine's own zone and another stated zone asks; a mention of an Agent is left out of the task and an email address in it is kept; the task the Engine is given is the sentence without its "when", cut where it was said (a clock with minutes is a time).
promise: The first of every month reads back in words in both languages.
runtime: 0.1 s
also guarded by: agent-details-routines.spec.ts
decision: new (#205)
