file: `latest-release.test.mjs`
promise: The release-update area's release (#483): `scripts/latest-release.mjs` writes the two files of the latest stable release (the highest vX.Y.Z, never a draft or prerelease, Update ready's rule) and answers its tag, sends the token to the releases list only, and writes nothing when no release is published, a file is missing, its install.sh names no image by digest, or its compose file runs another image.
promise: Given a tag (#1296, v0.3.0)
promise, it writes that one published stable release's files from its own address, sends the token there, and writes nothing for a draft, a prerelease, a missing release or a name that is not vX.Y.Z.
promise: A list or a download that GitHub fails for a moment (408, 429, 500, 502, 503, 504, a cut connection or body, a minute with no answer) is asked again up to three times, each with its own minute; a 404 or a 403 is asked once (#5508).
runtime: 0.1 s
also guarded by: none
decision: new
decision, extended (#5508)
