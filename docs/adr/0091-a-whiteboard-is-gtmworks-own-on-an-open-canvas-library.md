---
status: accepted
date: 2026-12-25
---

# A whiteboard is gtmworks's own, on an open canvas library

People plan together in a mind map before anything becomes a Task or a Plan card, and gtmworks had no place for it (#5050).
This records what a whiteboard is built on and where it lives. It stands beside
[ADR 0045](0045-the-plan-board-is-an-add-on-container.md), which makes the Plan board an Add-on, and rests on home 3 of
[ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md).

## Context

- What is on a whiteboard is people's: who made it, who may see it, what they wrote on it. Hermes has nothing like it.
- An Add-on is a container that an Administrator installs. A tab every Member has cannot wait on an install, and a second
  container would hold nothing gtmworks's own server does not already have: the session, the Role, the database, a socket.
- The next tickets draw on a board as an Agent (#5051), put other things on it (#5052) and turn a node into work (#5053).

## Decision

1. **A whiteboard is a part of gtmworks itself**, not an Add-on: a tab of Work at `/c/<slug>/work/whiteboards`, rows in
   gtmworks's database (`whiteboards`, `whiteboard_items`), its own routes and its own socket on gtmworks's web server. No
   container, worker loop or paid service is added. ADR 0045 holds for what a Company chooses to install.
2. **The canvas is React Flow (`@xyflow/react`, MIT).** It pans, zooms, drags and draws the overview map. Its attribution stays
   on the canvas, no paid plan is bought, and none of its paid examples' code is copied. It is loaded by the page of an open
   whiteboard alone.
3. **gtmworks arranges the map itself** (`lib/whiteboards/layout.mjs`), paints its lines and its movement, and holds what is on
   it. The library is given positions; replacing it would touch the canvas folder and nothing that is stored.
4. **A board is private until its maker shares it**, and a private one is read by nobody else, an Administrator included. A shared
   one is read by every Member and changed by whoever may make a Task. Only its maker shares it or makes it private again.
5. **A board is a set of things, each with a kind.** The database keeps the kind as a word and its content as data, so a new
   kind changes no board that is there. What a kind holds is one file in `lib/whiteboards/kinds/`, how it is drawn one in the
   page's `canvas/kinds/`, each button one in `canvas/actions/`, each named on one list.
6. **One place on the server changes a board**: `applyChange` in `lib/whiteboards/server.mjs`, which ends in
   `public.whiteboard_apply`. The right is checked there, for the page and for an Agent's tools
   ([ADR 0092](0092-an-agent-draws-a-whiteboard-by-the-right-of-the-person-it-answers.md)).
7. **Two people at once: the last saved word stands, thing by thing.** A change is a short list of acts on single things, each
   numbered by its board, so people in different nodes both keep their work and an open page asks only for what came after the
   number it holds.

## Considered options

- **An Add-on like the Plan board.** Rejected: item 1.
- **tldraw or Excalidraw.** Rejected: tldraw's licence asks for payment or a mark in production; both are free drawing first,
  and a mind map that arranges itself would be written on top of either all the same.
- **A shared document (a CRDT such as Yjs).** Put off: it merges letters inside one node, which nobody asked for, and keeps the
  board as bytes that no database rule or later ticket could read.
- **A layout library (dagre, ELK, d3-hierarchy).** Rejected: a tree with sides, nodes put by hand and nodes of different sizes
  is about eighty lines, and none of them does all three.

## Consequences

- Words written in the same node by two people at the same moment are not merged: the last saved stays and the other sees it.
- Each release of React Flow is an ordinary update of a dependency, read for its licence and its attribution rule.
- The change in open pages is told from the process that serves `/api`. More than one such process would need the database to
  tell the others; until then a page catches up when it reconnects or changes something itself.
