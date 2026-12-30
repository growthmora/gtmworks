file: `work-disk.test.mjs`
promise: On a server with more than one Docker daemon a Company's work disk is mounted for the daemon that runs its Engine and sandbox, never for a rootless one or one inside a container that is met first (#5514).
promise: A disk an earlier release mounted for another daemon is unmounted there before it is checked, and a mount the daemon does not see fails with a sentence that names the daemon (#5514).
promise: No program of a process that only names itself dockerd is run by the helper, which is the host's root (#5514).
runtime: 0.2 s
also guarded by: scripts/ci-install-check.sh (a real disk made, resized, unmounted and mounted again, beside a container that names itself dockerd)
decision: new (#5514)
