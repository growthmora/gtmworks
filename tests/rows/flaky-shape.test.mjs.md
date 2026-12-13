file: `flaky-shape.test.mjs`
promise: Each `flaky` issue names its shape (#2757): the recorder opens it with `Shape: unknown`, a shape is read case and spacing apart, and a line that is missing, empty or names none of the five shapes is unknown.
promise; `check-pr` fails a pull request that closes a `flaky` issue with its shape unknown, one error per issue naming the five shapes and the command that sets one; a set shape, an issue that is not `flaky`, a pull request's number and a number that is no issue pass (#2757).
promise; `Shape: other: <cause>` is the shape other with its cause and passes `check`, `Shape: other` with no cause fails it with a message naming the form, a cause is written as it is and on one line, and an `other` issue counts toward no design issue (#2902).
promise; the third issue of one shape closed within 14 days opens one design issue at `priority:p0`, naming the three and what the shape asks for; two do not, nor an issue closed longer ago, one with no stamp or one with its shape unknown, and each shape is counted alone (#2757).
promise; a fourth issue of the shape adds to the open design issue with one comment and opens no other, found under any `priority:*` label, and is not added twice; a design issue closed by its fix does not count its issues again, not even to add them to another open one of the shape, so the next needs three new ones, and a stamp from the future counts for nothing (#2757).
promise; an issue counts by when its test last failed (its newest recording, from the recorder's comments and the recordings it listed; a person's look-alike is none), or by its stamp when it has none (#2927);
promise; an issue whose test last failed before the newest closed design issue of its shape closed does not count, so the closes of 2026-12-12 that only proved earlier fixes held open no design issue, though counted by their closes they opened #3055 and #3068 (#2927);
promise; `count` reads each stamped issue's comments with a stand-in `gh`, and a read that fails leaves that issue counted by its stamp, with a warning, while the count goes on (#2927).
promise; an issue whose comments cannot be read now sits out that count instead of counting by its stamp, with a warning, while the count goes on for every other issue (#3113).
promise; an issue's last failure is the newest of its comments and its tests' entries in the flaky test ledger, so a retry the ledger holds after the design issue closed keeps its issue counted though its comment failed; an entry goes to the issue the recorder gives it, among every flaky issue (#3113).
promise; an issue stamped longer ago than 14 days is read and dated by a retry its test's ledger entries hold inside the window, and one with neither costs no comment read; an issue closed as a duplicate sits out the count unread, so the issue it duplicates holds its test and one problem is one vote (#3179).
promise; only a design issue closed as completed or as a duplicate moves the cutoff; one closed as not planned moves no count, and the 2026-12-12 case (#2858 completed, #2848 a duplicate) keeps its result (#3113).
promise; `stamp` writes the time of a close into the issue as it is now, and leaves one with its shape unknown; `backfill`, with a stand-in `gh`, gives each open `flaky` issue with no `Shape:` line `Shape: unknown` and leaves one that has it, so a second run changes nothing; `set` writes a shape and refuses a name that is no shape or an issue that is not `flaky` (#2757).
promise; `docs/testing.md` lists every shape with its fault and the example from the spec, and the workflow's condition runs the count only for a `flaky` issue a person closed as completed; `check` runs the shape check on a pull request with the issues permission (#2757).
runtime: 2 s
also guarded by: `ci-verdict.test.mjs` for `check`
decision: new (#2757)
decision, extended (#2902)
decision, extended (#2927)
decision, extended (#3113)
decision, extended (#3179)
