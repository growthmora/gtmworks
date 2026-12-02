# Can the Library upload, make a folder and delete on the pinned Engine? (#1260)

**Only delete, and only in the generated images and videos folders.** The work folder, where a person would hand an Agent
its material, has no Engine route for any of the three: an install mounts it read-only into the Engine (#395), so the
Engine's own file routes answer `Read-only file system`, and the profile's ssh workspace, which reaches the sandbox that
holds it, writes only UTF-8 text into a folder that already exists. Upload and New folder in the work folder, and delete
there, are #1263: routes in gtmworks's plugin (ADR 0039). In the generated folders `DELETE /api/files` deletes a file or
an empty folder, and refuses `..`, a path out of `/opt/data` and a folder that still holds files; a link it is asked to
delete is resolved first, and **what the link points at is deleted**, so gtmworks deletes only what the folder's listing
shows as its own.

Measured on 2026-12-02 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the Company's work folder a volume of its own mounted
read-only at `/opt/data/work` as that file mounts it, its files owned by another user than the Engine's (the sandbox's).

Run it again with `sh docs/engine-probes/library-writes/run.sh` (about a minute, no Work sandbox). It asks the management
listener as gtmworks does, then runs gtmworks's own driver (`lib/engine/files.mjs` `deleteAgentFile`) against the same
Engine. An answer that differs from the one below exits non-zero. **Run it again at each Engine pin bump.**

| Question | Answer |
| --- | --- |
| 1. Which route writes a file into a profile's work folder, and what does it answer? | **None that the Library can use.** `POST /api/files/upload-stream` (multipart) answers 500, `POST /api/files/upload` (a data URL) 500 `Could not write file: [Errno 30] Read-only file system`. The ssh workspace's `POST /api/fs/write-text?profile=` writes text only (`FsWriteText.content` is a string, `web_routers/files.py` 1082, `ssh_workspace_fs.py` `write_text`), at most 8 MiB (`_FS_TEXT_WRITE_MAX_BYTES`), into a folder that already exists; with no sandbox it answers 400 `Parent directory does not exist`. A picture, a PDF or a spreadsheet cannot go through it. |
| 2. Which route makes a folder there? | **None.** `POST /api/files/mkdir` answers 500 `Could not create directory: [Errno 30] Read-only file system`; the ssh workspace has no mkdir (`ssh_workspace_fs.py` has `list_dir`, `read_bytes`, `inspect_file`, `stream_file`, `write_text`, `git_root`, `git_branch`). |
| 3. Which route deletes there? | **None.** `DELETE /api/files` answers 500 for a file and 409 for a folder, each `Could not delete path: [Errno 30] Read-only file system`; the ssh workspace has no delete. |
| 4. And in the generated images and videos folders? | **Delete works.** `DELETE /api/files` with `{path, recursive:false}` answers 200 with the path it deleted, and the file is gone from the Engine's disk; asked again, 404 `Path not found`. An empty folder is deleted (200); a folder that holds a file is refused, 409 `Directory not empty`, and keeps it. (Upload and mkdir work there too, 200, but the Library uploads only into the work folder.) |
| 5. How does each treat a path that climbs out? | `..` anywhere is refused, 400 `Path cannot contain '..'`, for delete and upload alike; an absolute path out of `/opt/data` is refused, 403 `Path outside managed files root`, and so is a link that points out of it. **A link inside `/opt/data` is followed**: asking to delete `images/inside-link.png`, a link to the profile's `memories/MEMORY.md`, answers 200 with the memory's path, deletes the memory and keeps the link (`web_server_files.py` `_resolve_managed_path` resolves before it checks the root). A folder that holds a link out of `/opt/data` cannot be listed at all (403). |
| 6. What size do they accept? | `upload-stream`: 100 MiB (`web_server.py` `_MANAGED_FILE_MAX_BYTES`), checked as the bytes arrive: one byte more answers 413 `File is too large` and nothing is kept. `write-text`: 8 MiB of text. No upload is built here, so the Library names no limit yet (#1263). |

# 1. What gtmworks builds on it

- **Delete in the generated images and videos folders** (`lib/engine/files.mjs` `deleteAgentFile`): the folder is listed
  first and the entry must be one it lists as its own: a listing leaves out every entry the Engine resolved somewhere
  else (#194's guard), so a link to another file is never named and the Engine never follows one for gtmworks. The
  driver's run (section 4 of the probe): a file is deleted; the link to the memory is `missing` and the memory is kept; a link to another file of the same folder (`alias.png` to `original.png`) is `missing` too, and both are kept; a
  full folder is `notEmpty`; the work folder and `..`, `/etc/hostname` and a `..` folder are `invalid` before the Engine
  is asked; a folder holding a link out of `/opt/data` is unreadable (`refused`) and nothing in it is deleted.
- **Nothing in the work folder.** The route and the screen refuse it; #1263 builds the three in gtmworks's plugin, where
  the write happens in the sandbox through the profile's ssh workspace and never on the Engine's disk.

# 2. Where it is in the Engine's source

- `hermes_cli/web_routers/files.py`: `upload_managed_file` (880), `upload_managed_file_stream` (935, through
  `stream_upload_to_path`, which writes a temporary file beside the target and removes it on every failure),
  `create_managed_directory` (956), `delete_managed_file` (966: `target.unlink()`, `target.rmdir()` unless `recursive`),
  `fs_write_text` (1082).
- `hermes_cli/web_server_files.py` `_resolve_managed_path` (431): refuses `..` (400), resolves the path with links
  followed, then refuses what lands outside the locked root `/opt/data` (403).
- `hermes_cli/ssh_workspace_fs.py` `SshWorkspaceFs`: the work sandbox's file backend, read and text write only.
