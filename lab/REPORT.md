# The parts no fault hunt had driven: what breaks, and what was done

First version, 2026-12-23. The work goes on; this page is kept current. Everything was tried on the local app with demo data, the fake Engine and a real browser. A fault is called "reproduced" only when it was seen to happen, and one marked fixed has a test that fails without its fix.

## Faults, the costliest first

| # | What a person met | Now |
|---|---|---|
| 1 | **A Screen note kept a secret of the screen it was left on.** The picture hid passwords, keys and one-time links, but the note's name and markup held them in plain text, for every Administrator and their Outside assistant to read. | Fixed, #4550 |
| 2 | **Dictation lost words.** Words typed while the spoken ones were being written vanished. Words dictated while a message was going out, before a second recording, or in a chat left meanwhile were dropped. Scrolling a phone's page threw the recording away. | Fixed, #4554, waiting to merge |
| 3 | **A Screen note lost what a person wrote.** Back, Send, Close and a slow save each dropped the open note. Two presses on Save saved it twice. A failed answer's words were forgotten. | Fixed, #4556, waiting to merge |
| 4 | **An Outside assistant was told untrue things when gtmworks could not read its own database**: "Company not found", "This person is a Viewer", or that its sign-in was no longer valid, which makes the person sign in again. | Reproduced, being fixed |

## Being looked at next

Read in the code and not yet reproduced: Project ideas saved over a newer one, an exported or imported Agent, forgetting notes in an Agent's memory, search when a source could not be read, voice settings from two tabs, control of the Agent's Screen by two people, and dictation in the Plan board.

## Tried and found sound

- **Outside assistants**, with a real MCP client: all 29 tools with normal and hostile input. The same call twice with one key makes one Card. Another Company's Agent or Card, a wrong id, half a call, a message over the limit and a 30 MB body are each refused in plain words, and nothing of another Company was let through.
