file: `plugin-package.test.mjs`
promise: gtmworks's plugin package (#3206, `lib/engine/plugin-package.mjs`): two changes to two different plugin files from one base merge with no conflict in either order and change no tracked revision, both orders package to the same bytes, and the package states the combined files' revision, which is neither parent's nor the base's
promise; writing the package twice leaves a checkout clean, keeps the folder an Engine bind-mounts, drops what the source no longer has and leaves every file readable by the Engine's user; the source is never stamped and the package is never written over it
promise; a manifest that already states a revision, as a release before #3206 kept it, has it replaced, never a second one added.
runtime: 0.5 s
also guarded by: tests/install-plugin-package.test.mjs (the installer's own use of the package)
decision: new
