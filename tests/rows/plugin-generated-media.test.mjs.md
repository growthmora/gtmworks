file: `plugin-generated-media.test.mjs`
promise: #2396: an image or video Hermes's own `image_generate`/`video_generate` makes stays in the profile's cache on the Engine's disk, which the Agent's terminal, file tools and Apps in the work sandbox cannot read.
promise: The plugin's `transform_tool_result` hook copies that one file into `/work/<profile>/generated/images` (or `generated/videos`) through the Library's own sandbox write and names it in Hermes's own `agent_visible_image` field (Hermes's `post_tool_call` is observer-only)
promise; every other result field is kept, and the sandbox reads the same bytes as the Engine's file.
promise: A path outside the profile's own generated folder is never copied, a failed call is left alone, A workspace dial that stalls on its thread and a slow sandbox script are both cut at the copy's deadline (the hook comes back while the dial is still held; a running script's shell and child are gone when it is stopped, also when the call is cut while the script is being started)
promise, which follows Hermes's setting: a negative value is its 30 s default, zero is its no-timeout path, and a tiny value keeps the copy below itself, and a copy that fails leaves Hermes's answer whole with one line saying the file is not in the work folder.
promise: The install's `terminal.ssh_sync_files` stays false; the plugin's copy is the only file that crosses.
promise: Runs the plugin's Python on a real profile home and work folder, with `sh -c` standing in for ssh and stand-ins for the Engine's modules.
runtime: 0.4 s
also guarded by: tests/agent-library-writes.test.mjs (the same `library.upload`, folders and names on a sandbox stand-in)
also guarded by; tests/bundled-hermes.test.mjs (the managed `ssh_sync_files: false`)
also guarded by; docs/engine-probes/work-sandbox-ssh.md (what the sandbox can and cannot read of the Engine's disk)
decision: new
