"""What `session_search` answers in each chat, run as the Engine's own agent loop runs it (hermes_cli/middleware.py
run_tool_execution_middleware over agent/inline_tool_executors.py), with gtmworks's plugin loaded by the Engine itself."""
import json, logging, os, pathlib, sys, threading, types
from http.server import BaseHTTPRequestHandler, HTTPServer

sys.path.insert(0, "/opt/hermes")
logging.disable(logging.CRITICAL)
MAIN, OTHER = "co-" + "a" * 32, "ag-" + "b" * 32
root = pathlib.Path(os.environ["HERMES_HOME"])
home = root / "profiles" / MAIN
for one in (home, root / "profiles" / OTHER):
    one.mkdir(parents=True)
    (one / "config.yaml").write_text("{}\n")
os.environ["HERMES_HOME"] = str(home)

from hermes_state import SessionDB  # noqa: E402

store = SessionDB(db_path=home / "state.db")
def session(name, source, title, words, parent=None, db=store):
    db.create_session(session_id=name, source=source, model="m", parent_session_id=parent)
    if title:
        db.set_session_title(name, title)
    db.append_message(name, role="user", content=f"{words} heron")
    db.append_message(name, role="assistant", content=f"noted: {words}")
session("nour-old", "tui", "Nour one", "nour-codeword")
session("nour-now", "tui", "Nour two", "what now")
session("omar-one", "tui", "Omar one", "omar-codeword")
# A Team chat once used: the Engine writes `local` over the label it was made with (session_rules/surfaces.py).
session("team", "local", "Bot Chat", "team-codeword")
session("shell", "cli", "Server", "shell-codeword")
session("routine", "cron", None, "routine-codeword")
session("mention", "api_server", None, "mention-codeword")
session("nour-first", "tui", "Nour three", "first-codeword")
store.end_session("nour-first", "compression")
session("nour-next", "tui", None, "next-codeword", parent="nour-first")
session("child", "subagent", None, "child-codeword", parent="nour-now")
for at in range(1200):
    store.append_message("omar-one", role="user", content=f"heron {at}")
elsewhere = SessionDB(db_path=root / "profiles" / OTHER / "state.db")
session("nour-there", "tui", "Nour there", "there-codeword", db=elsewhere)
session("omar-there", "tui", "Omar there", "omar-there-codeword", db=elsewhere)

NOUR, OMAR = {"nour-old", "nour-now", "nour-next", "nour-there"}, {"omar-one", "omar-there"}
down = {"now": False}
class Gtmworks(BaseHTTPRequestHandler):
    def do_POST(self):
        asked = json.loads(self.rfile.read(int(self.headers["content-length"])))
        assert self.path == "/api/agent-recall" and self.headers["authorization"] == "Bearer probe-only-key"
        assert self.headers["x-gtmworks-profile"] == MAIN
        held = next((one for one in asked["sessions"] if one in NOUR | OMAR), None)
        own = NOUR if held in NOUR else NOUR | OMAR if held in OMAR else set()
        body = json.dumps({"recall": {"own": sorted(own), "others": sorted((NOUR | OMAR) - own)}}).encode()
        self.send_response(503 if down["now"] else 200); self.end_headers(); self.wfile.write(body)
    def log_message(self, *_args):
        pass
threading.Thread(target=HTTPServer(("127.0.0.1", 8099), Gtmworks).serve_forever, daemon=True).start()

from agent import inline_tool_executors  # noqa: E402
from hermes_cli.middleware import run_tool_execution_middleware  # noqa: E402
from hermes_cli.plugins import has_middleware  # noqa: E402
import model_tools  # noqa: E402

agent = types.SimpleNamespace(session_id="", _get_session_db_for_recall=lambda: store)
ran = []
def native(args):
    ran.append(inline_tool_executors._session_search(agent, args, None))
    return ran[-1]
def call(chat, **args):
    agent.session_id = chat
    return json.loads(run_tool_execution_middleware("session_search", args, native, session_id=chat))
def names(answer):
    return sorted(one["session_id"] for one in answer.get("results", []))
failed = []
def line(number, what, got, right):
    print(f"{number} {what}: {got}")
    if got != right:
        failed.append(number)
print("image", os.environ.get("PROBE_IMAGE", ""))
line("1", "the plugin's wrap is in place", has_middleware("tool_execution"), True)
line("2", "browse in Nour's Conversation", names(call("nour-now")), ["nour-next", "nour-old", "routine", "team"])
line("3", "browse in the Administrator's Conversation holds everyone's", set(names(call("omar-one"))) >= {"nour-old", "nour-now", "team"}, True)
line("4", "browse in the Team chat", names(call("team")), ["routine"])
line("5", "search in Nour's, a word another's Conversation holds 1,200 times", names(call("nour-now", query="heron", limit=10)), ["nour-first", "nour-old", "routine", "team"])
line("6", "search for a word everybody's holds a part of", names(call("nour-now", query="codeword", limit=10)), ["nour-first", "nour-old", "routine", "team"])
line("7", "search for another's title", names(call("nour-now", query="Omar one", limit=10)), [])
line("8", "read another's by its id", call("nour-now", session_id="omar-one").get("success"), False)
line("9", "scroll in another's", call("nour-now", session_id="omar-one", around_message_id=5).get("success"), False)
line("10", "read another's from the Team chat, and a person's own there", [call("team", session_id=one).get("success") for one in ("omar-one", "nour-old")], [False, False])
line("11", "read what the server's own command line said", call("nour-now", session_id="shell").get("success"), False)
line("12", "read a Plan card's Run that is not theirs", call("nour-now", session_id="mention").get("success"), False)
own = call("nour-now", session_id="nour-old")
line("13", "read their own by its id", [own.get("success"), own["messages"][0]["content"], own["link"]], [True, "nour-codeword heron", f"@session:{MAIN}/nour-old"])
line("14", "read the earlier part of their own", call("nour-now", session_id="nour-first").get("success"), True)
line("15", "read a sub-agent of this chat", call("nour-now", session_id="child").get("success"), True)
there = call("nour-now", session_id=f"@session:{OTHER}/nour-there")
line("16", "read their own with another Agent, by its link", [there.get("success"), there.get("link")], [True, f"@session:{OTHER}/nour-there"])
line("17", "read another's with another Agent, by its link and by the profile", [call("nour-now", session_id=f"{OTHER}/omar-there").get("success"), call("nour-now", session_id="omar-there", profile=OTHER).get("success")], [False, False])
line("18", "browse another Agent", [names(call("nour-now", profile=OTHER)), [one["link"] for one in call("nour-now", profile=OTHER)["results"]]], [["nour-there"], [f"@session:{OTHER}/nour-there"]])
line("19", "a profile that is not there", call("nour-now", profile="ag-none", query="heron").get("success"), False)

line("20", "what the tool itself found while the wrap answered", {json.loads(one).get("count") for one in ran}, {0})
line("21", "without the wrap the store is whole", json.loads(native({"session_id": "omar-one"})).get("success"), True)
refused = json.loads(run_tool_execution_middleware("session_search", {}, lambda _args: json.dumps({"error": "blocked"}), session_id="nour-now"))
line("22", "a call another check refused stays refused", refused, {"error": "blocked"})
line("23", "a script's call reaches no such tool", json.loads(model_tools.handle_function_call("session_search", {}, session_id="nour-now", task_id="t")), {"error": "session_search must be handled by the agent loop"})
# Since v1 a Team chat gtmworks makes is one of Hermes's own app, and a chat of that app is not one by that alone.
session("team-new", "desktop", "Bot Chat #2", "new-team-codeword")
session("app", "desktop", "Server app", "app-codeword")
line("26", "read a Team chat made since v1, and the server's own app chat", [call("nour-now", session_id=one).get("success") for one in ("team-new", "app")], [True, False])
line("27", "search inside another's, and inside their own", [call("nour-now", session_id="omar-one", query="heron").get("success"), names(call("nour-now", session_id="nour-old", query="heron"))[:1]], [False, ["nour-old"]])
line("28", "scroll by the id of another's message, from their own", call("nour-now", session_id="nour-old", around_message_id=5).get("session_id"), "nour-old")
# The same label is on every used session of the server's own machine, and a Team chat never used keeps the one it was made with.
session("shell-used", "local", "Server, used", "used-codeword")
session("team-unused", "cli", "Bot Chat #3", "unused-codeword")
session("omar-two", "local", "Bot Chat #4", "omar-two-codeword")
OMAR.add("omar-two")
session("task", "kanban", None, "task-codeword")
spoken = store.get_messages("team")[0]["id"]
line("29", "search, read and scroll the Team chat from a Routine, and from a Task", [[names(call(chat, query="team-codeword")), call(chat, session_id="team").get("success"), call(chat, session_id="team", around_message_id=spoken).get("success")] for chat in ("routine", "task")], [[["team", "team-new"], True, True]] * 2)
line("30", "read there a Team chat never used, the server's own command line once used, and a person's Conversation titled as a Team chat", [call("routine", session_id=one).get("success") for one in ("team-unused", "shell-used", "omar-two")], [True, False, False])
down["now"] = True
line("24", "gtmworks does not answer", [call("nour-now").get("success"), call("nour-now", session_id="nour-old").get("success")], [False, False])
line("25", "another tool goes on as it was", "error" not in json.loads(model_tools.handle_function_call("skills_list", {}, session_id="nour-now", task_id="t")), True)
print("failed:", ", ".join(failed) or "none")
sys.exit(1 if failed else 0)
