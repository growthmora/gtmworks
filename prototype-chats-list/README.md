# Prototype: the Chats side panel for daily use (throwaway, never merged)

The question: can a person who opens gtmworks 10 to 30 times a day see who needs them without scrolling? Omar approved it on 2026-12-23, with the Agent's face beside its name in every row.

Open it from the repository's root: `python3 -m http.server 8800`, then `http://127.0.0.1:8800/prototype-chats-list/desktop.html`, or `phone.html` at 390 x 844. In the browser's console, `postMessage('cl:play','*')` runs a minute of a working day, `postMessage('cl:quiet','*')` shows a day when nobody waits, and `postMessage('cl:agents','*')` shows 18 Agents. `shots/` has the main states.

Take from it the side panel (`#sidebar`), the phone's menu button and the details panel's width: sizes, order, words, colours and behaviour. `list.css` holds every new style and uses only the app's own tokens.

Do not take:
- the code of `list.js`: its data is made up, nothing is saved, and states move by a timer;
- the icon of `Leave a note`: the app's own is right, this one is older;
- anything outside the side panel, which is a frozen copy of the app from 2026-12-23.
