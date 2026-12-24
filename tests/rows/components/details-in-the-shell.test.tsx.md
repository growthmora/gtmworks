file: `components/details-in-the-shell.test.tsx`
promise: The button that ends the top bar and the face of the Agent whose chat is open show and hide the one panel the page draws (#4548): the button is the mirror of the side panel's, in one place in every chat with the panel open or closed, and is gone where the chat has no details or there is no chat.
promise: The current Agent's face says what it shows, in each kind of chat, and any other opens its card, which gives way when its own chat is opened; a chat with no details still marks its Agent's face, which opens the card (#4548).
promise: Where the panel covers the chat, Escape, a press outside and Close give the focus back to whichever of the two opened it; and the panel leads to the Agent's page, its settings and a new private chat (#4548).
runtime: —
also guarded by: agent-details-button.spec.ts (the three chats on the app, and what the server draws)
decision: new (#4548)
