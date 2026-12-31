"""The messages the pinned Engine builds for a Routine's run, printed as one line of JSON.

A run's page shows what was asked without the Engine's own words around it (lib/skill-invocation.mjs `routineAskedText`),
which matches them as the Engine writes them. An Engine that words them another way would be shown whole, so the install
job builds them with the Engine's own builder and reads them with that function (scripts/ci-install-check.sh).
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, "/opt/hermes")
for name in ("report-shape", "channel-check"):
    skill = Path(os.environ["HERMES_HOME"]) / "skills" / name / "SKILL.md"
    skill.parent.mkdir(parents=True, exist_ok=True)
    skill.write_text(f"---\nname: {name}\ndescription: A Skill of the check.\n---\nTotals first.\n")

from cron import scheduler  # noqa: E402,F401 - the builder reads it
from cron.scheduler_prompt import _build_job_prompt  # noqa: E402


def built(prerun=None, **job):
    return _build_job_prompt({"id": "check", "name": "check", "prompt": "Write the weekly report", **job}, prerun_script=prerun)


print(json.dumps({"plain": built(), "skill": built(skills=["report-shape"]), "gone": built(skills=["not-there"]),
                  "script": built((True, "spend=806"), script="numbers.sh"),
                  "alone": built(skills=["report-shape", "channel-check"], prompt="")}))
