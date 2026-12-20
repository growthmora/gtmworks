file: `moa-preset.test.mjs`
promise: The Mixture of Agents (#3707, the Models slice) is one line of advisers and a combiner, read from and written to the Engine's default preset with every other field it holds kept and the read-back as the answer, and an Administrator applies one to every Agent only with models the Company's Providers offer.
runtime: 1 s
also guarded by: moa-preset.spec.ts (the card on Settings › Models)
decision: new (#3707)

## Cases

| `moa-preset.test.mjs` "a preset reads as its advisers and combiner in one line, and a line that is not one is no preset" | stays | Added with #3707. The line parses to its advisers and combiner and back, and an empty line, no combiner, a model twice, seven advisers or a non-string is no preset. |
| `moa-preset.test.mjs` "the Engine's default preset is read and written, every other field it holds kept, and the read-back is the answer" | stays | Added with #3707. The driver reads the Engine's own default preset, writes advisers and combiner while sending back the fields it does not draw, leaves an adviser switched off out, fails an unknown profile and answers a stale Engine as a mismatch. |
| `moa-preset.test.mjs` "an Administrator applies one preset to every Agent, only with models the Company's Providers offer" | stays | Added with #3707. The Company read lists each Agent's preset; the apply writes and logs every Agent, and refuses a model no Provider offers, a Manager, a malformed line and no Engine. |
