# Can the Library upload, make a folder and delete on the pinned Engine? (#1260, #1263)

**The Engine itself deletes only, and only in the generated images and videos folders; gtmworks's plugin does the three
in the work folder.** The work folder, where a person hands an Agent its material, has no Engine route for any of the
three: an install mounts it read-only into the Engine (#395), so the Engine's own file routes answer `Read-only file
system`, and the profile's ssh workspace, which reaches the sandbox that holds it, writes only UTF-8 text into a folder
that already exists. gtmworks's plugin adds `POST /library-files` (upload), `POST /library-folders` (new folder) and
`DELETE /library-files` (ADR 0039, section 3): each writes in the sandbox, through the profile's own ssh workspace, and
never on the Engine's disk. In the generated folders `DELETE /api/files` deletes a file or an empty folder, and refuses
`..`, a path out of `/opt/data` and a folder that still holds files; a link it is asked to delete is resolved first, and
**what the link points at is deleted**, so gtmworks deletes only what the folder's listing shows as its own.

Measured on 2026-12-02 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the Company's work folder a volume of its own mounted
read-only at `/opt/data/work` as that file mounts it, its files owned by another user than the Engine's (the sandbox's).

Run it again with `sh docs/engine-probes/library-writes/run.sh` (about a minute, no Work sandbox). It asks the management
listener as gtmworks does, then runs gtmworks's own driver (`lib/engine/files.mjs` `deleteAgentFile`) against the same
Engine. `sh docs/engine-probes/library-writes/plugin.sh` (about two minutes once the sandbox image is built) runs the
plugin's routes and the driver's writes on the same pin with a Work sandbox (section 3). An answer that differs from the
one below exits non-zero. **Run both again at each Engine pin bump.**

| Question | Answer |
| --- | --- |
| 1. Which route writes a file into a profile's work folder, and what does it answer? | **None that the Library can use.** `POST /api/files/upload-stream` (multipart) answers 500, `POST /api/files/upload` (a data URL) 500 `Could not write file: [Errno 30] Read-only file system`. The ssh workspace's `POST /api/fs/write-text?profile=` writes text only (`FsWriteText.content` is a string, `web_routers/files.py` 1082, `ssh_workspace_fs.py` `write_text`), at most 8 MiB (`_FS_TEXT_WRITE_MAX_BYTES`), into a folder that already exists; with no sandbox it answers 403 `Path is outside the managed read boundary` (400 `Parent directory does not exist` on v0.23.0). A picture, a PDF or a spreadsheet cannot go through it. |
| 2. Which route makes a folder there? | **None.** `POST /api/files/mkdir` answers 500 `Could not create directory: [Errno 30] Read-only file system`; the ssh workspace has no mkdir (`ssh_workspace_fs.py` has `list_dir`, `read_bytes`, `inspect_file`, `stream_file`, `write_text`, `git_root`, `git_branch`). |
| 3. Which route deletes there? | **None.** `DELETE /api/files` answers 500 for a file and 409 for a folder, each `Could not delete path: [Errno 30] Read-only file system`; the ssh workspace has no delete. |
| 4. And in the generated images and videos folders? | **Delete works.** `DELETE /api/files` with `{path, recursive:false}` answers 200 with the path it deleted, and the file is gone from the Engine's disk; asked again, 404 `Path not found`. An empty folder is deleted (200); a folder that holds a file is refused, 409 `Directory not empty`, and keeps it. (Upload and mkdir work there too, 200, but the Library uploads only into the work folder.) |
| 5. How does each treat a path that climbs out? | `..` anywhere is refused, 400 `Path cannot contain '..'`, for delete and upload alike; an absolute path out of `/opt/data` is refused, 403 `Path outside managed files root`, and so is a link that points out of it. **A link inside `/opt/data` is followed**: asking to delete `images/inside-link.png`, a link to the profile's `memories/MEMORY.md`, answers 200 with the memory's path, deletes the memory and keeps the link (`web_server_files.py` `_resolve_managed_path` resolves before it checks the root). A folder that holds a link out of `/opt/data` cannot be listed at all (403). |
| 6. What size do they accept? | `upload-stream`: 100 MiB (`web_server.py` `_MANAGED_FILE_MAX_BYTES`), checked as the bytes arrive: one byte more answers 413 `File is too large` and nothing is kept. `write-text`: 8 MiB of text. The plugin's upload takes 25 MiB (section 3). |

# 1. What gtmworks builds on it

- **Delete in the generated images and videos folders** (`lib/engine/files.mjs` `deleteAgentFile`): the folder is listed
  first and the entry must be one it lists as its own: a listing leaves out every entry the Engine resolved somewhere
  else (#194's guard), so a link to another file is never named and the Engine never follows one for gtmworks. The
  driver's run (section 4 of the probe): a file is deleted; the link to the memory is `missing` and the memory is kept; a link to another file of the same folder (`alias.png` to `original.png`) is `missing` too, and both are kept; a
  full folder is `notEmpty`; the work folder and `..`, `/etc/hostname` and a `..` folder are `invalid` before the Engine
  is asked; a folder holding a link out of `/opt/data` is unreadable (`refused`) and nothing in it is deleted.
- **Upload, New folder and delete in the work folder** go to gtmworks's plugin (section 3), never to the Engine's own
  routes: `uploadAgentFile`, `makeAgentFolder` and `deleteAgentFile` with the root `work`.

# 2. Where it is in the Engine's source

- `hermes_cli/web_routers/files.py`: `upload_managed_file` (880), `upload_managed_file_stream` (935, through
  `stream_upload_to_path`, which writes a temporary file beside the target and removes it on every failure),
  `create_managed_directory` (956), `delete_managed_file` (966: `target.unlink()`, `target.rmdir()` unless `recursive`),
  `fs_write_text` (1082).
- `hermes_cli/web_server_files.py` `_resolve_managed_path` (431): refuses `..` (400), resolves the path with links
  followed, then refuses what lands outside the locked root `/opt/data` (403).
- `hermes_cli/ssh_workspace_fs.py` `SshWorkspaceFs`: the work sandbox's file backend, read and text write only.

# 3. gtmworks's plugin in the work folder (#1263)

Measured on 2026-12-03 on the same image, with this release's managed configuration, file-sync hook and plugin mounted as
`scripts/engine-template.yml` mounts them, and the install's own Work sandbox (`sandbox/Dockerfile`) holding the work
folder at `/work`, read-only in the Engine at `/opt/data/work`. The plugin (`lib/engine/gtmworks-plugin/library.py`) asks
the Engine for the profile's ssh workspace (`hermes_cli.web_routers.files._fs_backend`) and runs one short script there
over its ssh command, as `SshWorkspaceFs.stream_file` does: the folder asked for is entered first and must be exactly
`/work/<profile>/<folder>` once every link is resolved (`pwd -P`), and the change is made relative to it.

| Question | Answer |
| --- | --- |
| Upload | `POST /api/plugins/gtmworks/library-files?profile=&target=&folder=&name=` with the bytes as the body and a `Content-Length` answers 200 `{ok, path, size}`; the file is in the sandbox byte for byte, the Engine lists it on its read-only mount and downloads it back the same through `/api/fs/download`, and nothing is written on the Engine's disk. The bytes go to a hidden file beside the name and are linked to it only once all of them are there, so a cut upload leaves nothing. A name already there: 409 `exists`, and the first file is kept. A folder it does not have: 404 `missing`. |
| Its limit | **25 MiB** (26 214 400 bytes), the size the Library serves a download back at. Exactly the limit: 200. One byte more: 413 `{code: tooLarge, limit: 26214400}`, answered from the `Content-Length` before a byte is read, and nothing of it is kept. (A body longer than its `Content-Length` is cut at the byte that crosses it, and refused as cut, 400 `cut`, not as too large: `tests/agent-library-writes.test.mjs`, not the probe.) |
| New folder | `POST /api/plugins/gtmworks/library-folders` with `{target, folder, name}`: 200 `{ok, path}`, the folder is in the sandbox and takes an upload. A name already there: 409 `exists`. A ninth name, deeper than the Library opens: 422 `invalid`. |
| Delete | `DELETE /api/plugins/gtmworks/library-files?profile=&target=&folder=&name=`: a file, 200 `{kind: file}`, and it is gone from the sandbox's disk; an empty folder, 200 `{kind: folder}`; a folder that holds something, 409 `notEmpty`, and keeps it; a name it does not hold, 404 `missing`. |
| A path that climbs out | Refused for all three before the sandbox is asked, 422 `invalid`: `..` as the folder or the name, another Agent's folder by `..`, an absolute folder, a name with a slash or a backslash, a new name with a colon (one an Agent gave is deleted, #4615), a hidden name, and a target that is not a Company's or an Agent's profile. |
| A link out | A folder that is a link, to another Agent's folder or out of `/work`, is 404 `missing` for all three, and nothing is written where it points. A name that is a link is never deleted (404 `missing`) nor written over (409 `exists`). What the links point at is kept. (The Engine's own listing refuses a folder that holds a link out of `/opt/data`, 403, so the Library shows nothing of that folder until the link goes.) |
| The sandbox stopped | 503 `unavailable` for all three; the driver says `sandboxStopped`. |

- **A request's body is read in the endpoint's own task.** Under the dashboard's middleware, `request.stream()` read from
  another task (`asyncio.gather`, `asyncio.wait_for`) yields nothing, and the upload arrived empty (`cut`). The plugin
  feeds the sandbox from the endpoint's task and reads the sandbox's answer beside it (`library.py` `_run`).
- **gtmworks's driver on the same Engine** (`lib/engine/files.mjs`, section 5 of `plugin.mjs`): upload `uploaded`, and
  the Library lists it and downloads it back the same; new folder `made`, upload into it, a full folder `notEmpty`, its
  file and then it `deleted`; over the limit `tooLarge` before the Engine is asked; a link to another Agent's folder
  `missing`; `..` `invalid` before the Engine is asked.
- **Next's proxy** buffers at most 10 MB of a request's body for `proxy.ts` (`middleware.ts` before Next 16, #2955) by default and cuts the rest, so
  `next.config.mjs` sets `experimental.proxyClientMaxBodySize` (Next 16's name) to the Library's limit.
