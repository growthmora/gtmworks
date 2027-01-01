file: `desktop-program.test.mjs`
promise: The Desktop program reads only an answer of the shape an install gives, keeps what an install that stopped said last, lists what waits oldest first, and takes from the releases only a newer program whose file says its name, size and checksum, as scripts/desktop-release.mjs writes it (#5797, #5798).
runtime: 0.3 s
also guarded by: desktop/tests/updates.spec.ts (fetching, refusing and putting in a newer program, in the Desktop program workflow)
decision: new (#5798)
