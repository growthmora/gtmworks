file: `design-compare.test.mjs`
promise: The map holds every screen of spec #3698 with its prototype address and built page, measured at 1440 × 900 and 390 × 844 (#3792).
promise: A change runs the screens its files draw; the shell, its tokens and the compare itself run every screen.
promise: A landmark matches only at the prototype's place and size within 4 px and not covered; a missing, extra, moved or covered one differs; colours are compared as drawn and type by family, size and weight; a built state that did not open differs.
promise: The allow file names a decision or a ticket and why; a ticket's line that matches nothing fails, so it leaves with the fix.
promise: Before it captures, the tool checks the reference against its `SHA256SUMS` and stops on a changed, missing or unlisted file or a malformed line and writes no image (#271; the test makes its own copy and points the tool at it with `GTMWORKS_DESIGN_REFERENCE`: no CI test reads the reference).
runtime: 0.6 s
also guarded by: ci-verdict.test.mjs (the job and its stage of `check`)
decision: keep
decision, extended (#172), rewritten for the measured compare (#3792)
