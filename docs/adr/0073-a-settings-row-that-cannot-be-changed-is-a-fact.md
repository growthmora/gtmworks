---
status: accepted
date: 2026-12-21
---

# A settings row that cannot be changed is drawn as a fact

Omar on 2026-12-21, from issue #3986: Settings › Providers showed the Company's thinking level as Low / Medium / High
with a tick on Medium, which looked like a picker but could not be chosen.

## Decision

1. **A row drawn as a choice is a working control.** A settings row that offers values uses real controls (buttons or
   inputs with `role="radio"`, `role="checkbox"` or `role="switch"`), keyboard reachable, and changing it sends its
   request. A value a reader cannot change is never drawn as a list of choices with a tick, a disabled select or a
   chevron.
2. **A fact has its own look.** A value a reader cannot change is drawn with `FactRow` (`app/settings-page-parts.tsx`,
   `data-fact="true"`, `.fact` in `app/settings.css`): a quiet label, value and optional hint, with no hover, chevron,
   radio or check list. Members who are not Administrators read the Company's default thinking level and auto-archive
   this way.
3. **The Company's default thinking level is kept by gtmworks.** The Engine has no setting that gives a new profile a
   level, so `companies.default_effort` (`low`, `medium` or `high`; Medium until chosen; ADR 0036's exception for what
   the Engine cannot hold) is written by the Owner through `set_company_default_effort`. It reaches the new profile's own
   `agent.reasoning_effort` by construction: the Owner mark of the main Agent's Conversation carries it to
   `gtmworks_make_agent`, and gtmworks's own `provideProfile` writes it too. Changing the default offers once to apply
   the new value to Agents still on the old default, listing them with their overrides unticked unless chosen.
4. **A component test holds the rule.** `tests/components/settings-models.test.tsx` checks that every choice row of the
   default thinking level is a working radio, that the offer lists the Agents and applies only to the chosen ones, and
   that a non-owner reads a fact (`data-fact="true"`) with no radio, checkbox or check list. `tests/components/company-archive.test.tsx`
   checks the same for the Company auto-archive control.

## Consequences

- A phone tap on the thinking level saves at once; a new Agent made by the main Agent starts at that level.
- An Agent whose level was changed on its own page keeps its override when the Company default changes.
- A settings screen that needs a new read-only value uses `FactRow`, and any new choice row keeps a working control.
