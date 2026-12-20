# Compare a screen with the approved layout

The **Design compare** workflow in Actions runs on demand. Choose one screen or
`all`. Its summary links the downloadable PNGs and JSON measurements. Each
screen is captured at 1440 × 900 and 390 × 844 with the seeded Administrator.

## Local command

Start the throwaway seeded stack, load the fixture into its database, and run
the comparison from the repository root.

```sh
npm run cloud:up
docker exec -i supabase_db_repo psql -X -h /var/run/postgresql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < scripts/design-compare-fixture.sql
node scripts/design-compare.mjs chats
```

Use `all` for the full run. Screen names in strip order are `chats`, `inbox`,
`plan`, `card`, `kanban`, `dock`, `search`, `phone`, `agents`, `agent` and
`settings`. Use `boards-home` for the Work landing page. The fixture gives the
board and card permanent local addresses and adds the sample Agents. It only
applies inside the local seed and can be run again.

For one width or a different seeded route use the flag form, for example
`npm run design:compare -- --screen chats --width 390 --sign-in omar@example.com`.
Use `--reference-only` for a prototype capture.

## Reading the report

Open the side-by-side PNG and its matching JSON in `test-results/design-compare/`.
The tool verifies the approved folder's SHA256SUMS before opening
`design-reference-layout/app/index.html`. It hides the review strip and gives
that space back to the product viewport. Names and sample content can differ.

A pass means visible named landmarks match on both sides. The report compares
viewport position and dimensions within four CSS pixels and records computed
foreground, background, font family, size, weight, padding and gap. Each difference
identifies the landmark and property. An element visible on one side alone
also counts as a difference. Colours are converted to sRGB before comparison.
For Phone, both captures enter the handset's Chats state before sizing the page.
The desktop prototype also has a device demonstration frame in its review strip.
The Kanban capture opens the local Engine's seeded task, matching the prototype's
open task. Chats opens the main Agent's Team chat from the rail. Inspect the images for details outside these
landmarks. A difference is reported in the artifact. Capture errors fail the
command. Neither verdict is a required pull request check.

Approved differences listed by decision are in [COMPARE-EXCEPTIONS.md](COMPARE-EXCEPTIONS.md).
