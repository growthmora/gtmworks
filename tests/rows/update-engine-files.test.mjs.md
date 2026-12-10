file: `update-engine-files.test.mjs`
promise: A source or release update that fails before its Engines start (its unpacking, gateway check, sandbox image or migration) leaves the previous release's own Engine files on disk, each kept file back and none it brought, and gives a source build's previous sandbox image its tag back only when that run rebuilt it; one whose Engines started keeps the new files, one whose Engine does not start puts them back before starting it and removes the ones it brought only once every Engine runs from the previous ones (an Engine of the release restarting meanwhile would get a folder Docker makes in their place)
promise, and one from the release before one Engine per Company is left no Engine files (#554).
promise: Since #1296 the release before one Engine per Company is refused before its update pulls, stops or starts anything: no Engine file of this release reaches its disk, its key stays in .env.install, and a release update keeps the release it records.
runtime: 1 s
also guarded by: install job (`sandbox-update`)
decision: new
