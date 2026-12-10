file: `components/settings-models-parts.test.tsx`
promise: Settings → Models part by part (#791, ADR 0030): a part on its first read says «Reading…» (بنقرا… in Arabic) while the others fill in; a part whose read fails with no good read shows its own line and the others stay; a failed read with a last good read keeps it and says it is being read again.
runtime: —
also guarded by: settings-models-parts.spec.ts (on the app, with the fake Engine holding one read)
decision: new
