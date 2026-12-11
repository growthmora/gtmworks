file: `work-sandbox-image.test.mjs`
promise: The work sandbox image is built on the Engine's own sandbox image, pinned by tag and digest in one place, and a pin by tag alone or by digest alone is refused (#392).
runtime: 0.1 s
also guarded by: scripts/check-work-sandbox.mjs (a built image)
decision: new (#392)
