---
status: accepted
date: 2026-11-24
---

# An Agent hands a file in its reply by a MEDIA line in its own work folder

Issue #708. An Agent made a PDF report in its work folder and could only quote its path; asked for the file, it turned the report into nine JPGs and replied with nine `MEDIA:` lines, which the chat showed as raw sandbox paths.

## Context

- gtmworks reads a reply from the Engine's Runs API (`lib/hermes.mjs` `readRun`), which rewrites nothing: a `MEDIA:<path>` tag reaches gtmworks as text (`docs/engine-probes/work-sandbox-ssh.md` §4, row 8c).
- The Engine's own `api_server` platform hint tells the model that image `MEDIA:` tags are inlined and other files are not. That is untrue for the Runs API, and it is why the Agent turned a PDF into images.
- An Agent's work folder is `/work/<profile>/` in the Company's work sandbox (ADR 0018), and the Library already reads one file of it through a guarded download of at most 25 MB (`downloadAgentFile`: the work root only, the folder listed first, every path part a plain name).
- A person's files already have a home: `conversation_attachments` and `channel_attachments`, bytes in the place's private folder of the `creatives` bucket, served by `/c/<slug>/files/<place>/<id>`, which shows a raster image inline and downloads anything else.

## Decision

- **The Agent names a file by a `MEDIA:` line**, the Engine's own convention, with the file's path in its own work folder: `MEDIA:/work/<profile>/<path>`, or a path relative to that folder. A path from a folder may hold spaces up to its file's extension; words after `MEDIA:` that name no file are no tag. Every Run gtmworks starts carried one instruction saying so, last in its instructions (the Hermes driver's `withFileDelivery`), until #1916 removed the contract's start with the Run methods only a private Conversation used: gtmworks starts its remaining Runs with `startRun`/`startSessionRun`, which carry no such note, and a Turn on the socket takes no instructions (#1473). The reader below is unchanged: a file is attached by its `MEDIA:` line, whatever told the Agent to write one.
- **gtmworks reads the tags of a finished Run** (`lib/reply-files.mjs`) before it closes the Run: each tag is resolved inside that Agent's own work folder only and read through the Library's guarded download, its bytes are written to the place's folder at a path built from the Run (`reply-<md5 of the Run>-<n>`), and every tag leaves the text. At most ten files go with one reply.
- **The close stores the reply with its files** (`close_conversation_run` and `close_channel_run`, each with an overload taking the files): rows of the same files table a person's messages use, linked to the Agent's message, at paths the database builds itself. A reply of files alone is a whole reply. A closer that runs again writes the same bytes to the same paths and stores nothing twice.
- **A tag gtmworks cannot serve is never shown.** A path outside the Agent's own folder (the Engine's files, `..`, a hidden name, another Agent's folder), a file that is not there, an empty one, one past 25 MB or past the tenth is kept by its name alone on the message (`missed_files`, at most twenty), and the reply says that file could not be attached. A tag still in any reply's text when it is shown (a reply kept before this decision, a handover's words) is taken out and named the same way, and a Card note's reply keeps the file's name in place of its tag.
- **The reply shows its files as a person's message does**: the same file chip, on the Agent's side, with a raster image drawn as a thumbnail above its chip. The Agent's details "Files" tab lists them with the Conversation's other files.

## Considered options

- **Read the tag in the Hermes driver and return files on the engine contract.** Rejected: a reply of files alone would read as an empty, failed reply to every reader that hands no file on (handovers, Card notes), and a file is only kept where a reply has a place to keep it. The convention is gtmworks's own now, so its reader is too.
- **Tell the Agent to put files in a special folder that gtmworks sweeps.** Rejected: the Agent cannot say which reply a file belongs with, and a file made for itself would reach the person.
- **Give the Agent a gtmworks tool to attach a file.** Rejected for now: the Engine already writes `MEDIA:` tags by its own habit, and the tool would still need the same guarded read.

## Consequences

- A start the release before this one sent without the note, whose answer was lost, was retried under the same key by replaying the earlier body, which Hermes replayed; that replay went with the contract's start (#1916), along with the note.
- A handover's answer and a Card note's reply hand no file on yet: their tags are named as files that could not be attached, or by the file's name in a Card note.
- The Agent's details "Files" tab lists the files of the reader's own Conversations and, since #715, the files the Agent handed over in a channel the reader is a Member of, named for that channel.
- A reply of files alone keeps an empty text, which a later Run's history carries as an empty turn, as a person's message of images alone already is.
- A file kept for a Run whose close then failed is left in the bucket with no row; the next closer writes the same path again.
- A person's own send keeps its 20 MB limit; the tables now take up to 25 MB for a file an Agent hands over.
- Since #1141 a tag may also name a video the Engine generated for the Agent, directly inside the profile's own
  `cache/generated/videos` (the path `video_generate` returns), read through the Library's `videos` root with the same
  guards; the instruction says so. A start sent with the note before that line is replayed the same way: the driver
  sends each earlier body in turn, that note first and then none.
- Since #1190 a tag may name an image the Engine generated for the Agent the same way, directly inside the profile's own
  `cache/generated/images`, read through the Library's `images` root; the instruction names that folder. A retry sends
  the earlier notes newest first (the one before #1190's line, then the one before #1141's), then none.
- Since #1319 a bare path in the Agent's own work folder (`/work/<profile>/<path>`, written with no `MEDIA:` tag, alone
  on a line or inside a sentence) names a file as a tag does: on DeepSeek the Agent named every file but images by its
  bare path, 5 replies of 5, though the note says otherwise, and the promise that a file is never shown as a path cannot
  rest on one paragraph a model may not follow. Every reader of a reply's tags reads it (`takeFileTags` with the Agent's
  profile: a Conversation, a Card's note and comments): the same guarded read, limits and chip, each path named once with
  its tag. The live reply while it is written hides a path in any Agent's work folder, since the page holds no profile
  and that view serves no file. A path on a line of its own leaves the text, one inside a sentence leaves the file's name, and one to a missing
  file is named as not attached. It gives nothing new away: every file of that folder is already open to the same person
  in the Agent's Files. A path outside that folder, a relative one with no tag, and one inside a fenced code block (code
  the Agent shows as it is, which a rewrite would change) are left as written. With no tag to say a file was meant, a
  bare path is read more strictly than a tag's: it crosses no comma, semicolon or dash, and with a space in it needs a
  real extension, so a folder named before more words is no file. A tool to hand a file is still not built:
  it too would rest on the model calling it.
- Since #4445 a Team chat hands over the files its Agents name, as a private Conversation does: the same reader
  (`lib/reply-message-files.ts`), each message read with the folder of the Agent that wrote it, and one route by the
  file's key under its message, open to whoever may read that chat, a Viewer included, and checked on every request. The
  chat's readers are more than one person, so a file of the Agent's `attachments/` folder, where its people's private
  images (and since #4633 every file they send) lie too, is named as not attached there and never served; the Agent is told
  why with the next message, and to copy it out of that folder first.
- Since #4445 a line that is only a file's name (a list mark, bold or backticks round it allowed) names a file too, in
  both kinds of chat, when the reply gives a full path above it in the Agent's own or the Company's shared folder: a
  model that wrote one path names the next files alone, "in the same folder". It is looked for in the folder of the
  nearest full path above it by one listing of that folder, and is a file only when the folder holds it: otherwise the
  line stays as written, with no word of a file that could not be attached, since the Agent may only be talking about
  one. A listing that fails or takes over two seconds leaves the words. Such a file's number comes after those of the
  tags and full paths, so the address of a file already handed over does not move.
- Since #4549 (Omar, 2026-12-23) a file is handed over in every way a model writes one: a Markdown or HTML picture, a link, the
  tag in bold, in brackets or in small letters, a `file://` or `sandbox:` address, the Engine's own `/opt/data/work`, and a
  code block that holds only paths. A tag beside a tool call hands its file over with the reply that ends the Turn (`earlierFiles`). A
  Routine's run page hands files over too. What a file may be read from is unchanged. Its size, or why it cannot be opened,
  is asked for when its chip is on the screen, by the folder's listing alone. As the next turn starts the plugin tells the Agent
  which files did not arrive (`handed.py`), read from the reply and the folders again: nothing is kept.
- Since #5772 a Card hands over a file of the Company's shared folder that an Agent named on it: in its summary, a Run, a
  comment, or handed in with `kanban_complete` or `kanban_request_review`. Until then only a Conversation did (#2481), on the
  ground that a Card's readers are not the shared folder's; but the Agents work in that folder, so nearly every file they
  handed in could not be opened, and since #4445 a Team chat hands the same files to all its readers. What guards it is
  unchanged: only the shared folder of the Card's own Company, only a file the Card lists for its reader, never a copy in an
  Agent's `attachments/` nor another Agent's own folder, 25 MB at most, and nothing lists that folder from a Card.
- Since #5772 a relative path an Agent writes on a Card, in backticks or alone on its line, with a folder and an extension,
  names a file when it is there: looked for in the Agent's own folder, then in the Company's shared one, by #4445's listing
  (`lib/held-files.mjs`). A name alone, or in backticks inside a sentence, is looked for in the folder of the nearest path
  before it. One that is not there stays as written, with no word of a missing file, and a slow or failed listing leaves the
  words. Only the open Card asks for these listings: the Library's Task files list the files named by a tag, a full path or
  a hand-in, the shared folder's too, and not these, as each would take a listing for every Card of every board. A person's
  comment is never read so. A chat's reply is read as before.
