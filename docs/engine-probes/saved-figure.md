# Can gtmworks's plugin call a Company's own App with no model, and know a tool that only reads? (#5940)

**Yes, through the Engine's own tool registry, by the name of the App's tool, in the profile of an Agent that holds the App. The
mark its maker gives a tool that only reads is known there too. A signed-out App is told apart from an answer, and answers nothing
that could be taken for a number.** Measured on 2027-01-01 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with `mcp-server-odoo` 0.9.0 over Odoo 19 and an OAuth App of the probe's own.

Run it again with `sh docs/engine-probes/saved-figure/run.sh`: it stands up the throwaway Engine of
`docs/engine-probes/engine-stack/`, prints a line for each answer below and removes everything it made. An answer other than the
recorded one exits non-zero.

# 1. What the Engine answered

| Asked | Answer |
| --- | --- |
| An App just added | no marks and no tool, until the gateway's own pass connects it; 79 s later it answers, with no Run made |
| A read tool of the App, by its registry name, on no allowlist | the source's count: 7 |
| The same through `ctx.call_mcp` | refused: the plugin "is not allowed to call MCP server", because an allowlist names each App beforehand and a Company's own App has a name nobody knew |
| A total the source itself works out (`aggregate_records`) | one group, 7, and no more to come |
| The marks, in the profile that holds the App | `search_records` and `aggregate_records` only read, `create_record` does not |
| A tool whose maker marked nothing | not marked as only reading, though it answers |
| The marks and the tool, in a profile without the App | none, and no tool |
| One more row in the source | 8: the figure moves by exactly one |
| An OAuth App nobody signed in to | no marks, no tool |
| The same, signed in to | it answers |
| The same, signed out at the vendor | the first call is an error with `needs_reauth`; from the next one the marks are still known and the tool is gone |
| Odoo's key taken back | the App's own error three times, then the Engine pauses the App for about a minute for everyone who calls it |
| The Engine started again with both Apps signed out | no marks, no tool |
| Sessions made in the two profiles | none |

# 2. What gtmworks's plugin does with it

- **The profile is the reader's.** A call runs in the profile of the Agent whose sign-in reads the figure
  (`gtmworks-plugin/figure_ask.py`), so an App is asked with the sign-in that Agent already uses.
- **Only a marked tool is asked.** `mcp_tool_annotations` gives `readOnlyHint`; a tool without it is refused when the figure is
  proposed and again at every reading. The mark is the App's own word. An App that lies about it is an App an Administrator
  connected.
- **No mark and no tool is "signed out, or still starting".** The Engine does not tell the two apart after a restart, so gtmworks
  says both, and never a number.
- **The App is not asked again at once when it refuses.** Three refusals in a row pause it for the Agents too, so a figure that was
  not read waits for the plugin's next round.
- **The answer is a text with JSON in it.** The registry hands back `{"result": "<the App's answer>"}`, seldom with
  `structuredContent`, so the plugin reads the number at the figure's own path in that text, as a `Decimal`.

# 3. What was not used

- **`ctx.call_mcp`**: it needs each App named in `plugins.entries.gtmworks.mcp_allowlist` (`scripts/engine-managed.yml`), which
  stays what it was: the three Apps of the page's five figures.
- **A Routine or a Run that asks the question**: it costs a model call for each reading, and two Runs can word one question two
  ways.
