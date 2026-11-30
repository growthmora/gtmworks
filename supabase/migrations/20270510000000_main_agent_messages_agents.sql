-- #1031 (spec #1017): the Handover is gone. Agents message each other from their team chats with the Engine's own
-- message_agent, and the main Agent's standing instructions say when to message another Agent and when to make a Card,
-- naming no Handover tool (lib/company-profiles.mjs leadSoul). Each main Agent is checked once more, so one still holding
-- the text this release replaces gets the new one, and one its Owner changed keeps theirs.
--
-- Nothing is dropped: the Handover's table, agent_handovers, and its functions stay, unread by product code
-- (tests/removed-off.test.mjs), until a removal spec Omar says yes to. Only a flag changes, which the previous release
-- reads the same way (ADR 0023).
update public.company_profiles set lead_soul_checked=false where lead_soul_checked;
