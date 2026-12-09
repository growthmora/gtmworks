# What's new

One file per change a person can see, named after its issue: `lib/whats-new/<issue>.json` (#1231). Each pull request
adds its own file, so two pull requests never write the same file to add their entries.

```json
{
 "issue": 1141,
 "date": "2026-12-01",
 "en": { "title": "A video your agent made opens from its Library", "body": "One sentence on what changed." },
 "ar": { "title": "الفيديو اللي عمله وكيلك بيتفتح من مكتبته", "body": "جملة واحدة عن اللي اتغيّر." }
}
```

The date is the merge date, by the Cairo day (`Africa/Cairo`). What's new compares it with the day an Owner joined in that
same zone: an Owner who joins late in the UTC evening is already on the next Cairo day, so an entry dated that day did not
arrive after them (#2235). The list is newest first by date; on one day the higher issue comes first. An Owner reads it in
Update ready and Settings › About (#442, #616), and an installed server reads a newer build's files from GitHub to learn
what it brings (`lib/updates.mjs`).

`lib/whats-new.json` is closed: it holds the entries from before this folder, newest #1231, and stays because an
installed server from before #1231 reads only it. Never add to it.
