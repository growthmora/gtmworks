file: `plan-board-pair.test.mjs`
promise: The Release pair gate (`scripts/check-plan-board-pair.mjs`) takes the release's own commit: a main build that pins the Plan board Add-on it built from that commit passes whatever its `contract.mjs` became, with nothing read, and one that pins it again from an older commit with the same folder reads that commit's contract and passes; a tagged release whose pinned version was built from another contract is still refused with the same message, and a call that names no release commit is refused (#3410, #1773).
runtime: 0.3 s
also guarded by: release.test.mjs
decision: new
