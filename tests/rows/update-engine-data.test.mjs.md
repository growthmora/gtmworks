file: `update-engine-data.test.mjs`
promise: An update that pins another Engine release copies each Engine's data before the new one starts on it, and one that goes back puts the copy back before the release before starts, so its Conversations are the ones from before; data that cannot be kept stops the update, a copy cut off is no copy, one is never put back over newer data of its own release, half-restored data starts no release, and the copies go once every Engine runs (#4864).
runtime: 0.7 s
