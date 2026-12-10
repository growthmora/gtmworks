file: `route-permissions.test.mjs`
promise: The board's bulk route (#2160) lets the Owner, a Manager and a Contributor write and refuses a Viewer.
promise: The board's delete route (#2161) lets the Owner and a Manager delete a Task for good and refuses a Contributor and a Viewer.
promise: Every server route and action is in the permission table; a missing one needs Owner.
promise: A Routine's text, model and Skills, and what they may be given, are the Owner's and Managers' only (#1258).
promise: A Company's boards are listed by every Member and made, renamed, deleted, exported or imported by an Administrator or a Manager alone (#2162).
promise: The Plan board Add-on's route is the one entry a Guest of the Company passes, every Member passes it too, and a failed read of a Guest's standing is a failure (#1371).
promise: Update now, its state and Update ready are the install owner's alone: each install-wide route names no Company and asks only the flag, an Administrator of another Company is refused, and a failed read of the flag is a failure (#917).
runtime: 3.2 s
also guarded by: —
decision: keep
