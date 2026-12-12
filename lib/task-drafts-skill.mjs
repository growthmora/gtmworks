// The rule that a draft has one copy, its Task's description (#2959, wish #2788): a locked shared Skill gtmworks writes
// whole into the Company's shared space (lib/shared-skills.mjs, ADR 0016), so every Agent loads it in every session.
// Karim found one post in three places (the Agent's question, the Task's description and a file in its work folder),
// edited the description, and could no longer tell which copy was the draft.
// What Hermes already tells a Kanban worker is pointed to, never restated: its work is done in its workspace, and a file a
// person wants is handed in with kanban_complete's artifacts (v0.23.0 agent/prompt_builder.py KANBAN_GUIDANCE, "Work
// inside the workspace" and "Deliverables").
export const taskDraftsName='task-drafts';
export const taskDraftsSkill=`---
name: ${taskDraftsName}
description: A draft's one copy is its Task's description
---
A draft for a Task on the board (a post, an email, a page, a script: any text a person reads, checks or edits before it is used) has one copy: the description of its Task, where people edit it. Two copies stop agreeing as soon as someone edits one, and then nobody can tell which is the draft. A draft a person asks for in a conversation, with no Task, stays in the conversation: make no Task for it unless they ask for one.

- Write the draft in its Task's description: give it as the body when you make the Task with kanban_create.
- Before you work on a draft again, read its Task again with kanban_show and start from the description as it is now: a person may have changed it since you wrote it, and their words are the draft.
- Keep no second copy of the draft: no file in your work folder holds the same text. When the Task's delivery is a file, make that file from the description once the work is done, and when you complete the Kanban task, hand it in as its protocol says for deliverables.
- In a conversation, name the Task, by its title and id, instead of pasting the draft a second time: its link is shown under the reply in which you made it. Quote only the line you are asking about.
- Never change this skill: gtmworks writes it whole, and it is locked.
`;
// The text an existing space holds, as this release keeps it. A Skill of the name the space held before the name was
// reserved (an Administrator could install a hub Skill called task-drafts for the Company) is not gtmworks's and keeps its
// text. No earlier text of this rule was released, so every held text is kept; a release that changes the rule replaces
// only the text the release before it wrote, as businessLinesSkillUpdated does.
/** @param {string} content */
export const taskDraftsSkillUpdated=content=>String(content);
// Whether a Skill of the name is gtmworks's own rule: its front matter is the one this rule has always had. One that is not
// (a hub Skill an Administrator installed before the name was reserved) keeps the name, so that Company's Agents do not
// get the rule; the first start says so in the worker's log (lib/shared-skills.mjs), and how the name is freed is open
// (#2983).
/** @param {string} content */
export const isTaskDraftsSkill=content=>String(content).startsWith(taskDraftsSkill.slice(0,taskDraftsSkill.indexOf('\n---\n')+5));
