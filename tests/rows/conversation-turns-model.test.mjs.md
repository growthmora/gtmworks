file: `conversation-turns-model.test.mjs`
promise: The socket holder (lib/engine/turns.mjs) on the Hermes wire fake, a session's model no provider serves (#2103): a Conversation made on a model a provider stopped serving, after the Administrator makes another its Agent's model, is moved with the Engine's own `config.set` before Try again and its Turn answers on the new model in the same session; a session whose model is still served, one a person moved to another served model included, is sent as before, with no `config.set`; a message queued behind a Turn on the unserved model is deferred by the Engine and its own Turn runs on the new model; only the switched-on providers' list counts, so a model a switched-off provider still lists is not kept; a session the Engine moved to the Fallback model is allowed while that model is offered; a send refused for no model keeps a scheduled rate-limit retry waiting at its reset; a session already on the Agent's current model is sent even when no Provider catalog lists it (a custom endpoint)
promise; a send while no switched-on provider serves the Agent's different model is refused at once with cause noModel, nothing sent and nothing moved.
promise: What the Providers offer, and any model list, is read only for a session that is not on its Agent's model, and as a rate limit's retry is scheduled, for its check at the reset (#4379).
promise: A limit's retry off its Agent's model goes at the reset when what the Providers offer names its model, and waits for a press when that cannot be read (#4544).
runtime: 1 s
also guarded by: conversation-turns-send.test.mjs (a served model's Turns)
also guarded by, components/conversation.test.tsx (the model cause line)
also guarded by, model-failure.test.mjs (the refusal words)
decision: new (#2103)
decision, extended (#4379)
