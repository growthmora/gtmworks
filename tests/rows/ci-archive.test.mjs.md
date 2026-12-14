file: `ci-archive.test.mjs`
promise: The run's image archives are checked after their download (#3305): `scripts/ci-archive.sh digest` prints an archive's sha256, and `check` passes only the archive the image job wrote, and for a short, missing or undigested one fails with a sentence naming the file and removes the short file; no workflow step and no step of the install machine downloads `gtmworks-image` or `gtmworks-sandbox-image` but `.github/actions/download-archive`, which checks after each download, downloads again (after 30 s, then 2 min) only while every check before has failed, and fails the job on its last check, because on run 49152883825 `actions/download-artifact` ended with success on a cut archive and 27 jobs failed at `docker load`.
runtime: 0.1 s
also guarded by: `ci-draft.test.mjs` and `ci-install.test.mjs` (each job's use of the action and the image job's digests)
decision: new (#3305)
