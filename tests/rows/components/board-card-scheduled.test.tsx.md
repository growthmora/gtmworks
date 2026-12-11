file: `components/board-card-scheduled.test.tsx`
promise: A Card its Agent scheduled for later is not stopped (#906): its tile names it "Scheduled for later", and «متأجلة لبعدين» in Arabic, and its window offers no Continue, so nothing a person presses cancels the Agent's own schedule; a Card a person stopped still reads "Stopped" and keeps its Start.
runtime: 1 s
also guarded by: company-card-talk.test.mjs (the Engine's two kinds of `scheduled`)
decision: new
