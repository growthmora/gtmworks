"""The team-routine probe (#1352), run inside the pinned Engine image by run.sh, with gtmworks's plugin mounted where an
install mounts it. It makes a main Agent's profile and another Agent's, calls the plugin's own routines.create for the
other one, the Engine's create path for a named profile, and reads each profile's jobs through the Engine's own cron
store. Prints one JSON line of answers; it changes nothing outside the throwaway home run.sh gives it."""
import json
import sys

sys.path.insert(0, "/opt/hermes/plugins")
from hermes_cli import profiles  # noqa: E402
from hermes_cli.web_server_cron import _call_cron_for_profile  # noqa: E402
from gtmworks import routines  # noqa: E402

main, other = "co-" + "c" * 32, "ag-" + "b" * 32
for name in (main, other):
    profiles.create_profile(name=name, soul=None, description=None)
out = {}
job = routines.create(other, "Weekly marketing report", "Write the week's report.", "0 9 * * 4", "Africa/Cairo")
out["made"] = {key: job.get(key) for key in ("profile", "name", "deliver", "timezone", "state", "enabled")}
out["made"]["expr"] = (job.get("schedule") or {}).get("expr")
out["made"]["id_shape"] = len(job["id"])
out["made"]["next_run_at"] = bool(job.get("next_run_at"))
out["listed"] = {name: [one["name"] for one in _call_cron_for_profile(name, "list_jobs", True)] for name in (main, other)}
for label, args in (("bad_schedule", (other, "x", "y", "61 9 * * 4", None)),
                    ("bad_zone", (other, "x", "y", "0 9 * * 4", "Not/AZone")),
                    ("no_profile", ("ag-" + "d" * 32, "x", "y", "0 9 * * 4", None))):
    try:
        routines.create(*args)
        out[label] = "made"
    except routines.Refused as refused:
        out[label] = str(refused)
out["listed_after"] = {name: len(_call_cron_for_profile(name, "list_jobs", True)) for name in (main, other)}
print(json.dumps(out))
