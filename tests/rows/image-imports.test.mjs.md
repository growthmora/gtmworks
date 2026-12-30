file: `image-imports.test.mjs`
promise: The app image holds every file its programs import (#4903): the relative imports are followed from the worker, `lib/` and the scripts the Dockerfile copies, those of a file they reach included, and one the Dockerfile does not copy fails by name with the file that imports it.
promise: It reads the Dockerfile and builds nothing, so a pull request sees in its own checks what only the merge queue's `boot` job saw.
runtime: 2 s
also guarded by: `boot` job
decision: new (#4903)
