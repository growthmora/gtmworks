file: `plugin-vault.test.mjs`
promise: gtmworks's plugin around Hermes's `browser_vault` (#5402, ADR 0098), with Hermes's modules as fakes: every Agent's vault is the Company's one; a sign-in saved again replaces the old one; nothing is read, filled or asked while a person has control of the Screen; a box that gave nothing is not opened again in that Turn; a Turn with nobody there opens none and names the site; the tool's answers and the log hold nothing that was typed; `browser_exec`, `browser_cdp` and `browser_dialog` are never there.
runtime: 1 s
also guarded by: docs/engine-probes/vault/probe.mjs (the pinned Engine), sign-in-box.spec.ts (the box in a browser)
decision: new (#5402)
