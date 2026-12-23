file: `sidebar-view-status-migration.mjs`
promise: Replays the by-status migration (#4434): a stored side panel view still on the old default (by day, one line, no second group) becomes by status on two lines with its other choices and saved views kept and its revision raised; any other stored grouping, a Two-line view, a Then by and an empty view stay as they were; a second run changes nothing.
runtime: —
also guarded by: supabase/migrations/20270812044340_sidebar_view_by_status.verify.sql (no view is left on the old default)
decision: new (#4434)
