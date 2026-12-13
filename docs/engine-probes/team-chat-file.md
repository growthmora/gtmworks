# Does a Run started in a Bot Chat take a file with its message? (team chat spec #2076, ticket #2079, 2026-12-11)

**Yes, but by reference, never in the Run's input.** The Run API's door into a Bot Chat takes words only: an `input` made
of content parts, an image or a file part or even a text part alone, is refused `409 permission_denied` before the chat
is touched. A file reaches the turn the way a private Conversation's does: it is put on the Engine with `file.attach`, on
a management socket that resumed the Bot Chat, and the Run's words open with the `@file:` line the Engine answered. The
Engine reads the file from its own disk for that turn, and the chat keeps the line. So the file ticket of the spec is not
closed: its answer is "yes, in two steps", and the steps are the ones gtmworks already takes for a private Conversation
(`docs/engine-probes/conversation-socket.md`, section 18).

| Part | Verdict | Why |
| --- | --- | --- |
| A file as a part of the Run's input | **no** | A Bot Chat turn is admitted only when its message is a string (`gateway/platforms/api_server.py:2926`); any other shape falls through to the ordinary API admission, which refuses a session that is not an API one (question 1). |
| A file put on the Engine for a Bot Chat | **yes** | `file.attach` on a socket that resumed the Bot Chat writes the file under the profile's `attachments/` folder and answers `ref_text`, `@file:profiles/<profile>/attachments/<name>`; a second file of the same name is numbered (question 2). |
| The Run's words with that `@file:` line | **yes** | The Engine expands the reference on its own disk for the turn: a text file's words are in the model's call, and the stored message keeps the line and the words after it under `--- Attached Context ---`. It works after the socket that put the file there has closed (question 3). |
| An image | **as a file, not as a picture** | An image named by an `@file:` line is "binary file, not inlined as text", with its place on the Engine's disk (an Agent's read of it is not measured). `image.attach_bytes` stages an image for the next `prompt.submit` of a socket session, and a Run does not take it (question 4). |

Measured on 2026-12-11 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, with the fake model of `engine-stack/`. The Engine runs as the install runs it:
with the managed configuration and the `scripts/engine-ssh-sync-files.sh` start hook mounted where the template mounts them.
The hook edits the Engine's own Python before it starts, and only its terminal and configuration keys (`ssh_sync_files`
and where it is read); none of its replacements touches `file.attach`, the `@file:` expansion or the Run's admission, so
the answers below are not shown to depend on it, but they were measured with it. The probe makes the Bot Chat as
`lib/engine/bot-chat.mjs` does, starts each turn as gtmworks does, with `POST /p/<profile>/v1/runs {input, session_id:
<Bot Chat>}`, and puts files on the Engine on the management listener's socket (`/api/ws?ticket=`), as gtmworks's own
transport does.

Run it again with `sh docs/engine-probes/team-chat-file/run.sh` (about two minutes). It stands up the throwaway Engine
of `docs/engine-probes/engine-stack/` (#823), runs `team-chat-file/probe.mjs`, prints the lines in section 4 and removes
everything it made. An answer other than the recorded one exits non-zero. On a rootless Docker run it as
`STACK_PUBLISH=1 STACK_INTERNAL=0 sh docs/engine-probes/team-chat-file/run.sh`. It is run again at each bump of the Engine
pin, beside `team-chat-viewer/run.sh`.

# 1. What the Engine answered

Profile `alpha` is marked as a Bot and its Bot Chat is made as `lib/engine/bot-chat.mjs` makes it.

| Question | What was asked | Answer |
| --- | --- | --- |
| 1. A file in the Run's input | Four Runs in alpha's Bot Chat whose `input` is a list of one user message with content parts: a text part and an `input_image` part, a text part and an `image_url` part, a text part and an `input_file` part, and a text part alone; then the same words as a string and as a list whose content is a string | **Refused, every one of the four: `409 permission_denied`.** The two controls ran and completed. The chat gained rows only from them. The Run API takes an image or a file part for a session of its own (a Run with no session took the same image part), never for a Bot Chat. |
| 2. Where a staged file lands | `session.resume {session_id: <Bot Chat>, profile}` on the management socket, then `file.attach {session_id: <the socket's session>, name, data_url}` for `brief.txt`, again for `brief.txt` with other words, and for `picture.png`; `image.attach_bytes` of the same picture | **In the profile's `attachments/` folder, named by a path from the Engine's home.** `path` `/opt/data/profiles/alpha/attachments/brief.txt`, `ref_path` `profiles/alpha/attachments/brief.txt`, `uploaded: true`; the second `brief.txt` became `brief-2.txt` and the first was not written over. The folder is the profile's, shared by every chat of that Agent, not a folder of the session. The resume answered the socket's own session id, with `resumed` the Bot Chat's. `image.attach_bytes` wrote `images/upload_<id>.png` and answered no reference to put in words. |
| 3. The reference in a Run | A Run in the Bot Chat whose words open with `@file:profiles/alpha/attachments/brief.txt`, a blank line, then the message, with the socket that put the file there already closed; then the same with `picture.png` | **The Engine takes the file.** The Run completed. The stored user message is the words as sent, then `--- Attached Context ---` and the file's words in a fence (`📄 @file:… (5 tokens)`); the fake model's call held the words (1 of its kept requests) and not those of the second `brief-2.txt` (0). The picture was named, not shown: `📎 @file:… (image/png, 70 B) — binary file, not inlined as text. It is available on disk at ~/.hermes/attachments/picture.png. Use your tools to work with it`. |
| 4. An image staged for a prompt | `image.attach_bytes` answered `attached: true`; then, with the staging socket already closed, a Run in the Bot Chat with only words | **With the socket closed, a Run does not take it.** The Run completed; its model call held no note of the image in any kept request, and the stored message names none. An image staged on a socket waits for that session's next `prompt.submit` (`docs/engine-probes/conversation-socket.md`, lines 18.1 to 18.3). A Run started while the staging socket is still open was not tried. |

# 2. The source behind each answer

All paths are in the pinned image, under `/opt/hermes`.

- **Why a part is refused.** `/v1/runs` asks `_admit_to_live_bot_chat` whether the session is a Bot Chat first
  (`gateway/platforms/api_server_runs.py:878`), and that method returns `None` for any message that is not a string
  (`gateway/platforms/api_server.py:2926`: `if not isinstance(message, str): return None`). With `None` the Run is
  admitted as an ordinary API turn (`gateway/platforms/api_server_runs.py:881`, `_admit_run_to_authority`), which refuses a
  session whose source is not `api_server` or `bot_room` (`gateway/session_api_turn.py:178`, `RuntimeStoreError
  ('permission_denied')`). A Bot Chat's source is `cli`. The same parts are taken on a Run with no session
  (`gateway/session_api_turn.py:202`, `commit_api_images`), which is why a part is not refused for its kind.
- **Where `file.attach` writes.** `file.attach` (`tui_gateway/methods_prompt.py:1117`) stages the file under the session
  profile's `attachments/` folder (`tui_gateway/prompt_attachments.py:126`, `_profile_attachments_storage`; a profile may
  opt into a folder of the workspace instead with `attachments.storage`, which `scripts/engine-managed.yml` does not set), numbers a name that is taken
  (`:340`, `{stem}-{counter}{suffix}`), and answers the reference. The Bot Chat's resume on the management socket gives a
  socket session of its own (`resumed` names the chat), which is the `session_id` the method takes.
- **Who expands the reference.** A gateway turn expands `@file:` and the other references in its words before the model
  is called (`gateway/session_context_refs.py:23`, `expand_references`, the same `preprocess_context_references_async` a
  socket turn uses), within the turn's working folder, and appends the blocks under `--- Attached Context ---`
  (`agent/context_references.py:248`). The stored message is the expanded one.
- **Why `image.attach_bytes` is not taken.** It stages the image for the socket session's next prompt
  (`tui_gateway/methods_prompt.py:1028`); a Run in a Bot Chat is a turn of the gateway's own queue, not a prompt of that
  socket session.

# 3. What this means

- **The file ticket of the spec stays.** The answer is not "no": a Member's file can go with a Team chat message. It does
  not go in the Run's input. The ticket builds a Team chat message's file as a private Conversation's reference is
  built: put the file on the Engine with `file.attach` on the Bot Chat's resumed session, then open the words of the Run
  with the `@file:` line the Engine answered.
- **The folder is the Agent's, not the chat's.** Every file put this way sits in the profile's `attachments/` folder,
  beside the files of its private Conversations and on the Engine's disk for each of them (whether an Agent's tools reach it is not measured here, see
  the image note below). A name is numbered when taken, so two Members' `brief.txt` never overwrite one another, and the line the
  Engine answers is the only name to use. The ticket decides whether a file's name is a person's own word to hide.
- **The words of a text file are in the stored message.** The Engine keeps the expansion in the chat's message, under
  `--- Attached Context ---`. The page draws a message with its reference lines as a private Conversation's message is
  drawn (`lib/engine/sessions.mjs` reads the `@file:` lines out of a preview); the ticket checks the block under the line is
  hidden or folded too.
- **The Run's size is not the file's.** The file does not ride the Run, so the Engine's 10 MB request limit
  (`lib/attachments.mjs`, `maxRequestBytes`) is not the file's limit; `file.attach` copies up to 256 MB
  (`docs/engine-probes/conversation-socket.md`, section 18's row for any other file).
- **An image is a file here.** The model does not see it as a picture; the stored message names its place on disk, on
  the Engine (`/opt/data/profiles/<profile>/attachments/`), and nothing here measured an Agent opening it: under the
  managed configuration file sync to the Work sandbox is off, so the path the message names may not exist where the
  Agent's file tools look. The ticket measures an Agent's read of that path before it promises one. Measured since
  (#3255, `docs/engine-probes/team-chat-file-read.md`): the path is not in the sandbox, so gtmworks also copies each Team
  chat file into the Agent's own folder of the work folder and gives the Agent that path. That is the same
  question as for a private Conversation's non-image file. Whether that is good enough for a Team chat's image is the ticket's question
  for Omar, if he wants pictures seen by the model.
- **Not asked here.** What `session.resume` on the management socket does to a Bot Chat's turn already running there, and
  whether the plugin's own gateway client can put the file instead of gtmworks's socket, are the build's to prove on the
  fake Engine and on this stack.

# 4. The run

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
run api: http://172.29.66.10:8642/health 200
management: http://172.29.66.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/team-chat-file.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
alpha's Bot Chat: local-2e426a03df69ae2ae2502c803c1c31264fe2f2ce3d21a3f40e6b6d2f2778914f
question 1: an image part (input_image) -> 409 permission_denied
question 1: an image part (image_url) -> 409 permission_denied
question 1: a file part (input_file) -> 409 permission_denied
question 1: text parts only -> 409 permission_denied
question 1: the same message as a string -> ran completed; as a list with string content -> ran completed
question 1: the same image part on a Run with no session -> accepted, ran completed
question 1: the chat gained 4 rows, all from the two accepted Runs: ["Message from Mona: only words f4c62d87.","Message from Mona: only words f4c62d87."]
YES question 1-run-parts: a Run in a Bot Chat takes its message as words and nothing else: any input made of content parts (an image, a file, even text alone) is refused 409 permission_denied before it reaches the chat, while a string, or a list whose content is a string, runs
question 2: session.resume of the Bot Chat on the management socket answered a socket session of its own (resumed true, running false)
question 2: brief answered {"attached":true,"name":"brief.txt","path":"/opt/data/profiles/alpha/attachments/brief.txt","ref_path":"profiles/alpha/attachments/brief.txt","uploaded":true}
question 2: again answered {"attached":true,"name":"brief-2.txt","path":"/opt/data/profiles/alpha/attachments/brief-2.txt","ref_path":"profiles/alpha/attachments/brief-2.txt","uploaded":true}
question 2: picture answered {"attached":true,"name":"picture.png","path":"/opt/data/profiles/alpha/attachments/picture.png","ref_path":"profiles/alpha/attachments/picture.png","uploaded":true}
question 2: image answered {"attached":true,"name":"upload_w3_zn1db.png","path":"/opt/data/profiles/alpha/images/upload_w3_zn1db.png"}
question 2: on the Engine's disk: /opt/data/profiles/alpha/attachments: | brief-2.txt | brief.txt | picture.png |  | /opt/data/profiles/alpha/images: | upload_w3_zn1db.png
YES question 2-where-it-lands: a file put on a resumed Bot Chat with file.attach lands in the profile's own attachments folder, not in a folder of the session, and is named by a path to read from the Engine's home, `@file:profiles/<profile>/attachments/<name>`; a second file of the same name is numbered, never written over the first
question 3: the Run ended completed with the socket closed; the stored message: "@file:profiles/alpha/attachments/brief.txt\n\nMessage from Mona: what does the file say de208ff1?\nREPLY got it de208ff1\n\n--- Attached Context ---\n\n📄 @file:profiles/alpha/attachments/brief.txt (5 tokens)\n```\nthe brief says hello\n```"
question 3: the model's call held the file's words: 1 of its kept requests
question 3: the second file of the same name was not read: 0 of its kept requests
question 3: an image named by an @file: line: the Run ended completed; the stored message: "--- Attached Context ---\n\n📎 @file:profiles/alpha/attachments/picture.png (image/png, 70 B) — binary file, not inlined as text. It is available on disk at `~/.hermes/attachments/picture.png`. Use your tools to work with it (read or convert it, extract its text, or view/render it as needed); do not tell the user the file type is "
YES question 3-the-reference: a Run in a Bot Chat whose words open with the `@file:` line takes the file: the Engine reads it from its own disk, the model's call holds a text file's words and the stored message keeps the line and the words after it under "--- Attached Context ---", also with the socket that put the file there already closed; an image or another binary file is named with where it is on disk, "binary file, not inlined as text", on the Engine's disk (an Agent's read of it is not measured)
question 4: image.attach_bytes answered {"attached":true,"path":"/opt/data/profiles/alpha/images/upload_w3_zn1db.png","text":"[User attached image: upload_w3_zn1db.png]"}; the next Run ended completed; its model call held a note of the image in 0 kept requests; the stored message: "Message from Mona: after the staged image 2991065e."
YES question 4-staged-image: an image staged with image.attach_bytes waits for the next prompt.submit of that socket session, and a Run in the Bot Chat does not take it: the model's call holds no note of it and the stored message names none

VERDICT a file in a Bot Chat Run's input: no — the door takes words only; a Run whose input is made of content parts is refused 409 permission_denied, an image part included.
VERDICT a file with the message: yes, by reference — put the file on the Engine with file.attach on a socket that resumed the Bot Chat (it lands in the profile's attachments folder, a repeated name numbered), then open the Run's words with its `@file:` line; the Engine expands it for the turn and the chat keeps the line.
VERDICT an image: the same way, as a file — it is named with its place on the Engine's disk (an Agent's read of it is not measured), and is not shown to the model as a picture; image.attach_bytes is for a socket session's next prompt, and a Run does not take it.
```
