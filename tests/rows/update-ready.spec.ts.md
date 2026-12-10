file: `update-ready.spec.ts`
promise: Update ready (#442) in the whole app: the lane's app (gtmworks 0.0.1) reads a fake newer release at its lane address; the install owner sees Update ready with the release's entry, the command and Update now, and Settings › Backup, also as a Contributor of another Company, hides it and it stays hidden after a reload, while a Manager and an Administrator of another Company who is not the install owner see neither and the server refuses both (#917).
runtime: 12 s
also guarded by: components/update-ready.test.tsx (each state, without a server)
decision: new

## Cases

| `update-ready.spec.ts` "the install owner on an older version sees Update ready with what it brings, the command and Update now, and Backup in Settings; a Manager and an Administrator of another Company see none of it" | stays | #442, #917: a fake newer release at the lane's update address; the install owner opens Update ready (version, how long ago, the release's entry, `gtmworks update` with Copy, Update now) and Settings' Backup, hides the notice and after a reload the same version stays hidden; the same install owner as a Contributor of another Company still sees both and the server answers `/api/update`; a Manager sees no Update ready, and an Administrator of another Company who is not the install owner sees neither Update ready nor Backup, and `/api/update` and `/api/install-update` refuse them. |
