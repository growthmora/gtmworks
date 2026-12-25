---
status: accepted
date: 2026-12-24
---

# A press on an Agent's page is the message of the person who pressed, and never carries an Administrator's right

Spec #4560, stories 11 to 15 (#4565). A page an Agent wrote in its reply was a picture to look at; its buttons could not answer the
Agent. It is now drawn live in the reply, and a person can mark a spot on it.

## Context

- An Agent's page runs in a frame that may run scripts and nothing else: it asks for no address and reads nothing of gtmworks
  (#1489). It may still send a message to the page around it, and any script on it may do so by itself.
- Hermes Desktop has all of it (`inline-preview-directive.tsx`): the page's height, its colours under names of its own, and
  `data-hermes-send` on a button. There a widget's words go unseen, and a script may send them with no press: one person owns
  that program. Here several people share a Company, and a message speaks in someone's name.
- The words on a button are an Agent's, and a page or a file that Agent read may have put them there.
- In a private Conversation an Administrator's right is a mark on the session, written before each of their messages (ADR 0043).

## Decision

1. **Hermes's own names are the contract**: `data-hermes-send` on a `<button>`, 500 characters at most, and `--foreground`,
   `--muted-foreground`, `--accent`, `--border` and `--card`. A page made for Hermes Desktop works here. Its script call
   (`hermes.send`) does not: only a pressed button sends.
2. **The frame between the page and gtmworks is gtmworks's own code and decides what is a press** (`lib/agent-made-page.mjs`). It
   passes on a press only when gtmworks's own lines inside the page saw a real click on a marked button, known by a key no script
   of the page can read, and while the browser says a person has just pressed something in that page. One press a second is taken.
3. **A press is drawn in the chat** with its words, under the name of the person who pressed, and the page's name.
4. **The server writes it under a marker line, `[pressed on <page>]`**, as an Outside assistant's message has one (ADR 0051). It
   leaves no Administrator's mark for that Turn and takes off one that is there. gtmworks's plugin reads the line as each Turn
   begins and gives that Turn no mark, so one written meanwhile for the Administrator's own next message does not
   reach it (`gtmworks-plugin/presses.py`). The line is in the message, so Try again, Regenerate and a rate limit's retry keep it.
   Words a person edited are their own. The news of a Task made in a private Conversation starts a Turn of its own too, and its
   words are a worker's, so the plugin gives that Turn no right either (#4787), as no Turn the Engine starts by itself has
   (ADR 0085, item 7).
5. **A press starts nothing where the person could not write**: an archived or deleted chat, one whose Agent is gone, and a
   Viewer's press send nothing and say why. A press does not bring an archived chat back, as writing does.
6. **While a Turn runs, a press waits in the queue above the box**, and is never sent into that Turn as a steer.
7. **A marked spot is a quote in the message box**: the page, where on it, and the words there. The person writes under it and sends
   it themselves, so it is their own message, with their own right, and they see every word of it first.

## Consequences

- A page with no colours of its own is drawn on the chat's dark background, not on white paper. One that sets a background and no
  text colour can be hard to read; Agents are told which names to use (`gtmworks-plugin/surface.py`).
- Pages run as the chat is opened, each when it is scrolled near. Chrome runs such a frame in a process of its own; in a browser
  that does not, a page whose script never ends would hold the tab.
- A browser without `navigator.userActivation` (Safari before 16.4, Firefox before 120) takes no press.
- Each bump of the Engine pin runs `docs/engine-probes/page-press/run.sh` again: the hook and the message it is given are the Engine's.
