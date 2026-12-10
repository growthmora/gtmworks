file: `components/update-ready.test.tsx`
promise: Update ready and What's new at the foot of the sidebar (#442): the install owner on an older version sees the version, how long ago it came out, five lines and the rest counted (one counted as one)
promise, and the command with its copy button, in English and Arabic; anyone but the install owner sees and asks nothing; up to date, offline or a failing check shows nothing; hidden stays hidden until a newer version; What's new shows what arrived once per person's mark in the browser and nothing to a new install owner; Update now (#443) sits beside the command while the install owner leaves it on, warns first and closes the notice once asked, and the command shows alone with the button off.
runtime: 1 s
also guarded by: updates.test.mjs (the check and the entries)
decision: new
