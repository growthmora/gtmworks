# A command that asks for permission (#4864)

`sh docs/engine-probes/command-approval/run.sh` runs a private Conversation's Turn on the pinned Engine, with the install's own
managed settings and gtmworks's plugin, whose model asks for a command Hermes flags (`rm -rf` of a folder). Measured on
2026-12-24. The question goes to the person on the Conversation's own socket; nothing runs before the answer; a no, a yes and a
Stop each do what they say; and the command goes out through the work sandbox's `ssh`, never on the Engine's own disk.

It then runs a Routine, with nobody there (#5582, measured on 2026-12-30). The managed file holds `approvals.cron_mode: approve`,
also over a profile that saved `deny` itself, so a `python3 -c` command and an `execute_code` script run. A command on the Agent's
never-run list, and a tool under an `ask` or a `deny` rule of `approvals.tools`, stay refused.

```
engine image: nousresearch/hermes-agent:v1.1.0 (nousresearch/hermes-agent@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e)
image nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
ok  the question reaches the person with the command as it is
ok  nothing runs while it waits
ok  a no: the command does not run, and the Turn goes on
ok  a yes: the command runs, in the sandbox alone
ok  through the ssh of the work sandbox
ok  a Stop while it waits ends the Turn at once, and the command never runs
ok  nor later
ok  a profile that saved deny reads approve for a Routine, 250 turns for a goal and no limit for a sub-agent
ok  a Routine: a python3 -c command runs
ok  a Routine: an execute_code script runs
ok  a Routine: a command on the Agent's never-run list is refused
ok  a Routine: a tool under an ask rule is refused, as nobody is there to answer
ok  a Routine: a tool under a deny rule is refused
```
