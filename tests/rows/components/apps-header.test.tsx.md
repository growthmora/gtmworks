file: `components/apps-header.test.tsx`
promise: At 390 px the Connect apps sheet's title keeps one line with its badges on a line of their own under it, in both languages, and an App's page and the own-tool form keep their titles whole (#2699).
runtime: 1 s
also guarded by: settings-apps.test.tsx (the same headers' behaviour)
decision: new (#2908)
