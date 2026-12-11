file: `settings-reveal-held.spec.ts`
promise: A Settings part the server sends in a hidden segment of its own is drawn once while it waits for its reveal, with the Agents' Abouts read once the page is drawn landed first: React's reveal is held until then, on every run, and every change of the document is watched for an id two elements hold (#2818).
runtime: 10 s
also guarded by: settings-models-once.spec.ts (Settings → Models, watched change by change under load, #2564)
decision: new (#2818)

## Cases

| `settings-reveal-held.spec.ts` "Your account holds each id once while its note waits for its reveal, the Agents' Abouts landed first" | stays | The moment the duplicate needs (a part queued for its reveal while a read above it lands) comes on a loaded lane only now and then; holding React's reveal in a real browser makes it come on every run, and only the app with a fake Engine reads the Abouts. |
