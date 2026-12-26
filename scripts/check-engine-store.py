"""What gtmworks's plugin takes from a session store, asked of a real one inside the pinned Engine image (#4864).

    python - make | walk    (HERMES_HOME names the profile's folder; the install job runs both, scripts/ci-install-check.sh)

An import that loads says nothing of a verb whose arguments or answer changed, so each verb of the plugin's session_store.py is
called here on a store the Engine itself wrote. ``make`` writes the sessions through the Engine's own interface; ``walk`` asks.
A sub-agent's row is among them (#3534, #3558): no read and no resume lands in it."""
import importlib.util
import os
import sys
from pathlib import Path

sys.path.insert(0, "/opt/hermes")
spec = importlib.util.spec_from_file_location("gtmworks_store", "/opt/hermes/plugins/gtmworks/session_store.py")
store = importlib.util.module_from_spec(spec)
spec.loader.exec_module(store)
home = Path(os.environ["HERMES_HOME"])


def make():
    from persistence.conversation.messages import NewMessage
    from persistence.conversation.sessions import NewSession
    db = store.acquire(home)
    try:
        for sid, source, parent in (("chat", "tui", None), ("helped", "tui", None), ("helped-sub", "subagent", "helped"), ("empty", "cron", None)):
            db._held.sessions.create(NewSession(session_id=sid, source=source, parent_session_id=parent))
        for sid, words in (("chat", ("Plan the launch", "Two are ready.")), ("helped", ("Do it", "Done.")), ("helped-sub", ("Look", "Looked."))):
            for role, content in zip(("user", "assistant"), words):
                db._held.messages.append(sid, NewMessage(role=role, content=content))
        db._held.sessions.set_title("chat", "Bot Chat")
        team(db)
    finally:
        store.release(db)


def team(db):
    """A Team chat compressed in place and then into a session of its own, with a call, its output and the Engine's own note (#5082)."""
    from persistence.conversation.messages import NewMessage
    from persistence.conversation.sessions import NewSession
    def add(sid, role, content, **more):
        db._held.messages.append(sid, NewMessage(role=role, content=content, **more))
    db._held.sessions.create(NewSession(session_id="team", source="tui"))
    add("team", "user", "Message from Mona: the first heron")
    add("team", "assistant", "looking", tool_calls=[{"id": "c", "type": "function", "function": {"name": "terminal", "arguments": '{"command": "heron"}'}}])
    add("team", "tool", "heron output", tool_call_id="c", tool_name="terminal")
    add("team", "user", "[System: the heron model is in use now]", display_kind="model_switch")
    add("team", "assistant", "جاهزة أصور القهوة الجديدة")
    db._held.messages.compact("team", [NewMessage(role="user", content="[CONTEXT COMPACTION] a heron, in short"), NewMessage(role="assistant", content="ok")])
    db._held.sessions.end("team", "compression")
    db._held.sessions.create(NewSession(session_id="team-2", source="tui", parent_session_id="team"))
    add("team-2", "assistant", "The second heron")


def said_in_team(db):
    """The words said in it, by the plugin's own search: before each compression too, and nothing nobody said."""
    named = importlib.util.spec_from_file_location("gtmworks_search", "/opt/hermes/plugins/gtmworks/session_search.py")
    search = importlib.util.module_from_spec(named)
    named.loader.exec_module(search)
    def words(text):
        return sorted(one["row"]["content"] for one in search.said(db, text, "team"))
    assert words("heron") == ["Message from Mona: the first heron", "The second heron"], words("heron")
    assert words("القهوه") == words("قهوة") == ["جاهزة أصور القهوة الجديدة"], words("القهوه")
    assert words("launch") == []
    assert {hit["session"] for hit in search.find(db, "heron", ["team"], limit=5)} == {"team"}
    # Each with the message it is in (#5299), but for the words beside a call.
    placed = {hit["row"]["content"] for hit in search.find(db, "heron", ["team"], limit=5)}
    assert placed == {"The second heron", "Message from Mona: the first heron", "[CONTEXT COMPACTION] a heron, in short"}, placed
    assert ["row" in hit for hit in search.find(db, "looking", ["team"], limit=5)] == [False]
    assert [hit["row"]["content"] for hit in search.find(db, "second", ["team"], limit=5)] == ["The second heron"]
    assert [hit["row"]["content"] for hit in search.find(db, "القهوه", ["team"], limit=5)] == ["جاهزة أصور القهوة الجديدة"]
    assert search.find(db, "heron", ["chat"], limit=5) == []


def walk():
    db = store.acquire(home)
    try:
        assert db.home == home, db.home
        assert db.session("chat")["id"] == "chat" and db.session("nobody") is None
        assert db.titled("Bot Chat")["id"] == "chat" and db.titled("None such") is None
        assert (db.landing("chat"), db.landing("helped")) == ("chat", "helped"), db.landing("helped")
        assert (db.tip("chat"), db.lineage("chat")) == ("chat", ["chat"])
        said = db.messages("chat", limit=1)
        assert [row["content"] for row in said] == ["Two are ready."] and said[0]["session_id"] == "chat", said
        assert [row["content"] for row in db.messages("chat", limit=5, offset=1, compacted=False, ancestors=False)] == ["Plan the launch"]
        rows, total = db.recent(10)
        assert {"chat", "helped"} <= {row["id"] for row in rows} and "helped-sub" not in {row["id"] for row in rows} and total >= 2, rows
        assert db.listed(["chat", "nobody"]) == [next(row for row in rows if row["id"] == "chat")], db.listed(["chat"])
        assert {"chat", "helped"} <= {row["id"] for row in db.newest_started(10)}
        assert db.job_runs("no-such-job", 5) == []
        found = db.search("launch*", roles=["user", "assistant"], limit=5)
        assert [(one["session_id"], one["role"]) for one in found] == [("chat", "user")] and "launch" in found[0]["snippet"], found
        # Of the sessions named alone (#5082), and the message a hit is in.
        assert [one["id"] for one in db.search("launch*", roles=["user"], limit=5, sessions=["chat"])] == [found[0]["id"]]
        assert db.search("launch*", roles=["user"], limit=5, sessions=["helped"]) == []
        assert db.message("chat", found[0]["id"])["content"] == "Plan the launch" and db.message("helped", found[0]["id"]) is None
        said_in_team(db)
        assert db.say_stopped("chat", said[0]["id"]) is True and db.say_stopped("helped", said[0]["id"]) is False
        assert db.messages("chat", limit=1)[0]["display_metadata"] == {"interrupted": True}
        assert db.refresh_prompts() < db.refresh_prompts()
        with db.reading() as conn:
            assert conn.execute("SELECT COUNT(*) AS n FROM messages WHERE session_id = 'chat'").fetchone()["n"] == 2
            try:
                conn.execute("DELETE FROM messages")
            except Exception as refused:
                assert "readonly" in str(refused), refused
            else:
                sys.exit("the reading connection writes")
        assert db.session("empty") is None or db.drop_empty("empty") is True
        assert db.session("empty") is None and db.drop_empty("chat") is False
    finally:
        store.release(db)


{"make": make, "walk": walk}[sys.argv[1]]()
print("engine store " + sys.argv[1] + ": ok")
