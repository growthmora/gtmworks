file: `plugins-proven.test.mjs`
promise: A release is proven with the plugins of the builds `main` published in the last 48 hours, the newest first, 24 at most and three at least where there are as many, none from before a file added under `lib/engine/plugin-breaks/`, in at most eight jobs of three (#5815).
promise: A change outside `pluginBefore` takes over the answers of the build before it, but for a plugin older than 48 hours, and proves only what that build did not try; any other change proves them all again (#5815).
promise: Without a record of the published builds that can be read whole, a release is proven with the last three plugins of `main`'s history, and never names one that was not proven (#5815).
promise: A plugin whose proof fails twice, hangs or never starts is left out alone with a warning and holds no release back, and the job's summary says what became of each (#5815).
promise: The image names its plugins one to a line, as an updater of an earlier release reads them (#5815).
runtime: 4 s
also guarded by: `release.test.mjs`, which runs the release's jobs with a proof that fails
decision: new (#5815), with the promises of #4491 and #4544 on what a release names, moved from `plugin-before.test.mjs`
