file: `agent-answers.spec.ts`
promise: With gtmworks closed, a reply in a private Conversation and one in a Team chat are each sent within ten seconds to every browser their person turned on and to no colleague's; with the chat on a screen of theirs to none, with the tab hidden again; with the switch in Settings off to none (#5081).
promise: The switch is right at 390, 900 and 1440 px and is the person's in each of their browsers; a later notification of a chat takes the place of the one before it, and pressing it brings the open chat to its newest message.
runtime: 60 s
also guarded by: agent-answer-push.test.mjs (the words sent, and to whom)
decision: new (#5081)

## Cases

| `agent-answers.spec.ts` "the switch is the person's, on from the start, right on a phone, a tablet and a computer, and kept for each of their browsers" | stays | New (#5081): "When an Agent answers" in Settings › Your account at 390, 900 and 1440 px, off in one browser and read off in another. |
| `agent-answers.spec.ts` "a private reply is told to both browsers of its person once gtmworks is closed, and not while the chat is on a screen" | stays | New (#5081): the built app, its own web server and two browsers of one person; a reply read as it came is sent to neither, a hidden tab's is, and the switch off stops it. |
| `agent-answers.spec.ts` "a Team chat's reply is told to the Member who wrote alone, and pressing it brings the open chat to its newest message" | stays | New (#5081): a colleague's browser is sent nothing, and the browser's own service worker replaces the chat's last notification and brings the open tab to its end. |
