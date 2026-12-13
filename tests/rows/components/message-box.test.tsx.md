file: `components/message-box.test.tsx`
promise: The composer sends once on Enter (Shift+Enter adds a line)
promise, keeps text and shows why on a failed send, retries with the same send key and gives a new text a new key, offers stop on an empty box while the Agent works, shows a sentence put in it focused, and speaks Arabic with the text keeping its own direction.
promise: (#81)
promise: When the server cannot reach the agent engine it keeps the text and says the message was not sent; a send the Engine had no room for stays in the box, says why, and Try again sends it once with the same key, a refusal of gtmworks's own has no Try again, and a double press sends one message (#877)
promise; on a phone the send arrow is a 28px circle with a 44px tap square.
promise: (moved from conversations.spec.ts, #218)
promise: The send arrow and the stop square fade their colour and size over 150ms on the reference's ease-out and give to 94% while held; an empty box's arrow does not.
promise: (#128)
promise: The composer fades its border over 150ms on ease-out and darkens it while its field has the focus.
promise: (#129)
promise: A typed "@" offers the Agents the Member sees with each face, name and the line under it, and "/" an Administrator's Commands; letters narrow it, a space or an email's "@" closes it, Arrow keys move and wrap, Enter or Tab pick with one space after, Escape closes and keeps the text, Enter sends only once the list is closed, the field carries `aria-expanded` and `aria-activedescendant`, and each menu closes the other; Arabic speaks the reference's words.
promise: (#154)
promise: A hold longer than 400 ms records until release and keeps the words at the caret, a click starts and a second click finishes, Escape and the cross cancel and insert nothing, the profile's own longest recording (the Engine's 120 seconds when it names none) stops it by itself, sending ends the recording, and the cross takes the "+" while 28 bars, the dot and the clock take the field, with the profile's listening language in the hint, named in the interface's own language, and left out with its separator when none was read, and the bars still under reduced motion; "Writing what you said…" stays until the words arrive with a space before them and the field focused, silence inserts nothing, and a refused microphone or an Engine with no speech-to-text provider says so under the box with the text untouched.
promise: (#160)
promise: Dictation's clock and wave start once the microphone is open: until then the bar says it is opening the microphone and no second is counted, and a stop before it opens says nothing was heard, starts no recorder and lets the late microphone go.
promise: (#3194)
promise: Ctrl+Shift+Space starts dictation in the box that holds the focus and stops it, the words landing at the caret as with the mic, a held key's repeats doing nothing, a box without the focus left alone, the one box started from anywhere outside it but never from a dialog drawn over it, a second box's press only finishing the box that records, and Escape cancelling; the recording mic's title names the shortcut, the last ten seconds count down in amber and are spoken once, and the mic's tip names the shortcut in English and Arabic, tied to the mic by `aria-describedby`, and is not drawn on a mic that cannot be used; each recording keeps the longest its own read answered, so an older read that answers late never shortens a newer one.
promise: (#1481)
promise: "/" lists an Administrator `/agent` alone, in English and Arabic, and opens nothing for anyone else or outside a Company (#1097, #1202).
promise: (#159)
promise: An early Enter (#1417) on text too large to send says why and keeps the text; one whose words were changed before hydration sends nothing and keeps the box; a reference picked with "@" goes after a command typed in the box, so it still runs as one, and before plain words; an undo of a picked reference takes its chip back with it, and a redo puts both back, and a chip taken off with its cross or Backspace is an undo step of its own that gives the chip back and keeps the words (#1501).
runtime: 4.5 s
also guarded by: conversations.spec.ts
also guarded by, lead-creates-agent.spec.ts (sending inside whole journeys)
also guarded by; engine-conversation.spec.ts (the route's answer when the engine starts nothing)
also guarded by; mentions.spec.ts (the list on the app)
also guarded by; dictation.spec.ts (recording and the route on the app)
also guarded by; dictation.test.mjs (the driver)
also guarded by; job-commands.test.mjs (the list itself)
decision: new
decision; extended (#218, #128, #154, #159, #160, #1481, #1501)
decision, the About a test quotes is the Engine's description, given as the screen reads it (#2317)
decision, extended (#3194)
