# Does one Agent's chat cut another Agent's command? (2026-12-24)

**As the Engine is published, yes: a chat that has been quiet for five minutes cuts every command running in the Company's
work sandbox. With `scripts/engine-ssh.sh` in place of the container's `ssh`, no.** Measured on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, started from that template itself with its work sandbox, exit and plugin.

Run it again, on any Engine that is up:

```sh
docker exec -i -u hermes <engine container> sh -c 'cd /opt/hermes && exec .venv/bin/python -' < scripts/check-engine-commands.py
```

# 1. What happened

Agent B answered one message with one command, and was left alone. Agent A then started a command that counts a line a
second for eight minutes.

| | Before | Now |
| --- | --- | --- |
| A's command, once B's chat had been quiet for five minutes | cut at line 293, `{"output": "…frame 293", "exit_code": 255, "error": null}` | all its lines, exit code 0 |
| What A's Agent can say of it | nothing: no error, no reason | the result |
| A quiet command, one that writes a file and prints nothing | goes on in the sandbox with nobody waiting for it, so a second try runs beside the first | |

# 2. Why

- `tools/environments/ssh.py` keeps one ssh connection for one user, host and port, and an install has one of each. All of
  a Company's terminals, file tools, code and background commands go over it.
- `cleanup()` there ends a terminal with `ssh -O exit`, which ends the connection and everything on it.
- It is called for a chat quiet for `terminal.lifetime_seconds`, 300 by default (`tools/terminal_tool_lifecycle.py`,
  `_cleanup_inactive_envs`, looked at every 60 s), and by `AIAgent.close()` (`agent/client_lifecycle.py`): a Routine or a
  sub-agent that ends, a chat closed or deleted. A longer lifetime would leave the second kind.
- `ssh -O stop` is the request that fits: the connection takes no new command, the ones on it end by themselves, and it
  closes with the last. The next command finds no socket and opens a new connection, which the others then share.

# 3. What was not chosen

Hermes has no setting for the shared connection, and no option of `ssh_config` can win over the ones it writes on the
command line. A terminal backend of gtmworks's own plugin would lose the Screen, which a plugin's backend cannot hold under
`plugins.isolation: host` (`tools/bot_desktop/placement.py`). Hermes's own code stays as published (ADR 0044): the file is a
program of the container's, ahead of `/usr/bin/ssh` on its PATH. It goes when the pinned release closes a terminal without
ending the others.
