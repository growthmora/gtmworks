# Brief: issue #1024, Odoo, Google Analytics and Meta Page are ready entries of the command card

Supervisor's brief for the DeepSeek builder trial (Omar, 2026-11-29). The scope is issue #1024, its parent spec #1019, and Omar's comment on #1024 (decision 0091).

## Acceptance items

1. `lib/app-catalogue.mjs`: three `auth:'command'` presets beside Open Design: `odoo`, `google-analytics`, `meta-page`. The `AppPreset` typedef gains `keys?: {name:string,file?:boolean}[]`, and each preset has its command, args, key names and a `docs` guide link. GA4's `GOOGLE_APPLICATION_CREDENTIALS` is `file:true`.
2. `app/settings-apps-client.tsx`: a preset sets the starting `keyRows` from `preset.keys` (name filled in, value empty, `file` as the preset says). Every field stays editable.
3. Message catalogues: any new name, `use` or `can` string, and the guide link label, go in English and in Egyptian Arabic, worded as in `design-reference/`.
4. Guides: `docs/odoo.md`, `docs/google-analytics.md` and `docs/meta-page.md`. Each says:
   - where to put the program if the sandbox image lacks it (for example `uvx`);
   - which read-only key to make, and how;
   - the exact server version it was tested with.

   The servers:
   - Odoo 19 over JSON-2, with no module installed in Odoo.
   - GA4 uses Google's official `analytics-mcp`.
   - Meta Page follows decision 0091:
     - the token is a long-lived Page token from the Company's own Meta app (`docs/connect-meta-ads.md`);
     - it asks for the seven permissions: `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `read_insights`, `instagram_basic`, `instagram_manage_insights`, `instagram_manage_comments`;
     - it says plainly why `instagram_manage_comments` is needed;
     - the server returns, for each post or media item: reach, impressions, engagement, saves, shares, Reel plays, comment text, caption, and the image or thumbnail link.
5. Tests, written first:
   - `tests/components/settings-apps.test.tsx`: picking each entry fills the form as its guide says, in both languages;
   - `tests/app-catalogue.test.mjs`: the preset shape.
6. `lib/whats-new.json`: an entry for issue #1019 with its merge date, a bold title and one sentence in English and Egyptian Arabic.
7. `ROADMAP.md`: Next 2 marked ✅ (line 19, and the matching line near line 141). Also its README line, if there is one.
8. The PR names the by-hand check on Omar's install after the release.

## Rules

`AGENTS.md`, `docs/agents/checks.md` (`./ci.sh fast`), `docs/agents/code-review-rules.md`. Keep to the ticket.
