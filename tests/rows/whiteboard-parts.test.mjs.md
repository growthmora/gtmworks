file: `whiteboard-parts.test.mjs`
promise: What a whiteboard is put together from (#5050, ADR 0091): each kind of thing and each button is a file of its own on one list, the map's colours, sizes and room are design/whiteboard.md's and its stylesheet is written from it, and the canvas library is asked for by an open whiteboard's files alone.
runtime: 0.1 s
also guarded by: whiteboards.spec.ts (the script each page loads)
decision: new (#5050)
