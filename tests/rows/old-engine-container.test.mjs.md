file: `old-engine-container.test.mjs`
promise: An install whose one Engine is still the release before ADR 0018's `hermes` container (no Engine folder, or a move that stopped with that container still running) is refused before anything changes, naming v0.3.0, and a backup or a restore refuses it too; the stopped container an earlier release's move left behind goes before the first Company's Engine starts on its volume, a running one is never removed, and this release holds no code that moves the one Engine or puts it back (#1349, was #502).
runtime: 0.3 s
also guarded by: install job (`update`)
decision: renamed from update-rollback-single-engine.test.mjs (#1349)
