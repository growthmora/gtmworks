# Can an Agent open the file a Member attached to its Team chat? (#3255, 2026-12-13)

**Yes, at its copy in the Agent's own folder of the work folder; never at the path the Engine gives.** A Team chat file is
put on the Engine with `file.attach` (docs/engine-probes/team-chat-file.md), which writes it on the Engine's own disk,
`/opt/data/profiles/<profile>/attachments/<name>`, and the Engine's turn names a binary file by a place on that disk
(`~/.hermes/attachments/<name>`). The Agent's terminal and file tools run in the Work sandbox over ssh, which sees `/work`
only: an install turns the ssh backend's file sync off (`scripts/engine-managed.yml` `ssh_sync_files: false`, #393), and
the template mounts no part of the profile tree in the sandbox. So neither path exists where the Agent looks, and a DOCX,
a PDF or a picture sent in a Team chat could not be opened (the report of #3255: `ENOENT`). gtmworks now also writes each
file of the send, with the same bytes, into `/work/<profile>/attachments/<name>` through its plugin's guarded Library
upload (`lib/engine/gtmworks-plugin/library.py`, the write `generated.py` uses for a generated image), and the Run's words
end with that path (`lib/team-chat-words.mjs` `withWorkCopies`). The Agent opens it on its first turn.

| Part | Verdict | Why |
| --- | --- | --- |
| The path the Engine gives, before #3255 | **not openable** | The Agent's terminal on `/opt/data/profiles/<profile>/attachments/sample (1).docx` exits 9 (`unzip`: file not found); as the sandbox user, that path and `~/.hermes/attachments/sample (1).docx` are both absent, and the marker inside the DOCX never reaches the model (question 1). |
| The copy in the work folder | **byte for byte** | Each file of one send (two DOCX, one named `sample (1).docx` and one `تقرير الحملة (نهائي).docx`, and a text file) is in `/work/<profile>/attachments/` under the name the Engine kept, owned by the sandbox's user, its SHA-256 the one sent (question 2). |
| The Agent's read on the first turn | **yes** | In the Run whose words gtmworks builds, the Agent's terminal runs `unzip -p "<the path its words give>" word/document.xml` on each DOCX, in the sandbox, and its result holds each marker; the model's next call holds it. The command never names the marker (question 2). |
| What the page draws | **unchanged** | The stored message still opens with the `@file:` lines (the chips) and holds a text file's words under the Engine's `--- Attached Context ---`; with the Engine's blocks and gtmworks's block of copies cut, the words drawn are the Member's alone (question 2). |
| A name taken | **numbered** | The same name again is numbered by the Engine and the copy takes that name; the first copy keeps its bytes, and a second binary file lands beside it (question 3). |
| A copy that cannot be made | **staging fails** | With the sandbox stopped the staging answers `unreachable` and the chat gains no row (question 4). The sender starts a Run only on staging that attached, which `tests/team-chat-sends.test.mjs` guards; the probe does not call the sender. |

Measured on 2026-12-13 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, with the fake model of `engine-stack/`, the install's managed configuration
and file-sync hook, gtmworks's plugin mounted where the template mounts it, the Company's work folder read-only in the
Engine and the sandbox's own `/work`, and the install's own sandbox image (`sandbox/Dockerfile`) reached over ssh, as
`docs/engine-probes/library-writes/plugin.sh` stands them up. The files go through gtmworks's own code
(`lib/engine/turns.mjs` `attachTeamChatFiles`) and the Run's words are built as `lib/team-chat.ts` builds them. The fake
model runs one terminal command a line of the message names; the path in it is read back out of the words gtmworks
built, so the Agent uses only the path it is given.

Run it again with `sh docs/engine-probes/team-chat-file-read/run.sh` (about three minutes once the sandbox image is built).
An answer other than the recorded one exits non-zero. It is run again at each bump of the Engine pin, beside
`team-chat-file/run.sh`.

# 1. What this does not change

- **No Engine patch, no mount, no sync.** The profile tree is not mounted in the sandbox and `ssh_sync_files` stays false.
  The copy is the plugin's existing Library write, in the sandbox, as the profile's own ssh user, never through a link and
  never over a file already there (`library.py` `upload_script`: `ln -T`).
- **Only this send's files.** The bytes copied are the files the route validated for this send (`app/api/team-chat/route.ts`,
  the Member's role checked by `conversation_can_write`, a Viewer refused before anything is written); no path typed in the
  message is ever read or copied.
- **The Agent's folder only.** The copy lands in the Agent's own folder of the Company's work folder, the folder the Agent's Library
  shows, never another Agent's or the Company's shared space. A private Conversation's
  files are copied the same way since #4633 (`zip-read.md`, line 6).
- **No app storage.** gtmworks keeps no copy: the bytes pass through on their way to the Engine and the sandbox.

# 2. The run

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
run api: http://172.29.29.10:8642/health 200
management: http://172.29.29.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/team-chat-read.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
ag-cccccccccccccccccccccccccccccccc's Bot Chat: local-9e7c0d740b8c55b79b515bfc3a9358878e640a730db074e1c9e5960424f76217
managed terminal: backend: ssh  ssh_sync_files: false
1: file.attach answered {"name":"sample (1).docx","path":"/opt/data/profiles/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1).docx","ref_text":"@file:`profiles/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1).docx`"}
1: the Run completed; the Engine's own hint names ~/.hermes/attachments/sample (1).docx; the Agent's terminal on /opt/data/profiles/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1).docx answered {"output": "", "exit_code": 9, "error": null, "cwd": "/home/pn"}
1: as the sandbox user: /opt/data/profiles/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1).docx -> absent, ~/.hermes/attachments/sample (1).docx -> absent
YES 1-before: the path the Engine gives for a Team chat file (its own disk, or the hint's home path) is not in the Work sandbox, so the Agent's terminal cannot open it and the marker never reaches the model
2: attachTeamChatFiles answered {"state":"attached","refs":["@file:`profiles/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1)-2.docx`","@file:`profiles/ag-cccccccccccccccccccccccccccccccc/attachments/تقرير الحملة (نهائي).docx`","@file:`profiles/ag-cccccccccccccccccccccccccccccccc/attachments/brief notes.txt`"],"paths":["/work/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1)-2.docx","/work/ag-cccccccccccccccccccccccccccccccc/attachments/تقرير الحملة (نهائي).docx","/work/ag-cccccccccccccccccccccccccccccccc/attachments/brief notes.txt"]}
2: the sandbox holds /work/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1)-2.docx: sha256 3558e5dc036f0611cf372243c33556cfb734753cd699a596ff29664dc610e782 (sent 3558e5dc036f0611cf372243c33556cfb734753cd699a596ff29664dc610e782), owner pn
2: the sandbox holds /work/ag-cccccccccccccccccccccccccccccccc/attachments/تقرير الحملة (نهائي).docx: sha256 6939411eb9e1cb4c5f7d85ecb6d29d3f44d9a9f970684876b78faafb22668cfb (sent 6939411eb9e1cb4c5f7d85ecb6d29d3f44d9a9f970684876b78faafb22668cfb), owner pn
2: the sandbox holds /work/ag-cccccccccccccccccccccccccccccccc/attachments/brief notes.txt: sha256 8c5ca2decfbf6d6697f1d728ca19ba869409eb30bf9afc8b8fd472250411ab9d (sent 8c5ca2decfbf6d6697f1d728ca19ba869409eb30bf9afc8b8fd472250411ab9d), owner pn
YES 2-copied: each file of the send is in the Agent's own attachments folder of the work folder, byte for byte, under the name the Engine kept, at the path the words give
2: the Agent's terminal answered {"output": "<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>The launch code is sample-1910ffe2.</w:t></w:r></w:p></w:b
2: the Agent's terminal answered {"output": "<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>The launch code is arabic-8bd283cb.</w:t></w:r></w:p></w:b
2: the Run completed; the model's calls holding each marker: {"sample":2,"arabic":1}
YES 2-read: on its first turn the Agent's terminal, in the sandbox, opens each DOCX at the path its words give and extracts the marker, a name with brackets and one in Arabic included
2: the stored message opens with its @file: lines: true; drawn without its blocks: "Message from Mona: read both documents\nCALL terminal {\"command\":\"unzip -p \\\"/wor"…
YES 2-drawn: the chat keeps the @file: lines (the page's chips), the text file's words inline, and the words drawn are the Member's alone: the Engine's blocks and the block of copies are cut
3: the same name again answered {"state":"attached","refs":["@file:`profiles/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1)-3.docx`","@file:profiles/ag-cccccccccccccccccccccccccccccccc/attachments/second.pdf"],"paths":["/work/ag-cccccccccccccccccccccccccccccccc/attachments/sample (1)-3.docx","/work/ag-cccccccccccccccccccccccccccccccc/attachments/second.pdf"]}
YES 3-collision: a name taken is numbered, never written over: the first copy keeps its bytes, and a second binary file lands beside it
4: with the sandbox stopped, attachTeamChatFiles answered {"state":"unreachable"}; the chat gained 0 rows
YES 4-failed-copy: a copy the sandbox cannot take fails the staging and the chat gains no row; the sender starts a Run only on staging that attached (tests/team-chat-sends.test.mjs)
VERDICT: a Team chat file is opened by the Agent at the path its words give, on the first turn, from the pinned Engine and its ssh sandbox
```
