# The Stop check of ../kanban-board.md, section 12 (#1178). It runs inside the pinned Engine image, on an empty board of
# its own (HERMES_HOME in a temporary folder), and goes through the Kanban plugin's own routes
# (plugins/kanban/dashboard/plugin_api.py). The dispatcher's claim is kanban_db.claim_task, called where a tick would
# land between two of gtmworks's calls; a dry-run dispatcher tick says whether a Card would start. By hand, from the
# repository root:
#   docker run --rm -i --entrypoint /bin/sh "$(sed -n 's/^ *image: //p' scripts/engine-template.yml | head -n 1)" \
#     -c 'cd /opt/hermes && python -' < docs/engine-probes/kanban-board/stop.py
# It prints one line per check and exits 1 when the Engine no longer does what lib/engine/board.mjs holdTask counts on.
import importlib.util, os, sys, tempfile
os.environ["HERMES_HOME"] = tempfile.mkdtemp()
from fastapi import FastAPI
from fastapi.testclient import TestClient
spec = importlib.util.spec_from_file_location("kanban_plugin", "/opt/hermes/plugins/kanban/dashboard/plugin_api.py")
plugin = importlib.util.module_from_spec(spec); sys.modules["kanban_plugin"] = plugin; spec.loader.exec_module(plugin)
app = FastAPI(); app.include_router(plugin.router); client = TestClient(app)
from hermes_cli import kanban_db as kb, kanban_db_dispatch as kbd, kanban_db_connect as kbc, kanban_db_respawn_guard as guard
conn = kbc.connect()

def running():
    """A Card on `alpha` its worker is working: the dispatcher claimed it."""
    task = client.post("/tasks", json={"title": "running", "assignee": "alpha"}).json()["task"]["id"]
    kb.claim_task(conn, task)
    return task

def reclaim(task):
    return client.post(f"/tasks/{task}/reclaim", json={"reason": "Stopped by a person"}).status_code

def patch(task, body):
    return client.patch(f"/tasks/{task}", json=body).status_code

def startable(task):
    tick = kbd.dispatch_once(conn, dry_run=True, max_spawn=50)
    return task in [row[0] for row in tick.spawned] + list(tick.skipped_nonspawnable)

def where(task):
    found = kb.get_task(conn, task); return (found.status, found.assignee, found.claim_lock is not None)

def parked_by(task):
    """The Run the latest `scheduled` event names: None is a person's park (lib/engine/board.mjs parkedByPerson)."""
    return conn.execute("SELECT run_id FROM task_events WHERE task_id = ? AND kind = 'scheduled' ORDER BY id DESC LIMIT 1", (task,)).fetchone()["run_id"]

failed = []
def expect(what, got, want):
    print(f"{'ok  ' if got == want else 'FAIL'} {what}: {got}")
    if got != want: failed.append(what)

# The race (#1178): the dispatcher claims the Card between the reclaim and a plain park. The park ends the new Run as the
# Agent's own schedule would, names that Run, and clears its claim and worker without stopping it: nothing reaches it again.
task = running(); reclaim(task); kb.claim_task(conn, task); run = kb.get_task(conn, task).current_run_id
expect("plain park: a Run claimed between is parked, not stopped", (patch(task, {"status": "scheduled"}), where(task), parked_by(task) == run),
       (200, ("scheduled", "alpha", False), True))
expect("plain park: the Engine can no longer stop that Run's worker", reclaim(task), 409)

# gtmworks's park: the Card's own Agent and `scheduled` in one PATCH. The Engine refuses to assign a claimed Card, so a Run
# claimed between is found (409) with nothing changed, and is stopped by a reclaim of its own; the park is asked again.
task = running(); reclaim(task); kb.claim_task(conn, task)
expect("park: a Run claimed between is refused, nothing changed", (patch(task, {"assignee": "alpha", "status": "scheduled"}), where(task)),
       (409, ("running", "alpha", True)))
expect("park: that Run is stopped again", (reclaim(task), where(task)), (200, ("ready", "alpha", False)))
conn.execute("UPDATE tasks SET consecutive_failures = 1 WHERE id = ?", (task,)); conn.commit()
expect("park: parked with its Agent, by no Run, not started", (patch(task, {"assignee": "alpha", "status": "scheduled"}), where(task), parked_by(task), startable(task)),
       (200, ("scheduled", "alpha", False), None, False))
# Naming the Agent the Card already has is no handoff (kanban_db_respawn_guard._is_handoff_event: `from` equals the assignee),
# so the respawn guard for an Agent's open pull request (`active_pr`) still holds, and the Engine's failure count is kept.
assigned = conn.execute("SELECT kind, payload FROM task_events WHERE task_id = ? AND kind = 'assigned' ORDER BY id DESC LIMIT 1", (task,)).fetchone()
expect("park: the Agent named is no handoff, the failure count kept", (guard._is_handoff_event(assigned["kind"], assigned["payload"]), kb.get_task(conn, task).consecutive_failures),
       (False, 1))
expect("park: Continue lets it go on", (patch(task, {"status": "ready"}), where(task)[0], startable(task)), (200, "ready", True))
# Taking the Agent off and giving it back would be a handoff (`from` none), which lifts that guard.
task = running(); reclaim(task); patch(task, {"assignee": ""}); patch(task, {"assignee": "alpha"})
assigned = conn.execute("SELECT kind, payload FROM task_events WHERE task_id = ? AND kind = 'assigned' ORDER BY id DESC LIMIT 1", (task,)).fetchone()
expect("an Agent given back is a handoff", guard._is_handoff_event(assigned["kind"], assigned["payload"]), True)

# A reviewer's Run goes back to review on its reclaim, and the park is refused there with nothing changed; the reclaim
# asked again finds no Run, so the Card stays in review with its Agent.
task = running(); kb.request_review(conn, task, summary="Draft ready", expected_run_id=kb.get_task(conn, task).current_run_id)
kb.claim_review_task(conn, task)
expect("review: the reviewer's Run stopped goes back to review", (reclaim(task), where(task)), (200, ("review", "alpha", False)))
expect("review: the park is refused, nothing changed", (patch(task, {"assignee": "alpha", "status": "scheduled"}), where(task)),
       (409, ("review", "alpha", False)))
expect("review: no Run to stop again", reclaim(task), 409)
sys.exit(1 if failed else 0)
