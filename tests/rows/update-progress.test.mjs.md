file: `update-progress.test.mjs`
promise: Update now's progress window, its rules apart from how it is drawn (#3098): a read of an earlier attempt never replaces the one followed, a later generation of the install is taken whatever attempt the restored row carries and an earlier one is kept out (#3168), the bar is measured only from a count of a known total the host made, the steps come only from a stage the host reported, and a failure's stage, reason, recovery and next action never claim more than the host said.
runtime: 0.1 s
also guarded by: components/update-progress.test.tsx
decision: new
