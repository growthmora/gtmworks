# The Conversation itself: approved designs

Approved by Omar on 2026-12-04 (first round in Open Design, project "gtmworks — The Conversation itself (v1)"). It is the reference for the build tickets of spec #1460, a private Conversation's Turns on the Engine's socket. `design-reference/`, `design-reference-card/` and `design-reference-orb/` stay the reference for every other screen.

Open it: `python3 -m http.server -d design-reference-conversation 8800`, then `http://127.0.0.1:8800/index.html`. Each file is self-contained: a working screen, then a gallery of states, each at 1440 and at 390. English and dark only (vault decision 0113). Nobody edits it; `(cd design-reference-conversation && sha256sum -c SHA256SUMS)` proves it. A change needs a new approval.

| File | States | Design ticket | What it is the reference for |
| --- | --- | --- | --- |
| `1-box-draft-attachments.html` | 22 | #1467 | The box: the kept draft, attachments of every kind, paste, drop, a linked Conversation |
| `2-commands-skills-search.html` | 28 | #1465 | "/", "@", help and search: commands, Skills and Agents, what each Role may run |
| `3-steer-queue-shelf.html` | 26 | #1463 | Steer, the queue panel and the shelf |
| `4-voice.html` | 35 | #1471 | Dictation by a shortcut, Read aloud, a Member's voice preferences, a live voice conversation |
| `5-reading-a-reply.html` | 41 | #1464 | Reading a reply: Markdown, thinking, Steps, cards, previews, a question, a Permission request |
| `6-acting-on-a-message.html` | 27 | #1466 | Copy, Regenerate, edit and rerun, Branch, reactions |
| `7-conversations-list.html` | 22 | #1469 | The Conversations list and moving inside a long Conversation |
| `9-projects-floating-box.html` | 24 | #1472 | Projects, IDEA.md, importing a session, the floating box |

`NOTES.md` holds the designer's decisions for each round, with the reason. `PROPOSALS.md` lists every component, icon and word that is new to the product; Omar's approval accepts them as drawn. No token was added: each file carries the product's own tokens inside it.

One line differs from the Open Design project: a CSS comment in `3-steer-queue-shelf.html` named the repository's owner, which this repository writes in `lib/repository.json` alone, so the comment now says only the commit. Nothing drawn changed. The designer's brief and its separate tokens copy are not kept here: the brief named paths on the build host, and the copy repeated what each file already holds.

## Where this copy is not the rule

The files are kept exactly as approved. The spec decides wherever it differs, and a built screen does not copy these:

- **Words in Egyptian Arabic.** The files are English. Each build ticket writes its strings in both message catalogues, worded as `design-reference/` words the product.
- **Command names.** The commands drawn are examples. Which command a Role sees is the written Roles file of ADR 0046, and a command on a setting family still locked (`/model` among them) stays hidden until its group opens the lock.
- **The word "project"** in `9-projects-floating-box.html`. `GLOSSARY.md` avoids it for a Business line. The word for a person's group of Conversations around a folder, and its Arabic, is not chosen yet: its build ticket asks Omar before it names anything.
- **Who pays for live voice.** `4-voice.html` writes "Billed by the minute on the Company's own OpenAI key" and names "OpenAI Realtime". That is the designer's assumption. The engine and who pays are Omar's, and not decided.
- **Importing a session.** The file draws any `.json` or `.jsonl` session with Hermes Desktop as the sample's source. The spec names Claude Code and Codex sessions; the format list is the Engine's.
- **Not drawn:** `/pet`, `/wake`, `/battery` and "copy the session id". They were not in the brief's list.
- **The demo's script is not the behaviour.** Each file's working screen runs on a small script with fixed answers and timers. It shows how a state looks and moves, not how the product keeps a draft, a queue, an undo or a running Turn; those are the spec's and its tests'. Review of #1555 named faults in that script (a draft carried to another Conversation, Stop and Undo reaching past their own row, a dialog that does not hold keyboard focus, an import that restarts after Cancel). They are left as approved. What they describe is required of the built screen: a modal dialog or phone sheet holds focus and gives it back, a draft belongs to its Conversation, and Stop, Undo and Cancel act only on the thing they name.
- **What a preview cannot do.** No microphone, no live voice engine, no real work folder: dictation writes a fixed sentence, Read aloud uses the browser's voice, and the Agents' answers are written ahead.
