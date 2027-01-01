"""What two Agents' commands do to each other in one Company's work sandbox, on the pinned Engine (docs/engine-probes/
shared-connection.md). The install job runs it in an Engine that is up (scripts/ci-install-check.sh, agents-sandbox), and
so does anyone, by hand:

    docker exec -i -u hermes <engine container> sh -c 'cd /opt/hermes && exec .venv/bin/python -' < scripts/check-engine-commands.py

Each question is asked of Hermes's own terminals, made as a chat's first command makes one. It prints one line for each and
ends with status 1 when an answer is not the one an Agent needs. What it writes in the sandbox it removes.
"""
import os
import json
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from terminal_backends.terminal_scope import build_profile_terminal_scope, set_terminal_scope
from tools.terminal_tool import _get_env_config
from terminal_backends.lifecycle import _create_configured_env

failed = False


def terminal(name: str):
    config = _get_env_config()
    assert config["env_type"] == "ssh", config["env_type"]
    return _create_configured_env(config, "ssh", image="", cwd="/work", timeout=60, task_id=name, host_cwd=None)


def told(question: str, good: bool, answer: object) -> None:
    global failed
    failed = failed or not good
    print(f"{'ok ' if good else 'BAD'} {question}: {answer}", flush=True)


def begin(env, command: str, **options):
    """A command begun on a thread of its own, as two Agents' are; ``join`` gives its answer."""
    answer: dict = {}
    thread = threading.Thread(target=lambda: answer.update(env.execute(command, **options)))
    thread.start()

    def join() -> dict:
        thread.join()
        return answer
    return join


def another_chat_closes() -> None:
    """An Agent's chat goes quiet and Hermes closes its terminal, while another Agent's command runs."""
    working, quiet = terminal("working"), terminal("quiet")
    quiet.execute("true")
    join = begin(working, "for i in 1 2 3 4 5 6; do echo $i; sleep 1; done; echo whole")
    time.sleep(2)
    quiet.cleanup()
    answer = join()
    told("a chat closed beside a running command leaves it running",
         answer["returncode"] == 0 and answer["output"].split() == [*"123456", "whole"], answer)
    after = terminal("after").execute("echo here")
    told("and the next command runs", after["returncode"] == 0 and after["output"].strip() == "here", after)


def a_command_out_of_time() -> None:
    """A command whose time ran out ends in the sandbox too (sandbox/work-shell), as one a person stops does."""
    env, left = terminal("late"), "/tmp/check-engine-commands-late"
    answer = env.execute(f"rm -f {left}; sleep 6; touch {left}", timeout=2)
    time.sleep(6)
    seen = env.execute(f"[ -e {left} ] && echo ran on || echo ended")["output"].strip()
    told("a command whose time ran out ends there", answer["returncode"] == 124 and seen == "ended", seen)


def code_in_the_chats_folder() -> None:
    """An Agent's code makes a file by its name alone: it is where the chat's terminal is (sandbox/agent_code.py)."""
    from tools.code_kernel_remote import execute_in_remote_kernel, shutdown_all_remote_kernels
    env, name = terminal("code"), "check-engine-commands.txt"
    run = lambda code, on=env, task="code": execute_in_remote_kernel(code, env=on, env_type="ssh", task_env_id=task,
                                                                    timeout=30, reset=False,
                                                                    sandbox_tools=frozenset({"terminal"}), max_tool_calls=5)
    # An Agent's first call may be code: then its terminal has run no command but the login shell's, which went to /work.
    first = run("import os; print(os.getcwd())", terminal("first"), "first")["stdout"].strip()
    told("code that runs before any command is in the chat's folder", first == "/work", first)
    env.execute('mkdir -p "/work/تقارير يناير" && cd "/work/تقارير يناير"')
    answer = run(f"import os; open('{name}', 'w').write('whole'); print(os.getcwd())")
    at = env.cwd
    seen = env.execute(f"cat '/work/تقارير يناير/{name}'; rm -r '/work/تقارير يناير'", cwd="/")["output"].strip()
    told("a file an Agent's code makes by name is in the chat's folder", seen == "whole", answer["stdout"].strip())
    told("and the chat's other tools still look there", at == "/work/تقارير يناير", at)
    told("and the code goes on where it was", run("print(os.path.basename('a/b'))")["stdout"].strip() == "b", "")
    shutdown_all_remote_kernels()


def a_skills_script() -> None:
    """An Agent runs a Skill's script at the path Hermes gave it, on the Engine's disk (gtmworks-plugin/told_files.py). Asked
    of the first Agent there is, through Hermes's own dispatch of a tool call, with a Skill made for it and removed: from the
    Engine, and from the sandbox the plugin copied it to, where the install job later counts that no file of the Engine's is
    (check-install-profiles.mjs, sandbox-sync)."""
    import shutil
    import subprocess
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("a Skill's script runs", False, "this Engine has no Agent")
    skill = agent / "skills" / "check-engine-commands"
    (skill / "scripts").mkdir(parents=True, exist_ok=True)
    try:
        (skill / "SKILL.md").write_text("---\nname: check-engine-commands\ndescription: A check.\n---\nRun it.\n")
        (skill / "scripts" / "run.py").write_text("print('ran', 6 * 7)\n")
        call = ("import sys; from hermes_cli.plugins import discover_plugins; discover_plugins(); import model_tools; "
                "print(model_tools.handle_function_call('terminal', {'command': 'python3 ' + sys.argv[1]}, task_id='check'))")
        ran = subprocess.run([sys.executable, "-c", call, str(skill / "scripts" / "run.py")], capture_output=True, text=True,
                             timeout=120, env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
        told("a Skill's script runs at the path the Agent was given", "ran 42" in ran.stdout, ran.stdout[-300:].strip() or ran.stderr[-300:])
    finally:
        shutil.rmtree(skill, ignore_errors=True)
        # The copy, and the mark the plugin keeps of it.
        copies = "find ~/.hermes -name check-engine-commands"
        left = terminal("skill").execute(f"{copies} -prune -exec rm -r {{}} +; {copies}")
        told("and nothing of it stays in the sandbox", left["returncode"] == 0 and not left["output"].strip(), left)


def an_arabic_invoice() -> None:
    """The first Agent there is reads an Arabic PDF with ``read_file``, through Hermes's own dispatch of a tool call: its numbers
    are the ones in the file (gtmworks-plugin/arabic_pdfs.py)."""
    import os
    import subprocess
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("an Arabic PDF reads as it is written", False, "this Engine has no Agent")
    env, page = terminal("invoice"), "<html dir=rtl lang=ar><meta charset=utf-8><p style='font-family:Noto Sans Arabic'>الإجمالي 1,250.75 جنيه بتاريخ 24/12/2026</p></html>"
    env.execute(f"mkdir -p /tmp/check-invoice && cd /tmp/check-invoice && cat > invoice.html && chromium --headless --disable-gpu "
                "--no-pdf-header-footer --print-to-pdf=invoice.pdf invoice.html", stdin_data=page)
    call = ("from hermes_cli.plugins import discover_plugins; discover_plugins(); import model_tools; "
            "print(model_tools.handle_function_call('read_file', {'path': '/tmp/check-invoice/invoice.pdf'}, task_id='check'))")
    ran = subprocess.run([sys.executable, "-c", call], capture_output=True, text=True, timeout=120,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    env.execute("rm -r /tmp/check-invoice", cwd="/")
    told("an Arabic PDF reads as it is written", "الإجمالي 1,250.75 جنيه بتاريخ 24/12/2026" in ran.stdout, ran.stdout[-300:].strip() or ran.stderr[-300:])


def a_background_command_stopped() -> None:
    """A command left in the background ends when it is stopped, and one that is not ends by itself with its own status."""
    from terminal_backends.process_registry import process_registry
    env = terminal("background")
    left = process_registry.spawn_via_env(env=env, command="sleep 1234", cwd="/work", task_id="background")
    ends = process_registry.spawn_via_env(env=env, command="sleep 2; echo made; exit 3", cwd="/work", task_id="background")
    stopped = process_registry.kill_process(left.id)
    ended = process_registry.wait(ends.id, timeout=30)
    time.sleep(2)
    running = env.execute("pgrep -xc -f 'sleep 1234'")["output"].strip()
    told("a background command that is stopped ends", stopped["status"] == "killed" and running == "0", running)
    told("and one that is not ends by itself", ended.get("exit_code") == 3 and "made" in ended["output"], ended)


def typing_into_a_program() -> None:
    """A program left running takes no input here, and the refusal says how to type into one, on the Agent's own tmux
    server (gtmworks-plugin/background_input.py), through Hermes's own dispatch for the first Agent there is. A program
    given to tmux as a session's command reads what is typed into it too (sandbox/work-shell)."""
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("input refused to a program says how to type into one", False, "this Engine has no Agent")
    code = ("from hermes_cli.plugins import discover_plugins; discover_plugins(); import json, model_tools\n"
            "call = lambda tool, args, n: json.loads(model_tools.handle_function_call(tool, args, task_id='typing', tool_call_id=n))\n"
            "left = call('terminal', {'command': 'sleep 30', 'background': True, 'pty': True}, 'a')\n"
            "print('SAID', json.dumps(call('process_manage', {'action': 'submit', 'session_id': left['session_id'], 'data': 'x'}, 'b')))\n"
            "call('process_manage', {'action': 'kill', 'session_id': left['session_id']}, 'c')")
    ran = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=180,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    said = next((json.loads(line[5:]) for line in ran.stdout.splitlines() if line.startswith("SAID ")), {})
    tmux = f"tmux -L agent-{agent.name}"
    told("input refused to a program says how to type into one", f"`{tmux} new-session" in str(said.get("error")), said or ran.stderr[-300:])
    env = terminal("typing")
    env.execute(f"{tmux} new-session -d -s check-typing 'read word; echo heard:$word; sleep 30'")
    env.execute(f"{tmux} send-keys -t check-typing 'yes' Enter")
    time.sleep(1)
    shown = env.execute(f"{tmux} capture-pane -p -t check-typing; {tmux} kill-session -t check-typing")["output"]
    told("and a program in tmux reads what a later command types", "heard:yes" in shown, shown.strip())


def a_patch_of_files_by_name() -> None:
    """A patch of several files, the form Hermes offers an OpenAI model, finds a file by its name alone
    (gtmworks-plugin/patch_paths.py), through Hermes's own dispatch of a tool call for the first Agent there is."""
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("a patch finds a file by its name", False, "this Engine has no Agent")
    code = ("from hermes_cli.plugins import discover_plugins; discover_plugins(); import model_tools\n"
            "for op in ('Add File: check-patch.md\\n+made', 'Update File: check-patch.md\\n@@\\n-made\\n+changed', 'Delete File: check-patch.md'):\n"
            "    print('SAID', model_tools.handle_function_call('patch', {'mode': 'patch', 'patch': f'*** Begin Patch\\n*** {op}\\n*** End Patch'}, task_id='patch'))")
    ran = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    said = [json.loads(line[5:]) for line in ran.stdout.splitlines() if line.startswith("SAID ")]
    told("a patch finds a file by its name", len(said) == 3 and all(answer.get("success") for answer in said), said or ran.stderr[-300:])


def a_picture_for_a_sub_agent() -> None:
    """The first Agent there is attaches a picture of the work folder for its sub-agent (gtmworks-plugin/helper_images.py):
    Hermes's own hook dispatch gives the call, and its own builder of the sub-agent's first message reads every picture of it."""
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("a picture reaches a sub-agent", False, "this Engine has no Agent")
    env, folder = terminal("picture"), "/work/check-picture"
    env.execute(f"mkdir -p {folder} && printf '\\211PNG\\r\\n\\032\\nwhole' > {folder}/shot.png")
    code = ("import json, os; from hermes_cli.plugins import discover_plugins, _dispatch_pre_tool_call_hooks as ask; discover_plugins()\n"
            "from agent.image_routing import build_native_content_parts\n"
            f"said, call = ask('delegate_task', {{'tasks': [{{'goal': 'Look', 'images': ['{folder}/shot.png']}}]}}, task_id='picture')\n"
            "paths = call['tasks'][0]['images']; parts, skipped = build_native_content_parts('Look', paths)\n"
            "[os.unlink(path) for path in paths]\n"
            f"refused, _ = ask('delegate_task', {{'goal': 'Look', 'images': ['{folder}/gone.png']}}, task_id='picture')\n"
            "print('SAID', json.dumps([said, skipped, [part['type'] for part in parts], refused]))")
    ran = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    env.execute(f"rm -r {folder}")
    said = next((json.loads(line[5:]) for line in ran.stdout.splitlines() if line.startswith("SAID ")), None)
    told("a picture reaches a sub-agent", bool(said) and said[:3] == [None, [], ["text", "image_url"]], said or ran.stderr[-300:])
    told("and one that is not there is named to its Agent", bool(said) and f"{folder}/gone.png" in (said[3] or ""), said and said[3])


def a_sub_agent_in_a_folder_of_its_own() -> None:
    """A sub-agent shares its parent's terminal. After its ``cd`` there, its parent still reads a file by its name
    (gtmworks-plugin/patch_paths.py), and code makes its files where the one who runs it is (code_shell.py),
    through Hermes's own dispatch of a tool call for the first Agent there is."""
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("a parent reads by name after its sub-agent's cd", False, "this Engine has no Agent")
    # Each call has an id of its own, as an Agent's has: without one, Hermes refuses a call made beside another.
    code = ("from hermes_cli.plugins import discover_plugins; discover_plugins(); import json, model_tools, threading, time, uuid\n"
            "from tools.terminal_tool import register_container_alias\n"
            "call = lambda tool, args, task: json.loads(model_tools.handle_function_call(tool, args, task_id=task, tool_call_id=uuid.uuid4().hex))\n"
            "call('terminal', {'command': 'echo made > check-child.md'}, 'parent')\n"
            "register_container_alias('child', 'parent')\n"
            "call('terminal', {'command': 'mkdir -p check-child && cd check-child'}, 'child')\n"
            "print('SAID', json.dumps(call('read_file', {'path': 'check-child.md'}, 'parent')))\n"
            "here = {'code': 'import os; print(os.path.basename(os.getcwd()))'}\n"
            "over = threading.Event()\n"
            "def files():\n"
            "    while not over.is_set(): call('write_file', {'path': '/tmp/check-child.txt', 'content': 'x'}, 'child')\n"
            "beside = threading.Thread(target=files); beside.start(); time.sleep(1)\n"
            "print('SAID', json.dumps(call('execute_code', {**here, 'reset': True}, 'parent')))\n"
            "over.set(); beside.join()\n"
            "call('terminal', {'command': 'true'}, 'parent')\n"
            "print('SAID', json.dumps(call('execute_code', here, 'child')))\n"
            "call('terminal', {'command': 'rm -r check-child check-child.md /tmp/check-child.txt'}, 'parent')")
    ran = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=180,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    said = [json.loads(line[5:]) for line in ran.stdout.splitlines() if line.startswith("SAID ")]
    read, after, made = said if len(said) == 3 else ({}, {}, {})
    told("a parent reads by name after its sub-agent's cd", "made" in read.get("content", ""), read or ran.stderr[-300:])
    told("and its code is not in the sub-agent's folder, with the sub-agent's file tools beside it", str(after.get("output", "")).strip() not in ("", "check-child"), after or ran.stderr[-300:])
    told("a sub-agent's code is where the sub-agent is", str(made.get("output", "")).strip() == "check-child", made or ran.stderr[-300:])


def all_that_code_prints() -> None:
    """What code prints past Hermes's inline cap (50 KB) is kept, its whole saved for the Agent to read
    (gtmworks-plugin/code_output.py), through Hermes's own dispatch of a tool call for the first Agent there is."""
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("what code prints is not cut", False, "this Engine has no Agent")
    code = ("from hermes_cli.plugins import discover_plugins; discover_plugins(); import json, model_tools\n"
            "args = {'code': \"print('x' * 60000)\"}\n"
            "said = json.loads(model_tools.handle_function_call('execute_code', args, task_id='printed', tool_call_id='printed'))\n"
            "print('SAID', json.dumps([said.get('stdout_bytes_total'), said.get('stdout_truncated'), said.get('stdout_spill_path'), said.get('error')]))")
    ran = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=180,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    said = next((json.loads(line[5:]) for line in ran.stdout.splitlines() if line.startswith("SAID ")), None)
    told("what code prints is not cut at Hermes's inline cap", bool(said) and said[0] == 60001 and said[1] is True and bool(said[2]),
         said or ran.stderr[-300:])


def what_a_command_leaves_running() -> None:
    """A script that leaves a server behind is over when it ends, and a start in the background does not wait."""
    from terminal_backends.process_registry import process_registry
    env = terminal("left")
    began = time.monotonic()
    answer = env.execute("(sleep 45 &); echo ready", timeout=30)
    told("a command is over when it ends, whatever it left running",
         answer["returncode"] == 0 and answer["output"].strip() == "ready", f"{answer['output'].strip()} ({time.monotonic() - began:.1f} s)")
    began = time.monotonic()
    left = process_registry.spawn_via_env(env=env, command="sleep 46", cwd="/work", task_id="left")
    took = time.monotonic() - began
    process_registry.kill_process(left.id)
    env.execute("pkill -xf 'sleep 45'")
    told("and a command starts in the background at once", took < 5, f"{took:.1f} s")


def a_screen_that_is_taken() -> None:
    """The first Agent there is asks for the Screen while another Agent's is up (gtmworks-plugin/screen_turns.py), through
    Hermes's own dispatch of a tool call. The other's is a stand-in: its folder, a socket and a launcher that runs."""
    import subprocess
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("a Screen that is taken is told as that", False, "this Engine has no Agent")
    env, up = terminal("screen"), "/tmp/hermes-bot-desktop/ag-check"
    env.execute(f"mkdir -p {up} && (setsid sleep 60 > /dev/null 2>&1 < /dev/null & echo $! > {up}/launcher.pid) && "
                f"python3 -c \"import socket; socket.socket(socket.AF_UNIX).bind('{up}/rfb.sock')\"")
    call = ("from hermes_cli.plugins import discover_plugins; discover_plugins(); import model_tools; "
            "print(model_tools.handle_function_call('computer_use', {'action': 'capture'}, task_id='check'))")
    began = time.monotonic()
    ran = subprocess.run([sys.executable, "-c", call], capture_output=True, text=True, timeout=120,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    env.execute(f"kill $(cat {up}/launcher.pid); rm -r {up}")
    told("a Screen that is taken is told as that", "another Agent has it now" in ran.stdout, f"{ran.stdout[-300:].strip() or ran.stderr[-300:]} ({time.monotonic() - began:.0f} s)")


def a_background_command_after_a_restart() -> None:
    """The first Agent there is leaves three commands running, and the process that serves its chat ends. The one after finds
    them again, tells how two ended, one of them meanwhile, and stops the third (gtmworks-plugin/kept_commands.py)."""
    import subprocess
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("a background command is found again after a restart", False, "this Engine has no Agent")
    lines = ("sleep 1235", "sleep 40; echo long; exit 3", "sleep 14; echo short; exit 4")
    begin = ("import json, os; from hermes_cli.plugins import discover_plugins; discover_plugins(); import model_tools\n"
             f"for line in {lines}:\n"
             "    print('SAID', json.loads(model_tools.handle_function_call('terminal', {'command': line, 'background': True, 'notify_on_complete': True}, task_id='kept'))['session_id'], flush=True)\n"
             "os._exit(0)")
    # It says what it saw as it sees it, whatever goes wrong after: a command that was not found, a stop that was refused, an end that was not told.
    after = ("import json, queue, sys, time; from hermes_cli.plugins import discover_plugins; discover_plugins(); from terminal_backends.process_registry import process_registry as r\n"
             "names, until = sys.argv[2:], time.time() + 30\n"
             "while time.time() < until and not all(r.get(name) for name in names): time.sleep(0.2)\n"
             "print('SAID', json.dumps([name for name in names if r.get(name)]), flush=True)\n"
             "print('SAID', json.dumps([r.kill_process(names[0])] + [r.wait(name, timeout=60) for name in names[1:]]), flush=True)\n"
             "ends = []\n"
             "try:\n"
             "    while not set(names) <= set(ends): ends.append(r.completion_queue.get(timeout=9)['session_id'])\n"
             "except queue.Empty: pass\n"
             "print('SAID', json.dumps(ends))")
    # Longer than all that `after` waits for (30 s, 60 s twice, 9 s for each end), so that what it saw is not lost with it.
    run = lambda code, *words: subprocess.run([sys.executable, "-c", code, "dashboard", *words], capture_output=True, text=True, timeout=240,
                                              env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    question = "a background command is found again after a restart, and its end is told"
    first = run(begin)
    names = [line[5:] for line in first.stdout.splitlines() if line.startswith("SAID ")]
    if len(names) != 3:
        return told(question, False, f"{len(names)} of 3 started: {first.stderr[-300:]}")
    terminal("kept").execute(f"until [ -s /tmp/hermes_bg_{names[2]}.exit ]; do sleep 0.2; done")
    then = run(after, *names)
    said = [json.loads(line[5:]) for line in then.stdout.splitlines() if line.startswith("SAID ")]
    if len(said) != 3:
        return told(question, False, f"{names} {json.dumps(said)} {then.stderr[-1500:]}")
    found, answers, ends = said
    good = found == names and answers[0]["status"] == "killed" and sorted(ends) == sorted(names) \
        and [[end.get("exit_code"), end.get("output", "").strip()] for end in answers[1:]] == [[3, "long"], [4, "short"]]
    seen = [{"command": line, "found": name in found, "answer": answer, "ends told": ends.count(name)}
            for line, name, answer in zip(lines, names, answers)]
    others = [name for name in ends if name not in names]
    told(question, good, json.dumps(seen) if good else f"{json.dumps(seen)}, other ends told: {others}, {then.stderr[-1500:]}")


def a_command_whose_engine_process_ends() -> None:
    """A Task's worker is ended by ending the process that runs its Agent, with no word to its command (Archive, Ready, a
    time limit). The command ends there with it (gtmworks-plugin/owned_commands.py), as one on Hermes's own machine does.
    What it left in the background on purpose, and another process's command, go on."""
    import subprocess
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("a command ends with the Engine process that runs it", False, "this Engine has no Agent")
    code = ("import os, threading, time; from hermes_cli.plugins import discover_plugins; discover_plugins(); import model_tools\n"
            "def run(**args): return model_tools.handle_function_call('terminal', args, task_id='owned')\n"
            "run(command='(sleep 1241 &); echo left')\n"
            "run(command='sleep 1242', background=True)\n"
            "run(command='tmux new-session -d -s owned sleep 1243')\n"
            "threading.Thread(target=run, kwargs={'command': 'sleep 1240', 'timeout': 600}, daemon=True).start()\n"
            "time.sleep(5); os._exit(1)")
    join = begin(terminal("other"), "sleep 14; echo whole")
    ran = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    other = join()
    env = terminal("owned-after")
    there = [env.execute(f"pgrep -xc -f 'sleep {n}'")["output"].strip() for n in (1240, 1241, 1242, 1243)]
    env.execute("tmux kill-session -t owned; pkill -xf 'sleep 124[0-3]'")
    told("a command ends with the Engine process that runs it, and what it left running on purpose does not",
         there == ["0", "1", "1", "1"], there if any(n != "0" for n in there) else ran.stderr[-300:])
    told("and another process's command goes on", other["returncode"] == 0 and other["output"].strip() == "whole", other)


def two_chats_and_one_file() -> None:
    """A chat of the first Agent there is writes a file another of its chats made (gtmworks-plugin/file_versions.py), through
    Hermes's own dispatch of a tool call."""
    import os
    import subprocess
    agent = next(iter(sorted(Path("/opt/data/profiles").glob("[ac][go]-*"))), None)
    if agent is None:
        return told("a chat does not take the place of another's file", False, "this Engine has no Agent")
    code = ("import json; from hermes_cli.plugins import discover_plugins; discover_plugins(); import model_tools\n"
            "def call(chat, tool, **args): return json.loads(model_tools.handle_function_call(tool, {'path': '/work/check-one-file.md', **args}, task_id=chat))\n"
            "print('SAID', json.dumps([call('one', 'write_file', content='by one'), call('two', 'write_file', content='by two'), "
            "call('two', 'read_file'), call('two', 'write_file', content='both')]))")
    ran = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120,
                         env={**os.environ, "HERMES_HOME": str(agent)}, check=False)
    terminal("file").execute("rm -f /work/check-one-file.md")
    said = next((json.loads(line[5:]) for line in ran.stdout.splitlines() if line.startswith("SAID ")), None)
    good = said is not None and "error" not in said[0] and "Refusing to overwrite" in str(said[1].get("error")) \
        and said[2].get("content") == "1|by one" and "error" not in said[3]
    told("a chat does not take the place of another's file, and writes once it has read it", good, said[1:] if said else ran.stderr[-300:])


def as_long_as_hermes_says() -> None:
    """Hermes gives up on a tool later than on the longest command it lets an Agent ask for (engine-template.yml
    HERMES_CONCURRENT_TOOL_TIMEOUT_S)."""
    from agent.tool_executor import _resolve_concurrent_tool_timeout, _resolve_sequential_tool_timeout
    from tools.terminal_tool import FOREGROUND_MAX_TIMEOUT
    waits = [_resolve_sequential_tool_timeout(), _resolve_concurrent_tool_timeout()]
    told("a command may take as long as its Agent is told", all(wait is None or wait > FOREGROUND_MAX_TIMEOUT for wait in waits), (FOREGROUND_MAX_TIMEOUT, waits))


def a_skills_own_key() -> None:
    """A key a Skill says it needs is there for its Agent's commands, and no other secret of the profile's is, whatever the
    Skill says (scripts/engine-ssh.sh). The Engine's processes each serve every Agent, so a value is the profile's own."""
    from agent.secret_scope import is_multiplex_active, set_multiplex_active, set_secret_scope
    from terminal_backends.env_passthrough import clear_env_passthrough, register_env_passthrough
    one = {"CHECK_SKILL_KEY": "a key, whole", "GTMW_KEY_CHECK__0a1b2c3d__KEY": "no", "MCP_CHECK_API_KEY": "no", "API_SERVER_KEY": "no"}
    look = "printenv CHECK_SKILL_KEY GTMW_KEY_CHECK__0a1b2c3d__KEY MCP_CHECK_API_KEY API_SERVER_KEY; echo $PATH $HTTP_PROXY"
    env, before = terminal("skill-key"), is_multiplex_active()
    plain = env.execute(look)["output"]
    set_multiplex_active(True)
    try:
        set_secret_scope(one)
        register_env_passthrough([*one])
        said = env.execute(look)["output"]
        kept = env.execute(f"grep -l 'a key, w[h]ole' {env._snapshot_path} || echo nowhere")["output"].strip()
        set_secret_scope({})
        another = env.execute(look)["output"]
    finally:
        set_secret_scope(None)
        set_multiplex_active(before)
        clear_env_passthrough()
    told("a Skill's own key reaches its Agent's commands, and nothing else does", said == f"a key, whole\n{plain}", said)
    told("nor is it kept in the sandbox, or in another Agent's commands", kept == "nowhere" and another == plain, (kept, another))


# A profile with no settings of its own: the managed ones are what every Agent has.
set_terminal_scope(build_profile_terminal_scope(Path(tempfile.mkdtemp())))
another_chat_closes()
a_command_out_of_time()
code_in_the_chats_folder()
a_skills_script()
an_arabic_invoice()
a_background_command_stopped()
typing_into_a_program()
a_patch_of_files_by_name()
a_picture_for_a_sub_agent()
a_sub_agent_in_a_folder_of_its_own()
all_that_code_prints()
what_a_command_leaves_running()
a_screen_that_is_taken()
a_background_command_after_a_restart()
a_command_whose_engine_process_ends()
two_chats_and_one_file()
as_long_as_hermes_says()
a_skills_own_key()
sys.exit(1 if failed else 0)
