file: `agent-routines.test.mjs`
promise: The Routines contract against the fake Engine (#31): two Agents' Routines made, listed, paused, resumed, rescheduled, run now and deleted, each request naming that Agent's own profile, one Agent's list never holding the other's, and another Agent's Routine id refused before the Engine is asked (the Engine acts on whichever profile holds an id).
promise: A schedule that is not a plain cron expression, an empty prompt and a profile that is not an Agent's are refused.
promise: Settings' module: every change's whole log row checked by the database before the Engine and logged once, a failed log write tried again under the change's own key (a write whose answer was lost is still one row)
promise, a create whose answer was lost found in the profile's list and answered done (never made twice)
promise, and one that still fails after the Engine changed answered done (never a second create) with `logged: false` and said in the server log, an Agent still on the Company's shared profile reaching no Routine, a Contributor or Viewer changing nothing, an Agent hidden from the reader not found.
promise: A Routine asked for in chat is made in the Agent's own profile with the `cronjob` toolset every Agent is offered (ADR 0018)
promise, read back from its toolsets, and none on a profile not offered it.
promise: The three schedules Settings writes read back in English and Arabic, in the Routine's own zone.
promise: An Agent's details (#205) read that one Agent's own Routines, and an Agent hidden from the reader or still on the shared profile is missing.
promise: An add asking for the team chat (#1824) makes the chat first and creates the job already holding `deliver: bot-chat` in that one create call, logged as the add and the delivery on, while one cleared makes it with `local` and one whose chat cannot be made is still made with `local` and only its add logged; a create whose answer was lost is found by its delivery too, never an identical job made with the other destination, and a create the Engine kept without the delivery asked logs the add alone; a Contributor is refused before the chat is made or the Engine asked.
promise: A Routine's text and name, its own model and its own Skills (#1258) written to its own job only when given and read back, a change the Engine answered without not kept, the Agent's own model and Skills written as none, a legacy `skill` read as one Skill, another Agent's Routine never named; through Settings' module each checked by the database first (a Contributor's refused before the Engine is read)
promise, a model the Company's Providers do not offer that Agent and a Skill the Agent lacks refused before anything is written, a change to what it holds writing nothing, the next run using the job's text, model and Skills, and each change one log row with what changed.
promise: Run now on a run longer than any request (#1356) answered done as soon as the Engine lists the new run, while the run goes on to its end; a second press while it runs busy; an answer lost after the run started answered done; an Engine that neither answers nor lists a new run answered unreachable, with nothing run, and a run history that cannot be read is no baseline: the press is not sent.
promise: A Routine's run is found only under the job its address names, read by the Agent's own profile alone, with its prompt, its steps as a reply draws them and the text it ended with; a session that is no run, one of another Agent's job, a reader not shown the Agent and an Agent still on the shared profile are all refused, a history the Engine cannot answer is unreachable and never "no such run", a run still going has no final text yet, a failed run with no text is failed, and a run whose session does not hold the prompt says it is unavailable (#1825).
promise: A Routine whose stored title now matches public.secret_like still pauses, resumes, renames and deletes, each database call told the title is stored and a rename's new name (or a create's title) told it is new; the fake Engine records those RPC arguments, and the Activity row keeping the title out is proved in supabase/tests/agent_routines.sql (#2020).
promise; the toolsets a profile is offered are the managed list and gtmworks's plugin's own, which every install loads (#2939).
promise: A Routine's earlier runs are read past the newest ten to the first the Engine holds, each once and told as it ended, and an earlier plugin that cannot read on says so.
runtime: 2 s
also guarded by: settings-routines.spec.ts
also guarded by, supabase/tests/agent_routines.sql
decision: new (#31)
decision, extended (#2020)
decision, extended (#2939)
