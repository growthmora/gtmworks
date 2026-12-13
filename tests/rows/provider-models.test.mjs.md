file: `provider-models.test.mjs`
promise: The models each Provider offers (#620, #939): with a Claude subscription and an Anthropic key, every model a switched-on Provider lists is listed with no switch and offered once to the chat's menu, the Company default and an Agent, a model an earlier version switched off on both is offered and written again, and the old switches are never read; a Manager reads the same lists; a subscription signed in only on an Agent's profile lists its models from there; a Provider the Company no longer holds offers nothing, a provider no Provider serves is never offered, and an unread Engine offers no choice; a model only a switched-off Provider offers is never written as the default or an Agent's own, and a model only a switched-off subscription lists is not offered through a key of its provider that does not list it, in the menu, on an Agent or as the Fallback model.
promise: A Provider the Owner switched off offers nothing, a subscription only once every account of it is off, and its models are still listed in its details (#619).
promise: A subscription an older version left on two Agents' own profiles, beside an Anthropic key, lists and offers a model only the second profile lists, once, and a profile it cannot read takes nothing away; alone, or fully connected, it reads no more model lists than before (#799).
promise, unread choices leave the Models part read, the Default's and each Agent's choices null; each Agent's choices come from its own read (#2997, #3020).
runtime: 0.3 s
also guarded by: supabase/tests/provider_models.sql (the old switches' table, kept unread, and Company isolation)
also guarded by, provider-models.spec.ts (the pickers through the app)
decision: new
decision, extended (#2997)
