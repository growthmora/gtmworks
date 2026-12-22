# Prototype: Screen notes (throwaway, never merged)

The question: does a mode that stays on feel right for many notes in a row, across screens? Omar tried it on 2026-12-22 and said yes to all three points asked: the bar at the top, the microphone that opens by itself after a spoken note, and picking that goes on after each save.

Open it from the repository's root: `python3 -m http.server 8800`, then `http://127.0.0.1:8800/prototype-screen-notes/index.html`. Under 720 px wide it is the phone. It sits over the approved layout (`design-reference-layout/`); `notes.js` and `notes.css` are all that is new.

Take from it the interaction, the bar, the box, the list and the words. Do not take the code: the voice is pretend, nothing is saved, states move by a timer, and its layer sits on the page, where the product's must move into an open modal window (ADR 0077). It has no keyboard picking, no picture, and only some of the states.
