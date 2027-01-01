"""A Company's Saved figures and its Targets (#5940, ADR 0102, ADR 0112): what each is, how it is read, checked, doubted and corrected, and
the verdict at a window's close. figure_ask.py asks an App, figure_five.py reads the Numbers page's own figures, figure_store.py keeps it
all, and figure_routes.py answers gtmworks and holds the watch.

- A **version** is one question. The one in use is read; one that waits is a new figure or a correction, with its last eight closed windows
  worked out, and only an Administrator's press puts it in use. A figure's name, unit, window and better way are its own: with another of
  those it is another figure.
- A **check** is an Agent's own value of a closed window beside the one asked again here. Two that differ are a **doubt** at once.
- A doubt of the main Agent or of an Agent that checked the version holds the verdict. That of the Agent that looks after the figure is
  shown and holds nothing, whoever it is: who is held to a number has no say over its measure. An Agent's own check of the same
  window that agrees ends its doubt.
- A **verdict** is given once, when its window is over where the Company is, on the value read then, and is never worked out again.

Who may press what is gtmworks's (app/api/numbers/figures): a press comes with its id there, and an Agent's act carries no press.
"""
from __future__ import annotations

import contextlib
import json
import logging
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time as clock_time, timedelta
from decimal import Decimal

from . import figure_ask, figure_store as store
from .app_read import CALL_SECONDS, CURRENCY, KEPT_FOR, SECONDS, Unread, now as clock_now
from .figure_ask import decimal_of, written
from .figure_five import FIVE, LESS, MONEY, TARGETED

WINDOWS = ("week", "month")
# The way a Target on a figure goes, by which of it is better.
WAY = {"more": "least", "less": "most"}
# What the page calls its own figures: a Saved figure by one of these names would be taken for it.
OWN_NAMES = {"ad spend", "spend", "visits", "leads", "sales", "revenue", "cost per lead", "cost per sale"}
# What is worked out of a question before a person is asked to put it in use, and how far back a figure is shown.
WORKED = 8
SHOWN = 12
MOST = {"name": 80, "sentence": 300, "unit": 20, "app": 64, "tool": 128, "words": 500, "why": 300}
MOST_QUESTION = 8000
MOST_READINGS = 200
# An App that just failed is not asked the same again at once: the Engine holds a server back for everybody after a few errors.
REST = 60
WATCH_EVERY = 3600

logger = logging.getLogger(__name__)


class NotAsked(Unread):
    """The time of a request ran out before the App's turn came."""


class Refused(Exception):
    """An act that is not done: ``why`` is its word, and ``said`` the App's own, when it gave one."""

    def __init__(self, why: str, said: str | None = None):
        super().__init__(why)
        self.answer = {"state": "refused", "why": why, **({"said": said} if said else {})}


def window_of(kind: str, day: date) -> tuple[date, date]:
    """The first and the last day of the week (from Monday) or the month a day is in."""
    if kind == "week":
        first = day - timedelta(days=day.weekday())
        return first, first + timedelta(days=6)
    first = day.replace(day=1)
    return first, (first + timedelta(days=32)).replace(day=1) - timedelta(days=1)


def closed(kind: str, today: date, many: int) -> list[dict]:
    """The last `many` windows that are over, the oldest first."""
    found, at = [], window_of(kind, today)[0]
    for _ in range(many):
        first, last = window_of(kind, at - timedelta(days=1))
        found.insert(0, {"since": first.isoformat(), "until": last.isoformat()})
        at = first
    return found


def _line(value, most: int, why: str) -> str:
    words = " ".join(value.split()) if isinstance(value, str) else ""
    if not words or len(words) > most:
        raise Refused(why)
    return words


def _question(value, why: str) -> dict:
    if not isinstance(value, dict) or len(json.dumps(value)) > MOST_QUESTION:
        raise Refused(why)
    if not figure_ask.dated(value):
        raise Refused("no_days")
    return value


def _path(value) -> list[str] | None:
    if value is None:
        return None
    if not isinstance(value, list) or not 0 < len(value) <= 10 or not all(isinstance(one, str) and 0 < len(one) <= 200 for one in value):
        raise Refused("path")
    return value


def _value(value) -> Decimal:
    found = decimal_of(value)
    if found is None:
        raise Refused("value")
    return found


class Company:
    """One Company's figures: `main` and `profiles` its Engine's names, `scope(profile)` enters one, `ask` is
    figure_ask.engine_ask, `five` its own figures of the page, and `held(profile)` the Apps an Agent has on."""

    def __init__(self, main: str, profiles: list[str], scope, ask, five, held, *, clock=time.time, now=clock_now, seconds: float = SECONDS):
        self.main, self.profiles, self.scope, self.ask, self.five, self.held = main, profiles, scope, ask, five, held
        self.clock, self.until = clock, time.monotonic() + seconds
        with scope(main):
            here = now()
        self.zone, self.today = here.tzinfo, here.date()

    @contextlib.contextmanager
    def _db(self):
        with self.scope(self.main), store.opened() as db:
            yield db

    # How a window is read.

    def _over(self, span: dict) -> float:
        """The moment a window is over where the Company is."""
        return datetime.combine(date.fromisoformat(span["until"]) + timedelta(days=1), clock_time(), self.zone).timestamp()

    def _stamp(self, at: float | None) -> str | None:
        return None if at is None else datetime.fromtimestamp(at, self.zone).isoformat(timespec="seconds")

    def _open(self, kind: str) -> dict:
        """The window that is not over yet, up to today."""
        first, last = window_of(kind, self.today)
        return {"since": first.isoformat(), "until": last.isoformat()}

    def _asked(self, version: dict, span: dict) -> tuple[Decimal, Decimal | None]:
        """One version's number for a window, and how many it leaves out. What could not be counted of those leaves the number."""
        reader, until = version["reader"], min(span["until"], self.today.isoformat())
        if reader not in self.profiles or version["app"] not in self.held(reader):
            raise Unread("no_app")

        def number(question: dict, unit: str) -> Decimal:
            left = self.until - time.monotonic()
            if left <= 1:
                raise NotAsked("time")
            with self.scope(reader):
                raw = self.ask(version["app"], version["tool"], figure_ask.asked(question, span["since"], until, self.zone), min(CALL_SECONDS, left))
            try:
                return figure_ask.number_in(figure_ask.body_in(raw), version["path"], unit)
            except RecursionError as error:
                raise Unread("text") from error
        found, left_out = number(version["question"], version["unit"]), None
        if version["left_question"]:
            try:
                left_out = number(version["left_question"], "")
            except Unread as unread:
                logger.info("gtmworks: what a figure leaves out could not be counted: %s %s", unread, unread.said or "")
        return found, left_out

    def _keep(self, figure: str, version: dict, span: dict, found: tuple[Decimal, Decimal | None]) -> dict:
        value, left_out = found
        with self._db() as db:
            store.put(db, "figure_readings", figure=figure, version=version["version"], **span, value=written(value), at=self.clock(),
                      left_out=None if left_out is None else written(left_out), app=version["app"], tool=version["tool"], reader=version["reader"])
            db.execute("DELETE FROM figure_unread WHERE figure = ? AND version = ? AND since = ?", (figure, version["version"], span["since"]))
            return store.reading(db, figure, version["version"], span["since"])

    def _read(self, figure: str, version: dict, span: dict, fresh: bool = False) -> dict:
        """A window by one version: the reading kept a short while ago, or after the window was over, or the App's answer now. One
        that could not be read has ``why``."""
        number, asked = version["version"], self.clock()
        with self._db() as db:
            kept, failed = store.reading(db, figure, number, span["since"]), store.unread(db, figure, number, span["since"])
        over = self._over(span)
        if not fresh:
            if kept and kept["at"] >= over:
                return kept
            # A reading takes away what failed before it, so what failed is the later of the two, and an older value is not shown over it.
            if failed and asked - failed["at"] < REST:
                return failed
            if kept and not failed and asked < over and asked - kept["at"] < KEPT_FOR:
                return kept
        try:
            return self._keep(figure, version, span, self._asked(version, span))
        except NotAsked as unread:
            # Nothing was asked, so nothing failed: a window still open stands as it was last read, and says when.
            return failed or (kept if kept and asked < over else {"why": str(unread), "said": None, "began": asked})
        except Unread as unread:
            with self._db() as db:
                began = failed["began"] if failed else store.one(
                    db, "SELECT MIN(began) AS at FROM figure_unread WHERE figure = ? AND version = ? AND at > "
                    "COALESCE((SELECT MAX(at) FROM figure_readings WHERE figure = ? AND version = ?), 0)", figure, number, figure, number)["at"] or asked
                store.put(db, "figure_unread", figure=figure, version=number, since=span["since"], why=str(unread), said=unread.said, began=began, at=self.clock())
                return store.unread(db, figure, number, span["since"])

    def _work_out(self, found: dict, version: dict, fresh: bool = False) -> None:
        """The last eight closed windows by one version. At the first the App does not answer the rest are left for the watch."""
        failed: list[bool] = []

        def one(span: dict) -> None:
            if not failed and "why" in self._read(found["id"], version, span, fresh):
                failed.append(True)
        with ThreadPoolExecutor(max_workers=2, thread_name_prefix="gtmworks-figure") as pool:
            list(pool.map(one, reversed(closed(found["window"], self.today, WORKED))))

    # What stands about a figure.

    def _looks_after(self, db, key: str) -> str:
        kept = store.care(db, key)
        return kept["profile"] if kept and kept["profile"] in self.profiles else self.main

    def _checks(self, db, figure: str, version: int) -> list[dict]:
        return store.rows(db, "SELECT * FROM figure_checks WHERE figure = ? AND version = ? ORDER BY n DESC", figure, version)

    def _doubts(self, db, figure: str, version: int) -> list[dict]:
        """The doubts that stand, each with whether it holds the verdict."""
        looks_after, checked = self._looks_after(db, figure), {row["by"] for row in self._checks(db, figure, version)}
        return [{**row, "holds": row["by"] != looks_after and (row["by"] == self.main or row["by"] in checked)}
                for row in store.rows(db, "SELECT * FROM figure_doubts WHERE figure = ? AND version = ? ORDER BY at", figure, version) if row["by"] in self.profiles]

    def _wants(self, db, found: dict, version: int, looks_after: str) -> str | None:
        """What a version still wants before a person may put it in use: the main Agent's check that agreed, no doubt that holds,
        when the main Agent is the one held to the figure another Agent's check as well, and each of the eight windows asked for."""
        figure, window = found["id"], found["window"]
        last: dict[str, bool] = {}
        for row in self._checks(db, figure, version):
            last.setdefault(row["by"], row["ours"] == row["theirs"])
        if any(one["holds"] for one in self._doubts(db, figure, version)):
            return "doubted"
        if not last.get(self.main):
            return "unchecked"
        if looks_after == self.main and not any(agreed and by != self.main and by in self.profiles for by, agreed in last.items()):
            return "second"
        if any(not store.reading(db, figure, version, span["since"]) and not store.unread(db, figure, version, span["since"]) for span in closed(window, self.today, WORKED)):
            return "working"
        return None

    def _shown_version(self, db, found: dict, version: dict, was: dict | None = None) -> dict:
        number, figure = version["version"], found["id"]
        said = {"version": number, "sentence": version["sentence"], "app": version["app"], "tool": version["tool"], "question": version["question"], "path": version["path"],
                "leaves_out": version["left_words"] and {"words": version["left_words"], "question": version["left_question"]},
                "reader": version["reader"], "by": version["by"], "at": self._stamp(version["at"]), "why": version["why"], "placed_on": version["placed_on"], "press": version["press"],
                "checks": [{"by": row["by"], "since": row["since"], "until": row["until"], "ours": row["ours"], "theirs": row["theirs"], "words": row["words"],
                            "at": self._stamp(row["at"])} for row in self._checks(db, figure, number)[:20]],
                "doubts": self._said_doubts(db, figure, number)}
        if version["placed_on"]:
            return said

        def worked(span: dict) -> dict:
            kept, old = store.reading(db, figure, number, span["since"]), was and store.reading(db, figure, was["version"], span["since"])
            return {**self._row(span, kept, store.unread(db, figure, number, span["since"])), **({"was": old["value"] if old else None} if was else {})}
        return {**said, "wants": self._wants(db, found, number, self._looks_after(db, figure)),
                "windows": [worked(span) for span in closed(found["window"], self.today, WORKED)]}

    def _said_doubts(self, db, figure: str, version: int) -> list[dict]:
        return [{"by": row["by"], "since": row["since"], "until": row["until"], "value": row["value"], "words": row["words"], "at": self._stamp(row["at"]), "holds": row["holds"]}
                for row in self._doubts(db, figure, version)]

    def _said_value(self, read: dict, unit: str) -> dict:
        if "why" in read:
            return {"state": "unread", "why": read["why"], "said": read["said"], "began": self._stamp(read["began"])}
        return {"state": "read", "values": [{"value": read["value"], "unit": unit}], "at": self._stamp(read["at"]), "left_out": read["left_out"]}

    @staticmethod
    def _row(span: dict, kept: dict | None, failed: dict | None) -> dict:
        """A window in a chart or a table: its value, or why there is none when it was asked for."""
        return {**span, "value": kept["value"] if kept else None, **({"unread": {"why": failed["why"], "said": failed["said"]}} if failed and not kept else {})}

    def _series(self, db, found: dict) -> list[dict]:
        """The windows of a figure in use, each by the version that was in use at its end and as it was first read after it. The
        one that is not over is as it was last read, and says so."""
        placed = [row for row in found["versions"] if row["placed_on"]]
        windows, series = [*closed(found["window"], self.today, SHOWN), {**self._open(found["window"]), "open": True}], []
        for span in windows:
            version = next((row for row in reversed(placed) if row["placed_on"] <= span["until"]), placed[0])["version"]
            failed = store.unread(db, found["id"], version, span["since"])
            if span.get("open"):
                row = None if failed else store.reading(db, found["id"], version, span["since"])
            else:
                row = store.one(db, "SELECT * FROM figure_readings WHERE figure = ? AND version = ? AND since = ? AND at >= ? ORDER BY n LIMIT 1", found["id"], version, span["since"], self._over(span))
            series.append({**self._row(span, row, failed), "version": version})
        # What was before the first reading is no gap in the figure.
        first = next((at for at, one in enumerate(series) if one["value"] is not None), len(series))
        return series[first:]

    def _targets(self, key: str, kinds, way: str, value_of) -> list[dict]:
        """The Target of the window that is not over, with the value so far, and the verdicts before, for each kind of window."""
        said = []
        for kind in kinds:
            span = self._open(kind)
            with self._db() as db:
                target = store.target(db, key, kind, span["since"])
                verdicts = store.rows(db, "SELECT * FROM figure_verdicts WHERE key = ? AND window = ? ORDER BY since DESC LIMIT ?", key, kind, SHOWN)
            if target or verdicts:
                said.append({"window": kind, **span, "days_left": self._days_left(span), "way": way,
                             "target": target and {"number": target["number"], "unit": target["unit"], "only": bool(target["only"]), "press": target["press"]},
                             "value": value_of(span) if target else None,
                             "verdicts": [{**{name: row[name] for name in ("since", "until", "number", "unit", "way", "value", "missed", "version")},
                                           "reached": bool(row["reached"]), "read_at": self._stamp(row["read_at"])} for row in verdicts]})
        return said

    def _days_left(self, span: dict) -> int:
        return (date.fromisoformat(span["until"]) - self.today).days

    def _shown(self, found: dict, fresh: bool = False) -> dict:
        """A Saved figure as the page and the Agents' tool give it."""
        used, waits, unit = store.in_use(found), store.waiting(found), found["unit"]
        span, source = self._open(found["window"]), used or waits
        value = self._said_value(self._read(found["id"], used, span, fresh), unit) if used else None
        targets = self._targets(found["id"], (found["window"],), WAY[found["better"]], lambda _span: value) if used else []
        with self._db() as db:
            return {"key": found["id"], "name": found["name"], "saved": True, "unit": unit, "better": found["better"], "sentence": source["sentence"], "source": f"{source['app']} · {source['tool']}",
                    "window": {"kind": found["window"], **span, "days_left": self._days_left(span)}, "value": value, "looks_after": self._looks_after(db, found["id"]), "targets": targets,
                    "doubts": self._said_doubts(db, found["id"], used["version"]) if used else [],
                    "in_use": used and self._shown_version(db, found, used), "waiting": waits and self._shown_version(db, found, waits, used),
                    "series": self._series(db, found) if used else []}

    def _shown_five(self, key: str, span: dict | None) -> dict:
        """A figure of the page in the same shape, over the page's days (`span`), or with its Targets alone."""
        value = lambda days: self._five_value(key, days)  # noqa: E731
        better = "less" if key in LESS else "more"
        said = {"key": key, "name": key, "saved": False, "better": better, "targets": self._targets(key, WINDOWS, WAY[better], value) if key in TARGETED else []}
        with self._db() as db:
            said["looks_after"] = self._looks_after(db, key)
        if span is None:
            return said
        read = self._five_value(key, span)
        return {**said, "sentence": read.pop("sentence"), "source": read.pop("source"), "window": {"kind": "days", **span, "days_left": 0}, "value": read, "doubts": []}

    def _five_value(self, key: str, span: dict) -> dict:
        read = self.five.read(key, {**span, "until": min(span["until"], self.today.isoformat())})
        return {**read, **({"at": self._stamp(read["at"])} if read["state"] == "read" else {})}

    # What gtmworks and the Agents ask.

    def page(self, fresh: str | None = None) -> dict:
        """What the Numbers page shows beside its own figures: every Saved figure, and the Targets of its own."""
        with self._db() as db:
            found = store.live(db)
        with ThreadPoolExecutor(max_workers=4, thread_name_prefix="gtmworks-figures") as pool:
            own = pool.map(lambda key: self._shown_five(key, None), TARGETED)
            saved = list(pool.map(lambda one: self._shown(one, fresh == one["id"]), found))
            return {"state": "read", "today": self.today.isoformat(), "figures": saved, "own": list(own)}

    def told(self, name: str | None, days: int, before: int | None = None) -> dict:
        """What the Agents' tool gives: every figure in one shape, or one Saved figure with the readings kept of it, the newest
        first and, with `before`, those older than that one."""
        if name is None:
            with self._db() as db:
                found = store.live(db)
            until = self.today - timedelta(days=1)
            span = {"since": (self.today - timedelta(days=days)).isoformat(), "until": until.isoformat()}
            return {"state": "read", "today": self.today.isoformat(), "figures": [*(self._shown_five(key, span) for key in FIVE), *map(self._shown, found)]}
        found = self._figure(name)
        said = self._shown(found)
        with self._db() as db:
            kept = store.rows(db, "SELECT * FROM figure_readings WHERE figure = ? AND (? IS NULL OR n < ?) ORDER BY n DESC LIMIT ?", found["id"], before, before, MOST_READINGS + 1)
            versions = [self._shown_version(db, found, one) for one in found["versions"] if one["placed_on"]]
        return {"state": "read", "today": self.today.isoformat(), "figure": {**said, "versions": versions, "older_readings": len(kept) > MOST_READINGS, "readings": [
            {**{name: row[name] for name in ("n", "version", "since", "until", "value", "left_out")}, "at": self._stamp(row["at"]), "source": f"{row['app']} · {row['tool']}"} for row in kept[:MOST_READINGS]]}}

    def _figure(self, name) -> dict:
        with self._db() as db:
            found = store.figure(db, name) if isinstance(name, str) else None
        if found is None:
            raise Refused("own_figure" if name in FIVE else "unknown")
        return found

    # What an Agent does.

    def _version(self, by: str, given: dict, number: int) -> dict:
        """A question as an Agent gave it, with the sign-in that reads it: the one there is, the Agent's own, or for the main Agent that of
        any Agent that holds the App."""
        # An Agent knows an App by its tools' names, in which the Engine writes a dash as an underscore.
        asked, left = _line(given.get("app"), MOST["app"], "app_name").replace("-", "_"), given.get("leaves_out")
        if left is not None and not (left and isinstance(left, dict)):
            raise Refused("leaves_out")
        holders = [(one, app) for one in (given.get("reader"), by, *(self.profiles if by == self.main else ())) if one in self.profiles for app in self.held(one) if app.replace("-", "_") == asked]
        if not holders:
            raise Refused("no_app")
        reader, app = holders[0]
        return {"version": number, "sentence": _line(given.get("sentence"), MOST["sentence"], "sentence"), "app": app, "tool": _line(given.get("tool"), MOST["tool"], "tool"),
                "question": _question(given.get("question"), "question"), "path": _path(given.get("path")), "left_words": left and _line(left.get("words"), MOST["sentence"], "leaves_out"),
                "left_question": left and _question(left.get("question"), "leaves_out"), "reader": reader, "by": by, "why": given.get("why"), "at": self.clock(), "placed_on": None, "press": None}

    def _save(self, found: dict, version: dict, before=None) -> dict:
        """A version kept once the App has answered it for the last window that is over, with the seven before it worked out next."""
        last = closed(found["window"], self.today, 1)[0]
        version = {**version, "unit": found["unit"]}
        try:
            number = self._asked(version, last)
        except Unread as unread:
            raise Refused(str(unread), unread.said) from unread
        with self._db() as db:
            if before:
                before(db)
            store.put(db, "figure_versions", figure=found["id"], **{name: json.dumps(value) if name in ("question", "path", "left_question") and value is not None else value
                                                                   for name, value in version.items() if name != "unit"})
        self._keep(found["id"], version, last, number)
        self._work_out(found, version)
        return self._figure(found["id"])

    def propose(self, by: str, given: dict) -> dict:
        """A new figure, which waits for the main Agent's check and an Administrator's press. The Agent that proposed it looks after it until an
        Administrator names another."""
        window, better = given.get("window"), given.get("better")
        if window not in WINDOWS:
            raise Refused("window")
        if better not in ("more", "less"):
            raise Refused("better")
        found = {"id": uuid.uuid4().hex, "name": _line(given.get("name"), MOST["name"], "name"), "unit": _line(given.get("unit"), MOST["unit"], "unit"), "window": window, "better": better}
        if found["name"].casefold() in OWN_NAMES:
            raise Refused("own_figure")
        version = self._version(by, {**given, "why": None}, 1)

        def before(db) -> None:
            if store.figure(db, found["name"]):
                raise Refused("name_taken")
            store.put(db, "figures", **found)
            store.put(db, "figure_care", key=found["id"], profile=by, at=self.clock())
        with self._db() as db:
            if store.figure(db, found["name"]):
                raise Refused("name_taken")
        return self._shown(self._save(found, version, before))

    def correct(self, by: str, name, given: dict) -> dict:
        """A new question for a figure, which waits beside the one in use, both worked out for the last eight windows. One that waits is
        replaced by the Agent that wrote it or by the main Agent alone."""
        found = self._figure(name)
        used, waits = store.in_use(found), store.waiting(found)
        if waits and by not in (waits["by"], self.main):
            raise Refused("waits")
        base = waits or used
        kept = {"sentence": base["sentence"], "app": base["app"], "tool": base["tool"], "question": base["question"], "path": base["path"], "reader": base["reader"],
                "leaves_out": base["left_words"] and {"words": base["left_words"], "question": base["left_question"]}}
        with self._db() as db:
            number = store.next_version(db, found["id"])
        # A new question or tool has its own way to the number: the old one's is not carried over to it.
        if "path" not in given and ("question" in given or "tool" in given):
            kept["path"] = None
        version = self._version(by, {**kept, **given, "why": _line(given.get("why"), MOST["why"], "why")}, number)

        def before(db) -> None:
            there = store.figure(db, found["id"])
            if not there or there["versions"] != found["versions"]:
                raise Refused("changed")
            if waits:
                store.decline(db, found["id"], waits["version"], self.clock())
        made = self._save(found, version, before)
        if used:
            self._work_out(found, used, fresh=True)
        return self._shown(made)

    def _which(self, found: dict, given: dict, first: dict | None, then: dict | None) -> dict:
        """The version an Agent speaks of: the one it names, or the first there is."""
        number = given.get("version")
        version = first or then if number is None else next((row for row in found["versions"] if row["version"] == number), None)
        if not version:
            raise Refused("version")
        return version

    def _window(self, found: dict, day) -> dict:
        """The window a day is in, the last one that is over when none is given."""
        if day is None:
            return closed(found["window"], self.today, 1)[0]
        try:
            first, last = window_of(found["window"], date.fromisoformat(day))
        except (TypeError, ValueError, OverflowError) as error:
            raise Refused("day") from error
        if first > self.today:
            raise Refused("open")
        return {"since": first.isoformat(), "until": last.isoformat()}

    def check(self, by: str, name, given: dict) -> dict:
        """An Agent's own value of one of the last eight windows, those a person decides by, beside the question asked again now. Two that
        differ leave its doubt, and two that agree take away the one it has of that very window."""
        found, theirs, words = self._figure(name), _value(given.get("value")), _line(given.get("words"), MOST["words"], "words")
        version, span = self._which(found, given, store.waiting(found), store.in_use(found)), self._window(found, given.get("day"))
        with self._db() as db:
            own = store.one(db, "SELECT since FROM figure_doubts WHERE figure = ? AND version = ? AND by = ?", found["id"], version["version"], by)
        if date.fromisoformat(span["until"]) >= self.today:
            raise Refused("open")
        if span not in closed(found["window"], self.today, WORKED) and span["since"] != (own and own["since"]):
            raise Refused("old")
        read = self._read(found["id"], version, span, fresh=True)
        if "why" in read:
            raise Refused(read["why"], read["said"])
        value, at = written(theirs), self.clock()
        with self._db() as db:
            store.put(db, "figure_checks", figure=found["id"], version=version["version"], by=by, **span, ours=read["value"], theirs=value, words=words, at=at)
            db.execute("DELETE FROM figure_doubts WHERE figure = ? AND version = ? AND by = ? AND since = ?", (found["id"], version["version"], by, span["since"]))
            if read["value"] != value:
                store.put(db, "figure_doubts", figure=found["id"], version=version["version"], by=by, **span, value=value, words=words, at=at)
        return {**self._shown(found), "checked": {"version": version["version"], **span, "ours": read["value"], "theirs": value, "agrees": read["value"] == value}}

    def doubt(self, by: str, name, given: dict) -> dict:
        """An Agent's word that a figure is wrong, with its own value and how it came to it."""
        found, value, words = self._figure(name), _value(given.get("value")), _line(given.get("words"), MOST["words"], "words")
        version, span = self._which(found, given, store.in_use(found), store.waiting(found)), self._window(found, given.get("day"))
        with self._db() as db:
            if by not in (self.main, self._looks_after(db, found["id"])) and all(row["by"] != by for row in self._checks(db, found["id"], version["version"])):
                raise Refused("not_checker")
            store.put(db, "figure_doubts", figure=found["id"], version=version["version"], by=by, **span, value=written(value), words=words, at=self.clock())
        return self._shown(found)

    # What an Administrator presses. `press` is who and when, kept by gtmworks.

    def place(self, press: str, figure: str, version: int, correction: bool) -> dict:
        """The version that waits put in use: a new figure switched on, or a correction in the place of the one before."""
        with self._db() as db:
            found = store.figure(db, figure)
            waits = found and store.waiting(found)
            if not waits or waits["version"] != version or bool(store.in_use(found)) != correction:
                return {"state": "changed"}
            wants = self._wants(db, found, version, self._looks_after(db, found["id"]))
            if wants:
                raise Refused(wants)
            db.execute("UPDATE figure_versions SET placed_on = ?, press = ? WHERE figure = ? AND version = ?", (self.today.isoformat(), press, found["id"], version))
        return {"state": "saved"}

    def take_off(self, press: str, figure: str, version: int) -> dict:
        """What waits declined, or the figure in use switched off: it is read no more, and what was read stays."""
        with self._db() as db:
            found = store.figure(db, figure)
            used, waits = (store.in_use(found), store.waiting(found)) if found else (None, None)
            if waits and waits["version"] == version:
                store.decline(db, found["id"], version, self.clock())
            elif not used or used["version"] != version:
                return {"state": "changed"}
            if not used or used["version"] == version:
                db.execute("UPDATE figures SET off_at = ?, off_press = ? WHERE id = ?", (self.clock(), press, found["id"]))
        return {"state": "saved"}

    def set_target(self, press: str, key: str, window: str, number, unit: str | None, only: bool) -> dict:
        """A Target from the window that is not over, or for it alone; with no number, none from it on."""
        with self._db() as db:
            found = None if key in TARGETED else store.figure(db, key)
            if window not in WINDOWS or key not in TARGETED and (not found or not store.in_use(found) or found["window"] != window):
                return {"state": "changed"}
            value = None if number is None else decimal_of(number)
            unit = found["unit"] if found else unit if key in MONEY else None
            if number is not None and (value is None or value < 0) or not found and key in MONEY and number is not None and not (isinstance(unit, str) and CURRENCY.match(unit)):
                raise Refused("number")
            key, since = found["id"] if found else key, self._open(window)["since"]
            if number is None or not only:
                db.execute("DELETE FROM figure_targets WHERE key = ? AND window = ? AND since = ? AND only = 1", (key, window, since))
            store.put(db, "figure_targets", key=key, window=window, since=since, only=int(only and number is not None), number=None if value is None else written(value), unit=unit, press=press, at=self.clock())
        return {"state": "saved"}

    def set_care(self, press: str, key: str, profile: str) -> dict:
        """The Agent that looks after a figure. The main Agent takes one only with another Agent's check beside its own."""
        if profile not in self.profiles:
            return {"state": "changed"}
        with self._db() as db:
            found = None if key in TARGETED else store.figure(db, key)
            if key not in TARGETED and not found:
                return {"state": "changed"}
            used = found and store.in_use(found)
            if used and profile == self.main and self._wants(db, found, used["version"], self.main) == "second":
                raise Refused("second")
            store.put(db, "figure_care", key=found["id"] if found else key, profile=profile, press=press, at=self.clock())
        return {"state": "saved"}

    # What the watch does, with nobody asking.

    def watch(self) -> None:
        """Each figure in use read once a day and once after each window is over, what was not worked out of one that waits, and the
        verdicts that are due. What failed is tried again an hour later."""
        with self._db() as db:
            found = store.live(db)
        for one in found:
            used, waits = store.in_use(one), store.waiting(one)
            if used:
                for span in (*closed(one["window"], self.today, 1), self._open(one["window"])):
                    self._once(one, used, span)
            if waits:
                for span in closed(one["window"], self.today, WORKED):
                    self._once(one, waits, span)
        self._verdicts({one["id"]: one for one in found})

    def _once(self, found: dict, version: dict, span: dict) -> None:
        number, over = version["version"], self._over(span)
        with self._db() as db:
            last = store.reading(db, found["id"], number, span["since"])
            if last and (last["at"] >= over or over > self.clock() and datetime.fromtimestamp(last["at"], self.zone).date() == self.today):
                return
            if store.tried(db, f"{found['id']}|{number}|{span['since']}", self.clock(), WATCH_EVERY):
                return
        self._read(found["id"], version, span, fresh=True)

    def _verdicts(self, found: dict[str, dict]) -> None:
        with self._db() as db:
            kinds = store.rows(db, "SELECT DISTINCT key, window FROM figure_targets")
        for key, kind in ((row["key"], row["window"]) for row in kinds):
            figure = found.get(key)
            if key not in TARGETED and not figure:
                continue
            for span in closed(kind, self.today, SHOWN):
                with self._db() as db:
                    target = store.target(db, key, kind, span["since"])
                    given = store.one(db, "SELECT since FROM figure_verdicts WHERE key = ? AND window = ? AND since = ?", key, kind, span["since"])
                    used = figure and store.in_use(figure)
                    held = used and any(one["holds"] for one in self._doubts(db, key, used["version"]))
                    if not target or given or held or store.tried(db, f"verdict|{key}|{kind}|{span['since']}", self.clock(), WATCH_EVERY):
                        continue
                read = self._at_close(key, figure, used, span, target["unit"])
                if read:
                    self._give(key, kind, span, target, WAY[figure["better"] if figure else "less" if key in LESS else "more"], *read, used["version"] if used else None)

    def _at_close(self, key: str, figure: dict | None, used: dict | None, span: dict, unit: str | None) -> tuple[Decimal, float] | None:
        """What a window came to, read after it was over, and when; none when it could not be read whole in the Target's unit."""
        if figure:
            read = self._read(key, used, span)
            return None if "why" in read else (Decimal(read["value"]), read["at"])
        read = self.five.read(key, span)
        if read["state"] != "read" or read["at"] < self._over(span) or len(read["values"]) != 1 or unit and read["values"][0]["unit"] not in (unit, None):
            return None
        return Decimal(read["values"][0]["value"]), read["at"]

    def _give(self, key: str, kind: str, span: dict, target: dict, way: str, value: Decimal, read_at: float, version: int | None) -> None:
        number = Decimal(target["number"])
        with self._db() as db:
            reached = value >= number if way == "least" else value <= number
            db.execute("INSERT OR IGNORE INTO figure_verdicts (key, window, since, until, number, unit, way, value, reached, missed, version, read_at, press) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (key, kind, span["since"], span["until"], target["number"], target["unit"], way, written(value), int(reached), "0" if reached else written(abs(value - number)), version, read_at, target["press"]))

