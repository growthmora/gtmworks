file: `business-lines.test.mjs`
promise: An Administrator makes a Business line (#1157, spec #1050) over the fake Engine: a slug is made once from the first name (its Latin letters and digits, `line` for a name with none, never `none`) and numbered when another line holds it; the business-lines Skill holds every line and the picking rule and reads back as the lines it was written from; a line's own Skill names the line and its Skills-index description stays within the Engine's 60 characters; making a line writes `line-<slug>` unlocked and business-lines whole, still locked, and logs it; a name a line has is refused; two lines made at once both stay; the database's refusal is the answer in both languages and writes nothing; a Company with no shared space has no line.
promise: Editing a line (#1159) rewrites business-lines with its slug kept, gives its own Skill the new name and description and keeps the detail Lead wrote (made again when gone)
promise, refuses as making does and a name another line has, says when nothing changed or the line is gone, and logs the old and new name; an edit says the name and description it opened, and one over a line changed since is refused with the line as it is now, writing and logging nothing, and of two opened on the same line at once one lands (#1437)
promise; an edit sent again, a folded YAML description, CRLF lines, code and detail under a later heading all keep the line's own Skill as written.
promise: #1164: a line's own Skill starts with a heading for every part of its detail (audience, Offerings, prices and currency, rules, language, look, monthly target, measure with its Odoo products, ad campaigns and "Provisional: yes").
promise: Removing a line (#1160) counts its Cards, open (done ones included) and archived, refuses while an open one carries it with how many and writes nothing, deletes its own Skill through the plugin and writes business-lines whole without it, logs the slug and the name, and leaves its archived Cards with the slug, read as not a line; a removal cut short after its own Skill left is finished when sent again, and the plugin's Python deletes only a `line-<slug>` Skill of a `cs-…` space, leaving one already gone.
promise: The business-lines Skill's head says an Administrator changes the lines in Settings › Business lines and names no command or Desktop switch, and a Skill made before that head takes it once with everything below it as it was (#2060).
promise: A Skill the Engine refuses for size (#2182) says whether the whole list or a line’s own details are too long, writes and logs nothing, puts the line’s own Skill back on an edit, and any other failed write still says only that the save failed.
runtime: 0.5 s
also guarded by: `supabase/tests/business_lines.sql`
also guarded by, `business_line_edit.sql` and `business_line_removal.sql` (who may make, edit or remove a line, the text's limits and the log rows)
also guarded by; `business-lines.spec.ts` (the screen)
also guarded by; `docs/engine-probes/line-detail/probe.mjs` (Lead's edit on the pinned Engine)
decision: new
decision; the fake model's Lead run that filled a part in left with the Conversation's Run (#1916)
