file: `backup-store-cut.test.mjs`
promise: A run of the store's backup ended by force in each of its six stages leaves nothing held once the installer runs again and nothing listed, and the next one sends only what was missing, one cut while the store is cleaned included; each refusal of an archive's restore has its case for the store: a link, an entry nobody knows, a path outside, a missing Engine, key, part or file, and damaged data (#5818).
runtime: 200 s
also guarded by: —
decision: new (#5818)
