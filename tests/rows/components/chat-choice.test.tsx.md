file: `components/chat-choice.test.tsx`
promise: The control of one Conversation's model and thinking level (#5604) reads the Conversation once and the models only as its menu opens; draws the models by Provider and the levels the chosen one takes, none for a model without reasoning; opens nothing while a Turn runs; keeps the old value with the reason when a change is refused; and names both models in one line when the Conversation was moved.
runtime: 3 s
also guarded by: conversation-choice.spec.ts (the same control on the app)
decision: new (#5604)
