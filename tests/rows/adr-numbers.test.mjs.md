file: `adr-numbers.test.mjs`
promise: Every file in `docs/adr/` starts with a four-digit number and no two share one, except the pairs already shared when the check came (0020, 0029, 0038, 0046, 0055, each listed by its file names); a new file under a number in use fails naming the files, and a listed number no longer shared fails until its entry goes, so the list only shrinks (#2581).
runtime: 0.1 s
also guarded by: —
decision: new (#2581)
