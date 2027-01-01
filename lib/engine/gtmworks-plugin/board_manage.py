"""An Agent a Plan board's Admin lets manage that board (#5563, ADR 0106): its lists, its own buttons and rules, and how the
board shows, as tools beside its member tools (board.py), on every Agent's profile, in any Run.

Each calls gtmworks's route for member Agents as board.py's do, as the Agent itself. The permission is the Add-on's to read,
from the Agent's member row in each write's own transaction: an Agent without it, or whose Admin took it back, is refused
with what is missing and who gives it. No tool gives, widens or asks for it.

- ``plan_add_list``, ``plan_update_list``: a list made, renamed, or moved on its board;
- ``plan_get_rules``, ``plan_get_rule_log``: the board's rules and buttons, and what each run of them did;
- ``plan_add_rule``, ``plan_update_rule``, ``plan_delete_rule``: a rule or button made, and one the Agent made changed;
- ``plan_update_board``: the board's name, description and how its cards show.
"""
from __future__ import annotations

import json

from .board import ID_FIELD, _answer, _ask, _id, _refusal, _session

# What a refusal of these acts means, said so the Agent can say it.
REASONS = {
    "agentNotManager": ('You do not have the permission "Manage this board" on this board, so you change none of its lists, '
                        "rules, buttons or settings. An Admin of the board gives it to an Agent, in the board's Share window; "
                        "it cannot be given from here."),
    "notManaged": ('"Manage this board" does not cover that change. It covers making, renaming and moving lists on this '
                   "board, your own rules and buttons, and the board's name, description, complete status, covers, card "
                   "counts and card aging. An Admin of the board does the rest."),
    "ruleNotYours": "A person or another Agent made this rule. You read it, and change only the ones you made.",
    "agentOtherBoard": "A rule you make acts on this board alone. Take the other board out of its actions.",
    "agentNotOnBoard": "That Agent is not a member of this board. A rule mentions only the board's own Agents (plan_get_rules lists them).",
    "listInvalid": "A list it names is not an open list of this board, or the trigger needs a list and names none.",
    "labelInvalid": "A label it names is not one of this board's.",
    "personInvalid": "A person it names does not read this board.",
    "fieldInvalid": "A Custom Field it names is not one of this board's.",
    "featureOff": "That is a feature of the board that is off. An Admin of the board turns it on.",
    "triggerInvalid": "The trigger is not one a rule takes. See the trigger's description.",
    "actionInvalid": "An action is not one a rule takes. See the actions' description.",
    "actionsInvalid": "A rule has 1 to 10 actions, and its trigger and actions are changed together.",
    "zoneInvalid": "Name the time zone, such as Africa/Cairo.",
    "iconInvalid": "Give the button one of the icons its description names.",
    "nameMissing": "Give it a name.",
    "nameTooLong": "The name is too long: 100 characters for a rule, 200 for a board, 512 for a list.",
    "settingInvalid": "That value is not one the setting takes.",
}


def _refused(status, read) -> str:
    """A refusal in this file's words where it has them, or the member tools' own."""
    reason = read.get("error") if isinstance(read, dict) else None
    return _answer(False, error=REASONS[reason], reason=reason) if reason in REASONS else _refusal(status, read)


def _sent(kwargs, method: str, path: str, body, named: str) -> str:
    """One change asked, answered with what it made or changed under ``named``."""
    status, read = _ask(method, path, _session(kwargs), body)
    return _answer(True, **{named: read}) if status is not None and status < 300 else _refused(status, read)


def _missing(what: str) -> str:
    return _answer(False, error=f"Name the {what} by its id.")


def add_list(args: dict, **kwargs) -> str:
    board, name = _id(args.get("boardId")), str(args.get("name") or "").strip()
    if not board or not name:
        return _answer(False, error="Give the board's id and the list's name.")
    return _sent(kwargs, "POST", f"boards/{board}/lists", {"name": name}, "list")


def update_list(args: dict, **kwargs) -> str:
    listed = _id(args.get("listId"))
    if not listed:
        return _missing("list")
    asked = []
    if args.get("name") not in (None, ""):
        asked.append({"name": str(args["name"])})
    if "afterListId" in args:
        after = args.get("afterListId")
        if after not in (None, "") and not _id(after):
            return _answer(False, error="Name the list it goes after by its id, or null to put it first.")
        asked.append({"after": _id(after)})
    if not asked:
        return _answer(False, error="Say its new name, or the list it goes after.")
    read = None
    for body in asked:
        status, read = _ask("PATCH", f"lists/{listed}", _session(kwargs), body)
        if status != 200:
            return _refused(status, read)
    return _answer(True, list=read)


def get_rules(args: dict, **kwargs) -> str:
    board = _id(args.get("boardId"))
    if not board:
        return _missing("board")
    status, read = _ask("GET", f"boards/{board}/rules", _session(kwargs))
    return _answer(True, **read) if status == 200 and isinstance(read, dict) else _refused(status, read)


def get_rule_log(args: dict, **kwargs) -> str:
    board = _id(args.get("boardId"))
    return _sent(kwargs, "GET", f"boards/{board}/rules/log", None, "runs") if board else _missing("board")


def _rule(args: dict) -> dict:
    """What a rule is asked to be: only what the Agent named."""
    return {field: args[field] for field in ("name", "trigger", "actions", "enabled") if args.get(field) is not None}


def add_rule(args: dict, **kwargs) -> str:
    board = _id(args.get("boardId"))
    return _sent(kwargs, "POST", f"boards/{board}/rules", _rule(args), "rule") if board else _missing("board")


def update_rule(args: dict, **kwargs) -> str:
    rule, body = _id(args.get("ruleId")), _rule(args)
    if not rule:
        return _missing("rule")
    if not body:
        return _answer(False, error="Say what to change.")
    return _sent(kwargs, "PATCH", f"rules/{rule}", body, "rule")


def delete_rule(args: dict, **kwargs) -> str:
    rule = _id(args.get("ruleId"))
    return _sent(kwargs, "DELETE", f"rules/{rule}", None, "rule") if rule else _missing("rule")


def update_board(args: dict, **kwargs) -> str:
    """Each change asked, one at a time over the Add-on's own route; what was done and what was refused."""
    board = _id(args.get("boardId"))
    if not board:
        return _missing("board")
    changes = [field for field in args if field != "boardId"]
    if not changes:
        return _answer(False, error="Say what to change.")
    done, refused = [], []
    for field in changes:
        status, read = _ask("PATCH", f"boards/{board}", _session(kwargs), {field: args[field]})
        if status == 200:
            done.append(field)
        else:
            refused.append({"change": field, **json.loads(_refused(status, read))})
    return _answer(not refused, changed=done, **({"refused": refused} if refused else {}))


TRIGGER = {"type": "object", "description": (
    "What sets it going, by its `kind`. A button: {kind:'button', on:'card' (shown on every card, or only on the "
    "cards in its `lists` when it names any: [list ids]) or 'board' (in the board's head; it then names the `list` whose "
    "cards it acts on), icon: one of bolt, check, flag, star, clock, calendar, person, "
    "tag, arrow, bell, chat, chart, zone, close:true to close the card once done}. A card's event: {kind:'card', event: "
    "added, created, moved, completed, incompleted, labelAdded, labelRemoved, memberJoined, memberLeft, attachmentAdded, "
    "commentPosted, checklistAdded, itemAdded, itemChecked, itemUnchecked, fieldSet, fieldCleared, contentSubmitted "
    "(a person or Agent submits its content for review), or the reviewer's answer to its content: contentAccepted, contentChanges (changes requested) or contentRejected, list: a list's id or null for "
    "any, by: 'anyone', a member's id, or 'except:' and a member's id}. A due date coming: {kind:'due', amount, "
    "unit: minutes, hours, days, workdays, weeks or months, zone}. A calendar: {kind:'schedule', every: once (date: "
    "YYYY-MM-DD), day, workday, week (days: 0 Sunday to 6), month (day) or year (month, day), time: 'HH:MM', zone, list}. A "
    "list's own event: {kind:'list', event: created, renamed or archived}, whose actions only create cards. A zone is a "
    "time zone's name, such as Africa/Cairo.")}
ACTIONS = {"type": "array", "items": {"type": "object"}, "description": (
    "1 to 10, done in order, each by its `do`: {do:'move' or 'copy', list, at:'top' or 'bottom'}; {do:'mention', agent, "
    "text}, which asks an Agent of this board to work on the card, in a Run of its own; {do:'comment', text}; {do:'complete', on:true or "
    "false}; {do:'label', label}; {do:'member', person}; {do:'dates', which:'start' or 'due', on:'later', amount, unit, "
    "zone}; {do:'createCard', name, list, at}; {do:'addChecklist', title}; {do:'item', op:'add', item, checklist}; "
    "{do:'submitContent', checkedBy}, which sends the card's content to the board's reviewer as it stands, and without "
    "checkedBy is checked by whoever moved the card or pressed; {do:'setField', field, value}; {do:'clearField', field}; {do:'sort', by:'due', 'name' or 'created', order:'asc' or "
    "'desc'}; {do:'remove', what:'labels', 'members', 'checklists', 'cover' or 'due'}. Lists, labels, members and fields "
    "are ids of this board; no action names another board.")}
RULE_NAME = {"type": "string", "description": "Up to 100 characters; a button shows it."}
ENABLED = {"type": "boolean", "description": "On or off."}
SCHEMAS = {
    "plan_add_list": ("Make a list at the end of a board you manage.", {"boardId": ID_FIELD, "name": {"type": "string"}}, ["boardId", "name"]),
    "plan_update_list": ("Rename a list of a board you manage, or move it to another place on the same board.",
                         {"listId": ID_FIELD, "name": {"type": "string"},
                          "afterListId": {"type": ["string", "null"], "description": "The list it goes after, or null to put it first."}}, ["listId"]),
    "plan_get_rules": ("Read the rules and buttons of a board you manage: what each does, who made it (maker), whether it is on, "
                       "why it stopped, how it last ran, and the Agents a rule may mention.", {"boardId": ID_FIELD}, ["boardId"]),
    "plan_get_rule_log": ("Read the last runs of the rules and buttons of a board you manage: on which card, what each did, or why it failed.",
                          {"boardId": ID_FIELD}, ["boardId"]),
    "plan_add_rule": ("Make a rule or a button on a board you manage. It runs as you, on this board alone, and stops when you "
                      "no longer manage it.", {"boardId": ID_FIELD, "name": RULE_NAME, "trigger": TRIGGER, "actions": ACTIONS, "enabled": ENABLED},
                      ["boardId", "name", "trigger", "actions"]),
    "plan_update_rule": ("Change a rule or button you made: its name, its trigger and actions together, or turn it on or off. "
                         "One a person or another Agent made is theirs.",
                         {"ruleId": ID_FIELD, "name": RULE_NAME, "trigger": TRIGGER, "actions": ACTIONS, "enabled": ENABLED}, ["ruleId"]),
    "plan_delete_rule": ("Delete a rule or button you made, with its log.", {"ruleId": ID_FIELD}, ["ruleId"]),
    "plan_update_board": ("Change how a board you manage shows: its name, its description, and whether its cards show their "
                          "complete status, covers, counts and aging.",
                          {"boardId": ID_FIELD, "name": {"type": "string"}, "description": {"type": "string", "description": "In Markdown."},
                           "showComplete": {"type": "boolean"}, "covers": {"type": "boolean"}, "cardCounts": {"type": "boolean"},
                           "cardAging": {"type": "string", "enum": ["fade", "wear"], "description": "Only while the board has Card aging on."}},
                          ["boardId"]),
}
HANDLERS = {"plan_add_list": add_list, "plan_update_list": update_list, "plan_get_rules": get_rules, "plan_get_rule_log": get_rule_log,
            "plan_add_rule": add_rule, "plan_update_rule": update_rule, "plan_delete_rule": delete_rule, "plan_update_board": update_board}


def register(ctx) -> None:
    """The tools of an Agent that manages a board, on every Agent's profile: any Agent may be let manage one."""
    for name, (description, properties, required) in SCHEMAS.items():
        schema = {"name": name, "description": description,
                  "parameters": {"type": "object", "properties": properties, "required": required}}
        ctx.register_tool(name=name, toolset="gtmworks", schema=schema, handler=HANDLERS[name], description=description)
