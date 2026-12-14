file: `install-plugin-package.test.mjs`
promise: The installer's own functions write gtmworks's plugin package before every Engine's file names its revision (#3206), so that file, the package's `plugin.yaml` and the revision the app computes from the release's source are one, under the installer's umask 077, and the package is no Engine of its own
promise; a plugin-only update names the new revision in every Engine's file and writes the package into the folder a running Engine mounts, and its rollback brings the previous package and revision back byte for byte, with the source
promise; a rollback to a release before #3206 puts that release's own stamped source back and takes this release's package out; a release with no plugin writes no package and names no revision.
runtime: 0.6 s
also guarded by: install job (`update`, the main Agent plugin settled at this release's revision on the pinned Engine)
decision: new
