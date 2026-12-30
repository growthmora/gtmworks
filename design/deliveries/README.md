# Delivery records, one file each

Every screen or motion delivered from now on records its delivery here, in a file of its own, added by the pull request
that delivers it. No other file is edited for it: two unrelated deliveries never touch the same line, so neither has to
be rebuilt after the other merges (#3209). This folder's listing is the list; nothing else indexes it. The deliveries
before #3209 stay in the tables of [DELIVERY.md](../DELIVERY.md), which takes no new rows (as `lib/whats-new.json` is
closed to new entries, #1231).

## The file's name

`<screen>-<issue>.md`: the stable name of the screen (or the motion), then the number of the issue that asked for it. A screen of the
comparison tool keeps its name in `scripts/design-compare-lib.mjs` (`agent-routines-205.md`); a screen built from a
design approved on its issue takes its page's address without the Company, its words joined by `-`
(`/c/<slug>/settings?section=models` is `settings-models`, so its file under an issue #4321 would be
`settings-models-4321.md`); a motion delivery takes `motion-` and what moves (`motion-board-cards-4322.md`). The same
screen delivered again under another issue is a new file; a correction to a delivery edits that delivery's own file, and
a correction to one delivered before #3209 edits its row in [DELIVERY.md](../DELIVERY.md).

## What the file says

```md
# <screen>

- Kind: reference screen (built against the reference in force, `design-reference-layout/`), approved design (not in the
  reference: the design Omar approved on its issue), or motion.
- Issue: #<issue>. Approved design: #<issue whose comment holds it>, for an approved design only.
- Delivered in: #<pull request>, whose body holds the `## Delivery record` (design/COMPARE.md, "The delivery record").
- Captures: in the body of #<pull request>, which shows its side-by-side pictures from its own commits
  (docs/agents/pull-requests.md, "Pictures in a pull request"); none is on `main`. The `Design compare` workflow's
  artifact expires after 14 days, so a run alone is not enough.
- Motion: the test that holds what moves, or "none".
```

A record from before #5601 that names a folder of `design/compare/` means it at the commit
[design/README.md](../README.md) gives.

The pull request's body still carries the whole delivery record: the comparison at each width its
issue names, the motion and the differences kept on purpose. This file is where a reviewer finds it from
[DELIVERY.md](../DELIVERY.md).
