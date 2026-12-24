# A change that cannot work with the plugin before it

An install's pages may be updated while a Company's Engine still runs gtmworks's plugin of the build before (#4491,
spec #4489). The `plugin-before` check runs the app against that plugin and fails when something that worked with it no
longer does. Keep it working first: ask the new route, and do as before when the answer is `older`
(`lib/engine/older-plugin.mjs`).

A change that cannot adds one file here, `<issue>.json`, in the same pull request:

```json
{ "issue": 4491, "why": "One sentence: what cannot work with the plugin before it." }
```

The check then passes without running, and the release of that commit names its own plugin revision alone, so an install
whose Engines run the one before gets the pages together with its Agents. A later release names no plugin from before that
commit either (#4544). Only a file the change itself adds counts for its own check: a file already here says nothing of a
later change, and none is ever removed. The pull request's title carries `!`
(`AGENTS.md`), as the change breaks the engine contract.
