file: `device-opened.ts`
promise: browser helper: a page of the Device app answers `goto`, `reload`, `goBack`, `goForward` and the wait for `load` as the server's page does, once it is drawn, with 404 where its read says there is no such page; and a page address asked for by hand gets its read's answer. So a spec runs through both doors unchanged (#5792). A page of the server's is left as it is.
runtime: —
also guarded by: the specs of tests/doors.ts, through both doors
decision: helper, new (#5792)
