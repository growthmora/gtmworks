file: `components/settings-models.test.tsx`
promise: Subscription and models as components (#29; its Providers are company-providers.test.tsx): the default model is the Engine's list with the Owner choosing and every other member reading it marked; each Agent's model is chosen from its own profile's list, following the default again is a choice, and a member below Owner reads the value with no control; every Agent has sub-agents (#1055)
promise; each setting is a closed row showing its value (#2705), the default and Fallback pickers list the served models grouped by account with its state, named plainly and searchable, and a pick applies at once with a Saved tick and, when every Agent held one value before, an Undo toast, no confirmation; a side job's select shows "choose one" while the Agents differ or one was left unwritten, so the model shown before applies again; Thinking before answering lists Low, Medium and High with their lines.
promise, so no switch is drawn and the Engine's five settings wait under Advanced for each.
promise: Each "Each agent" row reads its model and its thinking level, and the default thinking level is the reference's read-only Medium with its line for every Role (#179).
promise: Speech-to-text and the Fallback model are marked at once with "Saving", held with no read of the page, and go back with their line when the save fails, a key's form opening again (#663).
promise: A save the Engine kept whose Company log row the database did not take says so instead of a success, offers the same save again, and an older save overtaken by a newer one still says its row is missing (#1545).
promise: The image backend (#1131) names the ChatGPT sign-in row in words, starts the picker on it when no Agent holds one, applies it to every Agent after the confirmation, shows what a member reads, and tells a Company with no backend what would add one, in both languages; a backend the Agents hold that the Company cannot use now stays in the current-value line with no checked choice and a blocked apply, and an Agent the Engine says cannot use the applied backend gets its own line with no success toast.
promise: The side jobs (#1262) are listed as the Engine describes them, a made-up one too, each saying the Engine chooses until a model is applied; an Administrator applies a model, or the Engine's choice after a confirmation, to every Agent through the one settings route, an Agent not written is named and a side job the Engine no longer has says so; a member reads each with no control, and an unread or empty description and an unread Agent each have their line, in both languages.
promise, choices that could not be read are said by their own pickers while each model and the sub-agent limit are drawn, and each Agent's picker reads its own choices once reached for, none before (#2997, #3020).
promise: A Company-wide Undo sends the Agents its apply wrote and the value it wrote them, and its toast names an Agent changed since, which keeps its own value, as no Agent left unwritten (#3204).
promise: After a partly failed Company-wide Undo, choosing its value again sends the same Undo narrowed to the Agents it left unwritten (and the whole Undo again after one that failed as a whole), never one it kept as changed, and any other choice drops it (#3218).
promise, from any control that applies the same setting (the Providers status action or the Fallback row), and a different choice drops it even when its own apply fails (#3218).
promise: A speech provider whose key is given elsewhere is a row only when it has one, with no key form of its own.
promise: A button that only turns a speech provider off says Turn off, and the toast says the same.
promise: An Agent that did not take the Company's new thinking level stays offered, and pressing apply again writes it alone.
runtime: 7.4 s
also guarded by: agent-models.test.mjs (the calls)
also guarded by, agent-models.spec.ts (the section on the app)
also guarded by, image-provider.test.mjs (the Engine route and the apply)
also guarded by, side-jobs.test.mjs (the side jobs' apply)
decision: extended (#2997)
decision, extended (#2705)
decision, extended (#3218)
