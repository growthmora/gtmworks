---
status: accepted
date: 2026-12-22
---

# Screen notes stay in the install, and an Outside assistant files them

From Omar's decision of 2026-12-22 (vault decision 0227, a grill of fourteen questions in two rounds). The technical choices below are the thread's, open to change on his word. Not built yet; a spec carries it.

## Context

- A Member points at anything in gtmworks and says what is wrong, many times in a row. Omar's notes have to become tickets of this repository without a chat.
- This repository is public, and a picture of a Plan board shows a Company's plans and people.
- gtmworks is installed by others: their notes are not ours to receive.
- A raw note is not a brief. The findings door (`scripts/finding.mjs`) needs the file, the fix, the proof and the home, which takes an assistant that reads the code.

## Decision

1. **A Screen note is about people** (home 3 of [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)): who said it, who approved it. Its row is in gtmworks's database and its picture in the install's private storage.
2. **gtmworks sends notes nowhere.** It holds no GitHub key and names no repository. An Administrator's Outside assistant ([ADR 0051](0051-an-outside-assistant-acts-as-the-person-through-gtmworkss-gate.md)) reads the sent notes and writes back what became of them, through tools at `/mcp` that do what that Administrator could do on the screen. On Omar's install that assistant is Hermes, which files the tickets. On another install it is whatever its Administrator signed in, or nobody, and the list is then simply read on the screen.
3. **A picture never leaves by itself.** The assistant looks at it and writes what it shows, without a Company's names or data, in the ticket.
4. **The browser draws the picture from the page (SnapDOM, MIT), loaded when the mode opens.** Read on 2026-12-22 in headless Chromium: the approved Plan board drawings took 2.0 and 4.1 seconds the first time and 0.2 to 0.3 after, with hidden scrollbars as the only difference seen on the open card; a board inside a frame of our own address was captured from the page around it. So the picture is taken behind the person's words and never holds them up.
5. **The notes layer lives in the topmost open window.** A modal `<dialog>` makes everything outside it inert, a popover drawn over it included. Tried the same day: a layer beside an open modal took no press, and the same layer inside it did. The layer therefore moves into the window that is open and back out when it closes.

## Considered options

- **A GitHub key in the install.** Rejected: it is a secret on every install for one install's need, it would file a raw note with no brief, and it would send another Company's notes to a public repository.
- **Pictures in the public ticket, or in a private repository beside it.** Rejected for now: the first publishes a Company's data for good; the second adds a repository before we know that words are not enough. It is reopened if notes come back as "Still not fixed" for that reason.
- **The browser's own screen capture (`getDisplayMedia`).** Rejected: it opens the browser's sharing window, and choosing this tab first works in Chrome and Edge only.
- **A browser extension.** Out of the question Omar put: he wants it in the product.

## Consequences

- The Outside assistant's tools (ADR 0051 item 6) gain Screen notes. Its rights do not change.
- A note is only as quick as the assistant that reads it: when Hermes is stopped, sent notes wait, and the list says so.
- The Plan board's Automation feedback (#2595) is removed; Screen notes take its place.
