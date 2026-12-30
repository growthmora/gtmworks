# An Engine's data across a pin bump, both ways (#4864)

A new Hermes changes the format of an Engine's data as it first starts on it (the session store went from version 32 to 35
between v0.23.0 and v1.1.0), so an update that goes back needs the data from before it, not only the image and the files.
`scripts/install.sh` keeps a copy beside the Engine's own volume before the new Engine starts (`keep_engine_data`), puts it back
before the release before starts again (`engine_data_back`), and drops it once an Engine runs on its data.

`sh docs/engine-probes/engine-update/run.sh` proves both directions on the real images, with a fake model, a stand-in App vendor
and no route out. Measured on 2026-12-24. The same through the whole installer, from the published release, is the install
proof's release-update area (`failed_hermes_update` in `scripts/ci-install-check.sh`).

What a put back cannot bring: what was written while the new Engine ran, and a sign-in the vendor renewed in that time with a
refresh token that is used once. An App or an account like that asks to be signed in to again.

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
--- 1. nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002, given its data
image nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
ok  two ChatGPT accounts are signed in
ok  the second first, and the first off
ok  an App is signed in to, and called
--- 2. nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e on that data
Keeping the data of probe-engine-update-engine as it is before the new Engine...
image nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
ok  chat reads as it was
ok  run reads as it was
ok  settings reads as it was
ok  soul reads as it was
ok  memory reads as it was
ok  routine reads as it was
ok  card reads as it was
ok  accounts reads as it was
ok  pool reads as it was
ok  the App is still signed in to
ok  and an Agent calls it
ok  a Turn goes on with the old Conversation
ok  which holds the words from before and the new ones, and nothing else
ok  a Run goes on with its session
--- 3. it is taken for one that did not come up: the data goes back, and nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002 starts on it
image nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
ok  chat reads as it was
ok  run reads as it was
ok  settings reads as it was
ok  soul reads as it was
ok  memory reads as it was
ok  routine reads as it was
ok  card reads as it was
ok  accounts reads as it was
ok  pool reads as it was
ok  a Turn goes on with the old Conversation
ok  which holds the words from before and the new ones, and nothing else
ok  a Run goes on with its session
the copy is gone; every answer is as it was
```
