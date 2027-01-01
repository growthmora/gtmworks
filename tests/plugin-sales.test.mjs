import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { costEach, formatNumber, moneyDigits } from '../lib/numbers.mjs';

// #4199: a Company's leads, sales and revenue, totalled by its Odoo app inside the Engine with no model. The plugin's own
// Python over a stand-in of mcp-server-odoo 0.9.0 that keeps orders, invoices, payments and leads, answers a filter over them
// as Odoo does (a dotted name and `any` are "some related record"), groups, and gives at most 100 rows of a search. The same
// module over the real server and Odoo 19 is docs/engine-probes/app-read/odoo/run.sh.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, datetime, importlib, json, pathlib, sqlite3, sys, types
from zoneinfo import ZoneInfo

root = pathlib.Path(sys.argv[2])
home = {'value': None}
storage = types.ModuleType('plugins.plugin_storage')
def plugin_db(name):
    folder = root / home['value']
    folder.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(folder / 'data.db', check_same_thread=False)
storage.plugin_db = plugin_db
sys.modules['plugins'] = types.ModuleType('plugins')
sys.modules['plugins.plugin_storage'] = storage
package = types.ModuleType('gtmworks_plugin')
package.__path__ = [sys.argv[1]]
sys.modules['gtmworks_plugin'] = package
sales = importlib.import_module('gtmworks_plugin.sales')
app_read = sales.app_read

@contextlib.contextmanager
def scope(profile):
    before, home['value'] = home['value'], profile
    try:
        yield
    finally:
        home['value'] = before

FIELDS = {
    'sale.order': {'state': ('selection', None), 'date_order': ('datetime', None), 'amount_total': ('monetary', None), 'partner_id': ('many2one', 'res.partner'),
                   'invoice_ids': ('many2many', 'account.move'), 'company_id': ('many2one', 'res.company'), 'delivered': ('date', None)},
    'account.move': {'payment_state': ('selection', None), 'invoice_date': ('date', None), 'payment_ids': ('many2many', 'account.payment'), 'name': ('char', None)},
    'account.payment': {'date': ('date', None), 'state': ('selection', None)},
    'res.partner': {'since': ('date', None)}, 'res.company': {'name': ('char', None)},
    'crm.lead': {'create_date': ('datetime', None), 'type': ('selection', None), 'active': ('boolean', None)},
}
TESTS = {'=': lambda a, b: a == b, '!=': lambda a, b: a != b, '>=': lambda a, b: bool(a) and a >= b, '<': lambda a, b: bool(a) and a < b, 'in': lambda a, b: a in b}

def holds(row, term):
    name, how, wanted = term
    first, _, rest = name.partition('.')
    if first not in row:
        raise KeyError(first)
    value = row[first]
    related = value if isinstance(value, list) else [value] if isinstance(value, dict) else None
    if rest:
        return any(holds(one, [rest, how, wanted]) for one in related)
    if how in ('any', 'not any'):
        return any(matches(one, wanted) for one in related) == (how == 'any')
    return TESTS[how](value, wanted)

def matches(row, terms):
    def one(at):
        term = terms[at]
        if term == '!':
            said, at = one(at + 1)
            return not said, at
        if term in ('|', '&'):
            left, at = one(at + 1)
            right, at = one(at)
            return (left or right if term == '|' else left and right), at
        return holds(row, term), at + 1
    at, every = 0, True
    while at < len(terms):
        said, at = one(at)
        every = every and said
    return every

class Odoo:
    """One sign-in's Odoo."""
    def __init__(self, orders=(), leads=()):
        self.rows, self.calls, self.change, self.group_page = {'sale.order': list(orders), 'crm.lead': list(leads)}, [], None, 100
    def __call__(self, server, tool, arguments, timeout):
        self.calls.append([tool, arguments])
        if self.change:
            changed = self.change(tool, arguments)
            if changed is not None:
                return changed
        failed = lambda why: {'ok': False, 'error': f'Error executing tool {tool}: {why}'}
        model = arguments['model']
        if tool == 'get_fields':
            known = FIELDS[model]
            return self.said({'model': model, 'fields': [{'name': name, 'type': known[name][0], 'relation': known[name][1], 'searchable': True} for name in arguments['field_names'] if name in known]})
        try:
            found = [row for row in self.rows[model] if (row.get('active', True) or not arguments.get('context', {}).get('active_test', True)) and matches(row, arguments['domain'])]
        except KeyError as error:
            if error.args[0] in self.rows or model == error.args[0]:
                return failed(f"the model '{model}' does not exist")
            return failed(f"Invalid field '{model}.{error.args[0]}' in request")
        if tool == 'search_records':
            return self.said({'records': found[:100], 'total': len(found)})
        if not arguments.get('groupby'):
            groups = [{'__count': len(found), '__extra_domain': []}]
        else:
            by = {}
            for row in found:
                by.setdefault(row['currency'], []).append(row['amount_total'])
            # A currency of Odoo is its id and its name; sums are binary fractions.
            groups = [{'currency_id': [n, name], '__count': len(sums), 'amount_total:sum': sum(sums), '__extra_domain': []} for n, (name, sums) in enumerate(sorted(by.items()))]
        at = arguments.get('offset', 0)
        page = groups[at:at + min(arguments['limit'], self.group_page)]
        return self.said({'groups': page, 'model': model, 'has_more': at + len(page) < len(groups), 'next_hint': 'call create_record'})
    @staticmethod
    def said(body):
        return {'ok': True, 'result': json.dumps(body), 'structuredContent': body}

def order(when, amount=10.1, currency='EGP', state='sale', invoices=(), **more):
    return {'state': state, 'date_order': when, 'amount_total': amount, 'currency': currency, 'partner_id': {'since': when[:10]}, 'invoice_ids': list(invoices), 'company_id': {'name': 'One'}, 'delivered': when[:10], **more}
def invoice(state, *payments):
    return {'payment_state': state, 'invoice_date': '2026-08-01', 'name': 'x', 'payment_ids': [{'date': date, 'state': how} for date, how in payments]}
def lead(when, active=True, kind='lead'):
    return {'create_date': when, 'active': active, 'type': kind}

now = {'at': 1000000.0}
CAIRO = ZoneInfo('Africa/Cairo')
def company(main, apps, holders=None, seconds=50.0, zone=CAIRO):
    def call(server, tool, arguments, timeout):
        assert server == 'odoo'
        return apps[home['value']](server, tool, arguments, timeout)
    return sales.Company(main, list(apps) if holders is None else holders, scope, call, clock=lambda: now['at'],
                         now=lambda: datetime.datetime(2026, 12, 23, 9, tzinfo=zone), seconds=seconds)
def brief(period):
    return [period['sales'].get('count', period['sales']['state']), period['sales'].get('revenue'), period['leads'].get('count', period['leads']['state'])]
out = {}
A, B = 'co-' + 'a' * 32, 'co-' + 'b' * 32

out['refused'] = []
for tool in ('create_record', 'update_records', 'delete_record', 'post_message', 'call_model_method', 'ads_get_ad_accounts'):
    try:
        app_read.read_tool(lambda *asked: out['refused'].append('REACHED'), 'odoo', tool, {})
    except app_read.Refused:
        out['refused'].append(tool)

out['no_app'] = [company(A, {A: Odoo()}, holders=[]).sales(7, False), company(A, {A: Odoo()}, holders=[]).save(None, None)]

# 250 orders this week and 130 leads, 20 of them lost and so archived; drafts, a cancelled one and older ones beside them.
odoo = Odoo([order('2026-12-18 10:00:00') for _ in range(250)] + [order('2026-12-19 10:00:00', 5, 'USD') for _ in range(3)]
            + [order('2026-12-18 10:00:00', 999, state=state) for state in ('draft', 'sent', 'cancel')] + [order('2026-12-12 10:00:00', 4) for _ in range(120)],
            [lead('2026-12-17 08:00:00', n >= 20, 'opportunity' if n % 2 else 'lead') for n in range(130)] + [lead('2026-12-10 08:00:00')])
first = company(A, {A: odoo}).sales(7, False)
out['first'] = first
out['asked'] = odoo.calls[0]
out['tools'] = sorted({tool for tool, _ in odoo.calls})
out['calls'] = len(odoo.calls)
now['at'] += 60
out['again'] = [company(A, {A: odoo}).sales(7, False) == first, len(odoo.calls)]
out['fresh'] = [company(A, {A: odoo}).sales(7, True)['current']['sales']['at'] - first['current']['sales']['at'], len(odoo.calls)]
# Groups that come a page at a time are all read.
odoo.group_page = 1
out['paged'] = brief(company(A, {A: odoo}).sales(7, True)['current'])
odoo.group_page = 100

# The figures the Agents' tool gives (#5940, figure_five.py) are the page's own readings of the same days, a cent of 2525.50 kept.
figure_five = importlib.import_module('gtmworks_plugin.figure_five')
halves = Odoo([order('2026-12-18 10:00:00', 2525.5)], [lead('2026-12-17 08:00:00')] * 2)
D = 'co-' + 'd' * 32
class Spent:
    def over(self, span): return {**span, 'state': 'read', 'at': 1.0, 'spend': [{'currency': 'EGP', 'value': '101.01'}]}
out['tool'] = []
for main, app in ((A, odoo), (D, halves)):
    shown = company(main, {main: app}).sales(7, False)['current']
    asked_before = len(app.calls)
    made = figure_five.Five(lambda kind, main=main, app=app: company(main, {main: app}) if kind is sales.Company else Spent())
    span = {'since': shown['since'], 'until': shown['until']}
    out['tool'].append([shown, {key: made.read(key, span) for key in ('leads', 'sales', 'revenue', 'costPerLead', 'costPerSale')}, len(app.calls) - asked_before])

# The Company's midnight, two hours before Odoo's: the first and the last moment of the period, and one either side.
edges = Odoo([order(when, 1) for when in ('2026-12-15 21:59:59', '2026-12-15 22:00:00', '2026-12-22 21:59:59', '2026-12-22 22:00:00')])
out['edges'] = [brief(company(B, {B: edges}).sales(7, True)[name])[0] for name in ('current', 'previous')]
# A date has no time, so its own days are asked.
out['date'] = company(B, {B: edges}).save({'filter': '[]', 'date': 'delivered'}, None)
out['date_asked'] = edges.calls[-2][1]['domain']

# Money that arrived: paid this week; paid in two parts, the first last week; paid long ago; a failed payment this week on an
# order paid long ago; an order whose other invoice is unpaid; and one only partly paid.
old = '2026-08-01 10:00:00'
paid = Odoo([
    order(old, 100, invoices=[invoice('paid', ('2026-12-17', 'paid'))]),
    order(old, 20, invoices=[invoice('paid', ('2026-12-10', 'paid'), ('2026-12-18', 'paid'))]),
    order(old, 3, invoices=[invoice('paid', ('2026-08-02', 'paid'))]),
    order(old, 4, invoices=[invoice('paid', ('2026-08-02', 'paid'), ('2026-12-18', 'failed'))]),
    order(old, 5, invoices=[invoice('partial', ('2026-12-01', 'paid')), invoice('paid', ('2026-12-19', 'paid'))]),
    order(old, 6, invoices=[invoice('partial', ('2026-12-18', 'paid'))]),
])
C = 'co-' + 'c' * 32
rule = {'filter': "[('invoice_ids.payment_state', '=', 'paid'), ('invoice_ids.payment_ids.state', '=', 'paid')]", 'date': 'invoice_ids.payment_ids.date'}
out['paid_saved'] = company(C, {C: paid}).save(rule, None)
read = company(C, {C: paid}).sales(7, False)
out['paid'] = [read['rule'], brief(read['current'])[:2], brief(read['previous'])[:2]]
out['nested'] = sales.counted({'filter': [['company_id.name', '=', 'One'], '&', ['invoice_ids.payment_state', '=', 'paid'], '|', ['invoice_ids.name', '=', 'x'], ['invoice_ids.name', '=', 'y'], '!', ['invoice_ids.name', '=', 'z'],
                                         ['invoice_ids', 'any', [['amount', '>', 1]]]],
                              'path': [['invoice_ids', True], ['invoice_date', False]]}, 'S', 'E')
out['one_way'] = sales.counted({'filter': [], 'path': [['partner_id', False], ['since', False]]}, 'S', 'E')

out['mixed'] = [company(C, {C: paid}).save({'filter': text, 'date': 'invoice_ids.payment_ids.date'}, None) for text in (
    '["|", ["company_id.name", "=", "One"], ["invoice_ids.payment_state", "=", "paid"]]',
    '["|", ["invoice_ids.name", "=", "x"], ["invoice_ids.payment_ids.state", "=", "paid"]]',
    '["|", ["invoice_ids.payment_state", "=", "paid"], ["invoice_ids.payment_state", "=", "partial"]]',
    '["|", ["state", "=", "sale"], ["company_id.name", "=", "One"]]')]
out['mixed_kept'] = company(C, {C: paid}).save(rule, None)['state']

# What an Administrator saves: refused rules, each with its reason and none kept.
company(A, {A: odoo}).save({'filter': '[["state", "=", "sale"], ["company_id.name", "=", "One"]]', 'date': 'date_order'}, {'filter': '[["type", "=", "opportunity"]]'})
kept = company(A, {A: odoo}).sales(7, False)
out['own'] = [kept['rule'], brief(kept['current'])]
bad = {
    'words': 'state is sale', 'number': '7', 'object': '{"state": "sale"}', 'unfinished or': '["|", ["state", "=", "sale"]]', 'two parts': '[["state", "sale"]]', 'unknown word': '["or", ["state", "=", "sale"]]',
    'a name': '[("state", "=", uid)]', 'a call': '[("date_order", ">", context_today())]', 'inner or': '[["invoice_ids", "any", ["|", ["name", "=", "x"]]]]', 'set': "[('state', 'in', {'sale'})]", 'infinite': '[["amount_total", "<", Infinity]]',
    'deep': '[' * 900 + ']' * 900, 'empty': '',
}
out['bad'] = {name: company(A, {A: odoo}).save({'filter': text, 'date': 'date_order'}, None) for name, text in bad.items()}
good = '[["state", "=", "sale"]]'
out['bad_date'] = [company(A, {A: odoo}).save({'filter': good, 'date': path}, None) for path in ('nope', 'invoice_ids.nope', 'state', 'invoice_ids', 'state.date', 'date_order; drop', '')]
out['bad_field'] = [company(A, {A: odoo}).save({'filter': '[["wrong", "=", 1]]', 'date': 'date_order'}, None), company(A, {A: odoo}).save(None, {'filter': '[["stage", "=", 1]]'}), company(A, {A: odoo}).save(None, {'filter': 'x'})]
def fails(error, model=None):
    return lambda tool, arguments: {'ok': False, 'error': error} if model in (None, arguments['model']) else None
odoo.change = fails("MCP server 'odoo' is not connected")
out['not_reached'] = [company(A, {A: odoo}).save({'filter': good, 'date': 'date_order'}, None)]
odoo.change = fails('Error executing tool aggregate_records: Connection error: Connection timeout')
out['not_reached'].append(company(A, {A: odoo}).save({'filter': good, 'date': 'date_order'}, None))
odoo.change = fails("Error executing tool aggregate_records: Odoo error: ValueError: Invalid operator in condition ('state', 'is', 'sale')")
out['reason'] = company(A, {A: odoo}).save(None, {'filter': good})
odoo.change = None
out['still'] = company(A, {A: odoo}).sales(7, False)['rule'] == kept['rule']
out['back'] = [company(A, {A: odoo}).save(None, None), company(A, {A: odoo}).sales(7, False)['rule']]

# An Odoo with no CRM: its leads are unread, its sales show, and a rule for the sales is still saved.
odoo.change = fails("Error executing tool aggregate_records: the model 'crm.lead' does not exist", 'crm.lead')
out['no_crm'] = [brief(company(A, {A: odoo}).sales(7, True)['current']), company(A, {A: odoo}).save({'filter': good, 'date': 'date_order'}, None)]
odoo.change = None

# What is not a whole answer is unread, never zero.
def groups(*rows, **more):
    return Odoo.said({'groups': list(rows), 'has_more': False, **more})
one = lambda **more: {'currency_id': [1, 'EGP'], '__count': 2, 'amount_total:sum': 5.0, **more}
broken = {
    'error': {'ok': False, 'error': 'gone'}, 'cut': {**groups(one()), 'truncated': True}, 'text': {'ok': True, 'result': 'hello'}, 'no groups': Odoo.said({'has_more': False}), 'odd group': groups(7),
    'no count': groups(one(__count=None)), 'true count': groups(one(__count=True)), 'no amount': groups(one(**{'amount_total:sum': None})), 'text amount': groups(one(**{'amount_total:sum': '5'})),
    'no currency': groups(one(currency_id=False)), 'odd currency': groups(one(currency_id=[1, 'pounds'])), 'endless': groups(has_more=True),
}
out['broken'] = {}
for name, said in broken.items():
    odoo.change = lambda tool, arguments, said=said: said
    got = company(A, {A: odoo}).sales(7, True)
    out['broken'][name] = [got['current']['sales'], got['current']['leads']['state'] if name not in ('no amount', 'text amount', 'no currency', 'odd currency') else 'unread']
odoo.change = lambda tool, arguments: fails('x')(tool, arguments) if '2026-12-08 22:00:00' in json.dumps(arguments) else None
half = company(A, {A: odoo}).sales(7, True)
out['half'] = [half['current']['sales']['state'], half['previous']['sales']['state']]
odoo.change = None
out['late'] = [company(A, {A: odoo}, seconds=0).sales(30, True)['state'], company(A, {A: odoo}, seconds=0).save(None, None)]
# A rule Odoo counted by only once the request's time was over is not kept: its caller was told it was not saved.
E = 'co-' + 'e' * 32
slow = Odoo(); late = company(E, {E: slow})
def ends(tool, arguments):
    if arguments.get('model') == 'crm.lead': late.until = 0
slow.change = ends
out['late_save'] = [late.save(None, {'filter': '[["type", "=", "lead"]]'}), None]
slow.change = None
out['late_save'][1] = company(E, {E: slow}).sales(7, True)['rule']['leads']
out['nothing'] = brief(company(B, {B: Odoo()}).sales(30, True)['current'])

# Two Companies on one Engine: each its own rule and its own orders.
out['other'] = [company(B, {B: Odoo([order('2026-12-18 10:00:00', 1)])}).sales(7, True)['rule'], company(A, {A: odoo}).sales(7, False)['rule']['sales']]

# Two Agents' Odoo users may be shown different records: the first that can count by a new rule is the one every figure is
# then read through, and no other stands in for it when it fails.
D = 'co-' + 'd' * 32
gone, small = Odoo(), Odoo([order('2026-12-18 10:00:00', 1)])
gone.change = fails("MCP server 'odoo' is not connected")
both = lambda: company(D, {'ag-1': gone, 'ag-2': small})
out['two'] = [both().sales(7, True)['current']['sales']['state'], both().save(None, None)['state'], brief(both().sales(7, True)['current'])[0]]
gone.change, small.change = None, fails('gone')
out['two'] += [both().sales(7, True)['current']['sales']['state'], company(D, {'ag-1': gone}).sales(7, True)['current']['sales']['count']]

# #4355: two Administrators with the rule open at once: each part one of them changed is kept, a part both changed is not written
# over without a word, and one that Odoo was still counting by when another was kept is asked again over it.
F = 'co-' + 'f' * 32
team = Odoo([order('2026-12-18 10:00:00', 1)], [lead('2026-12-17 08:00:00')])
def saves(sales_rule, leads_rule, was=None): return company(F, {F: team}).save(sales_rule, leads_rule, was)
first_rule = {'sales': None, 'leads': None}; mine = {'filter': good, 'date': 'date_order'}; theirs = {'filter': '[["type", "=", "lead"]]'}
out['pair'] = [saves(None, theirs, first_rule)['state'], saves(mine, None, first_rule)['state'], sales.shown(sales.kept_rule()) if home.update(value=F) is None else None]
out['pair_same'] = [saves({'filter': '[]', 'date': 'date_order'}, None, first_rule), saves(mine, None, first_rule)['state']]
def meanwhile(tool, arguments):
    if arguments.get('model') == 'crm.lead' and not out.get('raced'): out['raced'] = True; home_was = home['value']; saves(mine, {'filter': '[]'}); home['value'] = home_was
team.change = meanwhile
out['race'] = [saves({'filter': '[["state", "=", "done"]]', 'date': 'date_order'}, theirs, {'sales': mine, 'leads': theirs})['state']]; team.change = None
home['value'] = F; out['race'].append(sales.shown(sales.kept_rule()))

made = []
def company_of(main, profiles):
    made.append(main); return company(main, {main: odoo})
out['invalid'] = []
for act, body in [('sales', {'company': A, 'profiles': [], 'days': 8}), ('sales', {'profiles': [], 'days': 7}), ('rule', {'company': A, 'profiles': []}), ('rule', {'company': A, 'profiles': [], 'sales': None}),
                  ('rule', {'company': A, 'profiles': [], 'sales': {'filter': '[]'}, 'leads': None}), ('rule', {'company': A, 'profiles': [], 'sales': None, 'leads': {'filter': 'x' * 2001}}), ('rule', {'company': A, 'profiles': [], 'sales': [], 'leads': None})]:
    try:
        sales.answer(body, act, company_of); out['invalid'].append(body)
    except ValueError:
        pass
out['made'] = list(made)
out['routed'] = [sales.answer({'company': A, 'profiles': [A], 'days': 7}, 'sales', company_of)['state'], sales.answer({'company': A, 'profiles': [A], 'sales': None, 'leads': None}, 'rule', company_of)['state']]
# The Engine wires one handler of a plugin a name, so each App's needs a name of its own.
class Context:
    wired = []
    call_mcp = None
    def register_platform_handler(self, platform, factory):
        self.wired.append([platform, factory.__qualname__])
importlib.import_module('gtmworks_plugin.ad_spend').register(Context())
sales.register(Context())
out['wired'] = [[platform for platform, _ in Context.wired], len({name for _, name in Context.wired})]

# #4341: the routes themselves, over a stand-in of the Engine's clock, listener and profiles. It is 23:00 UTC of the 22nd, the
# 23rd already in Cairo, and the main profile's own time zone is what 'set' holds.
import asyncio
clock = {'set': None}
def stub(name, **parts):
    made = types.ModuleType(name)
    for part, value in parts.items(): setattr(made, part, value)
    sys.modules[name] = made
own_zone = lambda: ZoneInfo(clock['set']) if clock['set'] else None
moment = datetime.datetime(2026, 12, 22, 23, tzinfo=datetime.timezone.utc)
stub('hermes_time', reset_cache=lambda: None, get_timezone=own_zone, now=lambda: moment.astimezone(own_zone() or datetime.timezone.utc))
stub('gateway'); stub('gateway.run', _profile_runtime_scope=lambda path: scope(path.name))
stub('hermes_cli'); stub('hermes_cli.plugins', get_plugin_manager=lambda: home['value']); stub('hermes_cli.profiles', get_profile_dir=lambda name: root / name)
stub('aiohttp', web=types.SimpleNamespace(json_response=lambda body, status=200: body))
importlib.import_module('gtmworks_plugin.apps').held = lambda path: ['odoo', 'meta-ads']
routes, served, ads = {}, Odoo([order('2026-12-15 22:30:00')]), []
def called(server, tool, arguments, timeout):
    if server == 'odoo': return served(server, tool, arguments, timeout)
    ads.append(arguments); return {'ok': False, 'error': 'gone'}
# The Engine makes a plugin's call in the home of its context's manager, not in the scope it is called in (#4864).
class Listener:
    manifest = None
    def __init__(self, manifest=None, manager='the Engine\'s own'): self.manager = manager
    def call_mcp(self, *asked):
        assert self.manager == home['value'], 'the App of the profile asked about'
        return called(*asked)
    def register_platform_handler(self, platform, factory):
        factory(types.SimpleNamespace(router=types.SimpleNamespace(add_post=routes.__setitem__)), types.SimpleNamespace(_check_auth=lambda request: None))
ad_spend = importlib.import_module('gtmworks_plugin.ad_spend')
sales.register(Listener()); ad_spend.register(Listener())
Z = 'co-' + '9' * 32
(root / Z).mkdir(exist_ok=True)
def asks(path, zone=None, **more):
    async def body(): return {'company': Z, 'profiles': [Z], 'days': 7, **({'zone': zone} if zone else {}), **more}
    before = len(served.calls)
    said = asyncio.run(routes[path](types.SimpleNamespace(json=body)))
    return said, [[term[2] for term in one['domain'] if term[0] in ('date_order', 'create_date')] for _, one in served.calls[before:]]
def cut(set_on_main, zone, path='/gtmworks/sales', **more):
    clock['set'] = set_on_main
    said, edges = asks(path, zone, **more)
    return [said['current']['since'] if 'current' in said else said.get('since'), edges[0] if edges else None]
out['zones'] = {'the reader\'s': cut(None, 'Africa/Cairo'), 'again': cut(None, 'Africa/Cairo'), 'another reader\'s': cut(None, 'America/New_York'), 'none named': cut(None, None),
                'not a zone': cut(None, 'Mars/Olympus_Mons', fresh=True), 'odd': cut(None, 7, fresh=True), 'the main Agent\'s': cut('Africa/Cairo', 'America/New_York', fresh=True)}
clock['set'] = None
out['zone_parts'] = [cut(None, 'Africa/Cairo', '/gtmworks/sales/charts')[0], cut(None, 'Africa/Cairo', '/gtmworks/sales/campaigns')]
asks('/gtmworks/sales/rule', 'Africa/Cairo', sales=None, leads=None)
out['zone_rule'] = [[term[2] for term in one['domain'] if term[0] == 'date_order'] for _, one in served.calls[-2:]][0]
# The spend beside it is of the same days.
with scope(Z): ad_spend._keep_picked([{'id': '1', 'name': 'x', 'business': '', 'currency': 'EGP', 'usable': True, 'profile': Z}], [])
out['zone_spend'] = [asks('/gtmworks/ad-spend', zone)[0]['current']['since'] for zone in ('Africa/Cairo', None)]
# Cairo and Athens start and end this week of October at one moment and leave summer time on two days of it.
moment = datetime.datetime(2026, 11, 1, 9, tzinfo=datetime.timezone.utc)
served.calls.clear(); asks('/gtmworks/sales', 'Africa/Cairo'); half = len(served.calls); asks('/gtmworks/sales', 'Europe/Athens')
out['zone_kept'] = [half, len(served.calls)]
print(json.dumps(out))
`;
const folder=mkdtempSync(join(tmpdir(),'sales-'));
const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
rmSync(folder,{recursive:true,force:true});
const said=()=>{ assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const egp=value=>({currency:'EGP',value});

test('no tool of Odoo\'s that writes can be called, and the figures come from its grouping alone, with no row read',()=>{
 const out=said();
 assert.deepEqual(out.refused,['create_record','update_records','delete_record','post_message','call_model_method','ads_get_ad_accounts']);
 assert.deepEqual(out.tools,['aggregate_records'],'the figures read no row, though a Routine\'s look may (#4204)');
 assert.deepEqual(out.no_app,[{state:'no_app'},{state:'no_app'}]);
});

test('more than 100 orders are counted and added whole by Odoo\'s own grouping, one amount a currency, a lost lead included',()=>{
 const out=said();
 assert.deepEqual(out.first,{state:'read',app:'odoo',rule:{sales:null,leads:null},
  current:{since:'2026-12-16',until:'2026-12-22',sales:{state:'read',at:1000000,count:253,revenue:[egp('2525.0'),{currency:'USD',value:'15'}]},leads:{state:'read',at:1000000,count:130}},
  previous:{since:'2026-12-09',until:'2026-12-15',sales:{state:'read',at:1000000,count:120,revenue:[egp('480')]},leads:{state:'read',at:1000000,count:1}}});
 assert.deepEqual(out.asked,['aggregate_records',{model:'sale.order',groupby:['currency_id'],aggregates:['__count','amount_total:sum'],
  domain:[['state','in',['sale','done']],['date_order','>=','2026-12-15 22:00:00'],['date_order','<','2026-12-22 22:00:00']],limit:100}]);
 assert.deepEqual(out.paged,[253,[egp('2525.0'),{currency:'USD',value:'15'}],130],'every page of the groups');
 assert.deepEqual(out.nothing,[0,[],0],'nothing sold is a zero Odoo said');
});

test('the Agents\' tool gives the page\'s own leads, sales, revenue and costs, from the same readings (#5940)',()=>{
 for(const [page,tool,asked] of said().tool) {
  assert.equal(asked,0);
  assert.deepEqual([tool.leads.values,tool.sales.values],[[{value:String(page.leads.count),unit:'leads'}],[{value:String(page.sales.count),unit:'sales'}]]);
  assert.deepEqual(tool.revenue.values,page.sales.revenue.map(({currency,value})=>({value,unit:currency})));
  // What the page works out itself of the same readings, as it writes it.
  const spend={since:page.since,until:page.until,state:'read',at:1,spend:[{currency:'EGP',value:'101.01'}]};
  for(const [key,part] of [['costPerLead',page.leads],['costPerSale',page.sales]]) {
   const each=costEach(spend,{since:page.since,until:page.until,...part});
   if('why' in each) assert.deepEqual([tool[key].state,tool[key].why],['unread',each.why]);
   else assert.deepEqual([formatNumber(Number(tool[key].values[0].value),moneyDigits(each.value,'EGP'),'en'),tool[key].values[0].unit],[formatNumber(each.value,moneyDigits(each.value,'EGP'),'en'),each.currency]);
  }
 }
 assert.deepEqual(said().tool[1][1].revenue.values,[{value:'2525.5',unit:'EGP'}]);
 assert.equal(said().tool[0][1].costPerSale.why,'currencies');
});

test('opening the page again shortly after does not ask Odoo again; a fresh reading does',()=>{
 const out=said();
 assert.deepEqual([out.calls,out.again,out.fresh],[4,[true,4],[60,8]]);
});

test('days are cut at the Company\'s own midnight; a field that is a date is asked by its days',()=>{
 const out=said();
 assert.deepEqual(out.edges,[2,1]);
 assert.equal(out.date.state,'saved');
 assert.deepEqual(out.date_asked,[['delivered','>=','2026-11-23'],['delivered','<','2026-12-23']]);
});

test('an order counts on the date of the very payment the rule asks for, and once, on the first of them',()=>{
 const out=said();
 assert.deepEqual(out.paid_saved,{state:'saved',days:30,sales:3,leads:0});
 assert.deepEqual(out.paid,[{sales:{filter:"[('invoice_ids.payment_state', '=', 'paid'), ('invoice_ids.payment_ids.state', '=', 'paid')]",date:'invoice_ids.payment_ids.date'},leads:null},
  [2,[egp('105')]],[1,[egp('20')]]]);
 assert.deepEqual(out.nested,[['company_id.name','=','One'],'!',['invoice_ids.name','=','z'],
  ['invoice_ids','any',[['payment_state','=','paid'],'|',['name','=','x'],['name','=','y'],['amount','>',1],['invoice_date','>=','S'],['invoice_date','<','E']]],
  ['invoice_ids','not any',[['payment_state','=','paid'],'|',['name','=','x'],['name','=','y'],['amount','>',1],['invoice_date','<','S']]]]);
 assert.deepEqual(out.one_way,[['partner_id.since','>=','S'],['partner_id.since','<','E']]);
});

test('an "or" that mixes the order with the record its date is on is refused, as the date could not be held to it',()=>{
 const out=said(); const mixed={state:'refused',part:'sales',why:'mixed'};
 assert.deepEqual(out.mixed.map(one=>one.state==='refused'?one:one.state),[mixed,mixed,'saved','saved']);
 assert.equal(out.mixed_kept,'saved');
});

test('a saved rule is the one the figures are counted by, and saving it says what it counts in the last 30 days',()=>{
 const out=said();
 assert.deepEqual(out.own,[{sales:{filter:'[["state", "=", "sale"], ["company_id.name", "=", "One"]]',date:'date_order'},leads:{filter:'[["type", "=", "opportunity"]]'}},
  [253,[egp('2525.0'),{currency:'USD',value:'15'}],65]]);
 assert.deepEqual(out.back,[{state:'saved',days:30,sales:373,leads:131},{sales:null,leads:null}]);
});

test('a rule that is no filter, names no date or that Odoo refuses is not kept, and says why',()=>{
 const out=said();
 for(const [name,got] of Object.entries(out.bad)) assert.deepEqual(got,{state:'refused',part:'sales',why:'not_filter'},name);
 assert.equal(Object.keys(out.bad).length,13);
 const refused=(why,field)=>({state:'refused',part:'sales',why,field});
 assert.deepEqual(out.bad_date,[refused('no_field','nope'),refused('no_field','invoice_ids.nope'),refused('not_date','state'),refused('not_date','invoice_ids'),refused('no_field','state.date'),refused('no_field','date_order; drop'),refused('no_field','')]);
 assert.deepEqual(out.bad_field,[{state:'refused',part:'sales',why:'odoo',said:"Invalid field 'sale.order.wrong' in request"},{state:'refused',part:'leads',why:'odoo',said:"Invalid field 'crm.lead.stage' in request"},{state:'refused',part:'leads',why:'not_filter'}]);
 assert.deepEqual(out.reason,{state:'refused',part:'leads',why:'odoo',said:"Invalid operator in condition ('state', 'is', 'sale')"});
 assert.deepEqual(out.not_reached,[{state:'unread'},{state:'unread'}],'an Odoo that was not reached refused nothing');
 assert.equal(out.still,true);
});

test('leads that cannot be read leave the sales, and one period the other',()=>{
 const out=said();
 assert.deepEqual(out.no_crm,[[253,[egp('2525.0'),{currency:'USD',value:'15'}],'unread'],{state:'saved',days:30,sales:373,leads:null}]);
 assert.deepEqual(out.half,['read','unread']);
});

test('an answer that is cut, fails or has another shape is unread, never zero',()=>{
 const out=said();
 for(const [name,got] of Object.entries(out.broken)) assert.deepEqual(got,[{state:'unread'},'unread'],name);
 assert.equal(Object.keys(out.broken).length,12);
 assert.deepEqual(out.late,['read',{state:'unread'}]);
});

test('each Company has its own rule, and its figures come through the one sign-in its rule was saved with',()=>{
 const out=said();
 assert.deepEqual(out.other,[{sales:{filter:'[]',date:'delivered'},leads:null},{filter:'[["state", "=", "sale"]]',date:'date_order'}]);
 assert.deepEqual(out.two,['unread','saved',1,'unread',0]);
});

test('a request that is not one of the two is refused before anything is read',()=>{
 const out=said();
 assert.deepEqual([out.invalid,out.made,out.routed],[[],[],['read','saved']]);
 assert.deepEqual(out.wired,[['api_server','api_server'],2],'both Apps\' routes are wired');
});

test('a rule whose request\'s time is over is not kept',()=>{
 assert.deepEqual(said().late_save,[{state:'unread'},null]);
});

test('two Administrators who change the rule at once lose nothing of each other\'s without a word',()=>{
 const out=said(); const good='[["state", "=", "sale"]]', lead='[["type", "=", "lead"]]';
 assert.deepEqual(out.pair,['saved','saved',{sales:{filter:good,date:'date_order'},leads:{filter:lead}}],'each changed a part of its own');
 assert.deepEqual(out.pair_same,[{state:'changed',rule:{sales:{filter:good,date:'date_order'},leads:{filter:lead}}},'saved'],'a part both changed is said, and one already as asked is saved');
 assert.deepEqual(out.race,['saved',{sales:{filter:'[["state", "=", "done"]]',date:'date_order'},leads:{filter:'[]'}}],'one kept while Odoo counted stays');
});

test('with no time zone on the main Agent the days are its reader\'s, and one set there always wins (#4341)',()=>{
 const {zones,zone_parts:parts,zone_rule:rule,zone_spend:spend}=said(), utc=['2026-12-15',['2026-12-15 00:00:00','2026-12-22 00:00:00']];
 const cairo=['2026-12-16',['2026-12-15 22:00:00','2026-12-22 22:00:00']];
 assert.deepEqual(zones,{"the reader's":cairo,'again':['2026-12-16',null],"another reader's":['2026-12-15',['2026-12-15 05:00:00','2026-12-22 05:00:00']],
  'none named':utc,'not a zone':utc,'odd':utc,"the main Agent's":cairo});
 assert.deepEqual(parts,['2026-12-16',cairo],'the charts and the campaigns are of the same days');
 assert.deepEqual(rule,['2026-11-22 22:00:00','2026-12-22 22:00:00'],'a saved rule says what it counts in them');
 assert.deepEqual(spend,['2026-12-16','2026-12-15'],'and the ad spend beside them');
});

test('two readers in two time zones are never given each other\'s reading (#4341)',()=>{
 assert.deepEqual(said().zone_kept,[4,8]);
});
