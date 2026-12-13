file: `spec-setup.test.mjs`
promise: No browser spec builds a Company's shared space by hand, every one gives it through `giveSharedSpace` (#2939)
promise; no test turns gtmworks's plugin on, since the fake Engine starts with it as every install does, unless it first turns it off (#2939)
promise; a spec holds an Engine read only through `holdManaged` and sets `managedDelay` itself only to a number of milliseconds (#2939).
runtime: 0.1 s
also guarded by: —
decision: new (#2939)
