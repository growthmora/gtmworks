---
status: accepted
date: 2026-12-31
---

# A Skill's own key goes with its Agent's commands

A decision of 2026-12-31, on the question `lab/REPORT.md` of the branch `lab/hands-bugs-report` left open. It amends
[ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md), which says the work sandbox "holds no key of any kind", as
[ADR 0061](0061-a-command-servers-keys-are-kept-in-the-engine-and-reach-the-sandbox-by-name.md) did for a command server's keys.

## Context

- A Skill may say that it needs a key of its own (`required_environment_variables` in its SKILL.md). Hermes keeps the value in the
  Agent's profile, tells the Agent that nothing is missing, and hands it to the Agent's commands.
- In gtmworks the commands run in the Company's work sandbox, and none got it: `terminal.ssh_passthrough_env` was off, and the
  sandbox's sshd took no name but a command server's. So the Skill's script said its key was missing, though it was saved.
- Turning both on hands over more than was asked for. An Agent writes Skills, so a Skill can name anything its Agent's profile keeps.
  Hermes refuses its own model and tool keys. It does not know gtmworks's: measured on Hermes v1.1.0, a Skill that named them got a
  command server's key, an App's token and its client secret, the voice key and a Claude sign-in.

## Decision

- **Hermes's own way is used, whole.** `terminal.ssh_passthrough_env` is on and the sandbox's sshd takes the names the Engine sends.
  The names travel on ssh's command line and the values only in its environment, as ADR 0061's do.
- **Which commands get it.** Once an Agent has opened the Skill, every command of that Agent, as on a machine of its own; not only the
  Skill's own script, which a command's text does not tell. Each Agent gets the value its own profile holds. An Agent that has none
  gets none, the main Agent's included.
- **What a Skill may not have.** The Engine's `ssh` (`scripts/engine-ssh.sh`), which every command passes, leaves out what gtmworks
  keeps in a profile for something else: `GTMW_KEY_*`, `MCP_*`, the voice key, a Claude sign-in, and every name an Agent's settings
  read as `${NAME}`. A secret gtmworks begins to keep there under a name of its own goes on that list, unless Hermes refuses it.
- **What the sandbox sets is nobody's key.** Hermes unsets a name one Agent's Skill asked for in the commands of every Agent without
  a value for it. A Skill that named `HTTP_PROXY` so took the internet from the whole Company. The plugin takes the sandbox's own
  names off that list before each call (`gtmworks-plugin/skill_keys.py`).

## Consequences

- A Skill's key is in the memory of its Agent's commands, where the other Agents' commands of the Company, the same user, can read it
  while one runs, as ADR 0061 accepted for a command server's. It is written to no file by Hermes or gtmworks.
- An Agent can print a key its Skill has. A key saved for a Skill is one its Agents may use in full.
- No page, setting or limit is new. A key is saved where it was, in the Engine's own dashboard.
- `scripts/check-engine-commands.py` asks it of the pinned Engine in the install job, `scripts/check-work-sandbox.mjs` of the image.
