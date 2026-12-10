file: `updates.test.mjs`
promise: Update ready (#442): every what's-new entry has an issue, a date and a title and one sentence in English and Arabic, newest first, each new one in a file named after its issue while the closed `lib/whats-new.json` ends at #1231; two pull requests that each add an entry merge one after the other with no conflict (#1231)
promise; a newer build's entries are read from its closed list and the files of its folder this build lacks; the check finds a newer release or main build with the entries the install lacks, answers nothing when up to date or unversioned, fails (and so shows nothing) offline or on a bad answer, reads a main build from the repository's own image path and no other, a private or missing image there being an error, never a turn to another owner's path (#1222)
promise, drops a remote entry missing a language, picks the latest stable release on every page of the list (never a draft, a prerelease or another tag; #483's release-update area reads it too)
promise, and What's new picks the unseen entries or, with no record, those since the person joined; About names the installed version as a release tag, a main build or a source build (#616).
runtime: 0.1 s
also guarded by: none
decision: new
