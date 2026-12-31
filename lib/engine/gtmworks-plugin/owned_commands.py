"""A command in the work sandbox ends with the Engine process that waits for it, however that process ends.

Hermes gives a command on its own machine that: the command's group goes to a supervisor, which ends it once Hermes is
gone (terminal_backends/local.py ``_run_bash``, hermes_cli/process_supervisor.sh). A command in the sandbox is reached by
an ``ssh`` client, which has no such owner: it lived on after the process that waited for it, the sandbox saw nothing, and
the command ran to its end. A Task's worker is ended in just that way, with no word to its command: Archive, Ready, Triage
and its time limit (gateway/session_kanban.py ``_watch_submitter``, ``os._exit``).

Block, Complete and sending to Review mostly do not end it. Two minutes later the dispatcher ends only the process it
started for the Task and, within a second, takes that process's pid off the Run (kanban_db_dispatch.py
``reap_terminal_workers``). The watch looks once a second and acts only while the Run names the pid, so it mostly looks
too late, and the Agent and its command go on until they finish.

So the client is owned as a local command is; ending it is how a command in the sandbox is stopped (sandbox/work-shell).
Only while it is waited for: what a command that returned left running on purpose (in the background, in ``tmux``, with
``&``) is not ended. Each client leads a group of its own, so no other command's is touched, nor the connection they
share, whose process leads a session of its own.
"""
from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


def register() -> None:
    from hermes_cli.process_identity import own_process_groups, release_process_groups
    from terminal_backends import ssh

    spawn, wait = ssh._popen_bash, ssh.SSHEnvironment._wait_for_process
    if getattr(spawn, "gtmworks_owned", False):
        return  # the plugin is loaded anew in the same process

    def owned(cmd, stdin_data=None, **kwargs):
        client = spawn(cmd, stdin_data, start_new_session=True, **kwargs)
        own_process_groups([client.pid])
        return client

    def waited(environment, client, *args, **kwargs):
        try:
            return wait(environment, client, *args, **kwargs)
        finally:
            release_process_groups([client.pid])

    owned.gtmworks_owned = True
    ssh._popen_bash, ssh.SSHEnvironment._wait_for_process = owned, waited
