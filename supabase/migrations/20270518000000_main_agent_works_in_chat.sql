-- #1128 (spec #1124, decision 0098): the main Agent's default instructions change (lib/company-profiles.mjs leadSoul): it
-- messages the Agent whose job it is in the Team chat, and in a person's private Conversation it does the job itself, with
-- sub-agents if it needs them; the sentence that made a Card from a private Conversation goes, and so does the approval
-- rule that has lived in the plugin's section since #1056. Each main Agent is checked once more, so one still holding a
-- default this release replaces gets the new one, and one its Owner rewrote keeps theirs.
--
-- Nothing is dropped: only the check flag changes, which the previous release reads the same way (ADR 0023).
update public.company_profiles set lead_soul_checked=false where lead_soul_checked;
