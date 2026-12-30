"""Every Agent learns by itself after an update (#1483, ADR 0062), run inside an Engine as its own user with HERMES_HOME
set to a Company profile.

`stage`: the profile holds "Asks first" from a release before #1483, both write approvals on in its own config.yaml, and
a held note waits in its pending/ folder. Prints the held file's sha256.
`verify <sha256>`: after the update the Engine's own gate is off for memory and Skills, whatever the profile's file
says, because the managed configuration holds both off; the held note is still there, byte for byte.
"""
import hashlib
import json
import os
import sys

sys.path.insert(0, "/opt/hermes")
# The Engine reads YAML through its own module (hermes_yaml); an older Engine may have PyYAML or ruamel.yaml alone.
try:
    import hermes_yaml as yaml  # noqa: E402
except ImportError:
    try:
        import yaml  # noqa: E402
    except ImportError:
        from ruamel.yaml import YAML  # noqa: E402

        class yaml:  # noqa: N801 - the two calls this script makes, on ruamel's safe loader
            @staticmethod
            def safe_load(stream):
                return YAML(typ="safe").load(stream)

            @staticmethod
            def safe_dump(data, stream, **_):
                YAML(typ="safe").dump(data, stream)

home = os.environ["HERMES_HOME"]
held = os.path.join(home, "pending", "memory", "install-check-1483.json")


def sha():
    with open(held, "rb") as file:
        return hashlib.sha256(file.read()).hexdigest()


def gates():
    from approval.write_approval import write_approval_enabled
    return [write_approval_enabled("memory"), write_approval_enabled("skills")]


if sys.argv[1] == "stage":
    path = os.path.join(home, "config.yaml")
    with open(path) as file:
        config = yaml.safe_load(file) or {}
    for section in ("memory", "skills"):
        config.setdefault(section, {})["write_approval"] = True
    with open(path, "w") as file:
        yaml.safe_dump(config, file, sort_keys=False)
    os.makedirs(os.path.dirname(held), exist_ok=True)
    with open(held, "w") as file:
        json.dump({"id": "install-check-1483", "summary": "A note held before #1483.",
                   "payload": {"action": "add", "target": "memory", "content": "Held before #1483."}}, file)
    print(sha())
elif sys.argv[1] == "verify":
    on = gates()
    if on != [False, False]:
        sys.exit(f"the write approvals are still on after the update (memory, skills): {on}")
    if not os.path.exists(held) or sha() != sys.argv[2]:
        sys.exit("the held note in pending/ changed or is gone after the update")
    print("both write approvals are off and the held note is untouched")
else:
    sys.exit(f"unknown step {sys.argv[1]}")
