"""The plugin's own Saved figures (lib/engine/gtmworks-plugin/figures.py, #5940) over a stand-in of one App that keeps rows and answers a
question over their days as the Engine's handler hands it on. The same calls over a real App and the pinned Engine are
docs/engine-probes/saved-figure/run.sh.

``fake-figures.py <plugin> <folder> <code>`` runs the code and prints its ``out`` (plugin-figures.test.mjs). With no code it answers one line
of JSON with another until it is closed: the gateway's three routes and the Agents' tool, for the fake Engine of the browser suite and of
the local app (fake-figures.mjs), on the real clock.
"""
import contextlib, contextvars, datetime, importlib, json, os, pathlib, sqlite3, sys, threading, time, traceback, types
from zoneinfo import ZoneInfo

root = pathlib.Path(sys.argv[2])
home = contextvars.ContextVar('home', default=None)
storage = types.ModuleType('plugins.plugin_storage')
def plugin_db(name):
    folder = root / home.get()
    folder.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(folder / 'data.db', check_same_thread=False, isolation_level=None)
storage.plugin_db = plugin_db
sys.modules['plugins'] = types.ModuleType('plugins')
sys.modules['plugins.plugin_storage'] = storage
package = types.ModuleType('gtmworks_plugin')
package.__path__ = [sys.argv[1]]
sys.modules['gtmworks_plugin'] = package
figures = importlib.import_module('gtmworks_plugin.figures')
routes = importlib.import_module('gtmworks_plugin.figure_routes')
five = importlib.import_module('gtmworks_plugin.figure_five')
ask = importlib.import_module('gtmworks_plugin.figure_ask')
store = importlib.import_module('gtmworks_plugin.figure_store')

@contextlib.contextmanager
def scope(profile):
    token = home.set(profile)
    try:
        yield
    finally:
        home.reset(token)

MAIN, A, B = 'co-' + 'a' * 32, 'ag-' + 'a' * 32, 'ag-' + 'b' * 32
CAIRO = ZoneInfo('Africa/Cairo')
# Wednesday, 2027-01-13, in the morning in Cairo.
clock = {'at': datetime.datetime(2027, 1, 13, 9, tzinfo=CAIRO).timestamp()}
class Shop:
    """An App of rows, each a day, its kind and an amount, held by A and the main Agent. A question counts those of one kind from
    'from' to 'to', or adds their amounts up."""
    def __init__(self):
        self.visits, self.asked, self.instead, self.out = [], [], None, set()
        self.marks = {'count': True, 'wipe': False, 'plain': None}
    def ask(self, app, tool, arguments, seconds):
        assert app == 'shop-books'
        self.asked.append([home.get(), tool, arguments])
        if tool not in self.marks: raise ask.Unread('no_tool')
        if self.marks[tool] is not True: raise ask.Unread('not_reading')
        if self.instead is not None:
            return self.instead
        kind = arguments.get('kind', 'visit')
        if kind == 'broken':
            return json.dumps({'error': 'no such kind'})
        if kind in self.out:
            return json.dumps({'error': 'Sign in again', 'needs_reauth': True})
        found = [row for row in self.visits if arguments['from'] <= row[0] <= arguments['to'] and row[1] == kind]
        if arguments.get('add'):
            return json.dumps({'result': json.dumps({'groups': [{'currency_id': [1, 'EGP'], 'sum': sum(row[2] for row in found)}]})})
        return json.dumps({'result': json.dumps({'total': len(found) * arguments.get('each', 1), 'rows': []})})
shop = Shop()
class NoFive:
    said = {'state': 'unread', 'why': 'no_app'}
    asked = []
    def read(self, key, span):
        self.asked.append([key, span])
        said = self.said(key, span) if callable(self.said) else self.said
        return {**said, 'sentence': 'x', 'source': 'Odoo'}
NoFive.read_ = NoFive.read
own = NoFive()
held = {MAIN: ['shop-books'], A: ['shop-books'], B: []}
ALL = [MAIN, A, B]
def moment():
    return time.time() if clock['at'] is None else clock['at']
def company(seconds=50.0, zone=CAIRO):
    return figures.Company(MAIN, list(ALL), scope, shop.ask, own, lambda profile: held[profile], clock=moment, now=lambda: datetime.datetime.fromtimestamp(moment(), zone), seconds=seconds)
def call(kind, **body):
    return routes.answer({'company': MAIN, 'profiles': list(ALL), 'zone': 'Africa/Cairo', **body}, kind, lambda main, profiles, zone: company())
press = lambda n: f'00000000-0000-4000-8000-{n:012d}'
def day(text, many=1, kind='visit', amount=0):
    shop.visits.extend([[text, kind, amount]] * many)
QUESTION = {'from': '{first}', 'to': '{last}', 'kind': 'visit'}
def propose(name='Shop visits', by=None, **more):
    return call('agent', by=by or A, do='propose', **{'name': name, 'sentence': 'Visits to the shop, staff left out.', 'unit': 'visits', 'window': 'week', 'better': 'more', 'app': 'shop_books',
                'tool': 'count', 'question': QUESTION, 'path': ['total'], **more})
def page():
    return call('page')
def shown(name='Shop visits'):
    return next(one for one in page()['figures'] if one['name'] == name)
def check(by, value, name='Shop visits', **more):
    return call('agent', by=by, do='check', figure=name, value=value, words='Counted the rows in the door log.', **more)
def later(**more):
    clock['at'] += datetime.timedelta(**more).total_seconds()
# For the browser: each Company's own rows and profiles, on the real clock but while its past is being made.
def week(back, at=0):
    """A day of the week that many weeks back, and no day to come."""
    here = datetime.datetime.now(CAIRO).date()
    return min(here - datetime.timedelta(days=here.weekday() + 7 * back - at), here).isoformat()

def then(back):
    """Noon on the Wednesday that many weeks back; with None, now."""
    clock['at'] = None if back is None else datetime.datetime.combine(datetime.date.fromisoformat(week(back, 2)), datetime.time(12), CAIRO).timestamp()

def several():
    """A Company that has worked with its figures for a while: one in use whose question was corrected, with a Target; one of money that
    is not read; one that is doubtful; a correction that waits; and a new one that waits for the press."""
    for back, many in enumerate((12, 41, 38, 44, 52, 36, 40, 33, 47, 39, 42, 35, 40)):
        day(week(back), many)
        day(week(back), many // 9, 'staff')
        day(week(back), many // 4, 'call')
        day(week(back), many // 5, 'lesson')
        day(week(back), many // 3, 'return')
        day(week(back), 1, 'invoice', 2525.5)
    weekly = lambda kind, **more: {'question': {**QUESTION, 'kind': kind}, 'by': A, **more}
    def on(name, n, **given):
        made = propose(name=name, **given)['figure']
        now = made['waiting']['windows'][-1]['value']
        check(MAIN, now, name)
        call('press', press=press(n), do='switch_on', key=made['key'], version=1)
        return made['key']
    then(4)
    visits = on('Shop visits', 1, **weekly('visit', sentence='Visits to the shop, counted at the door.'))
    call('press', press=press(2), do='target', key=visits, window='week', number='40')
    for back in (3, 2):
        then(back); company().watch()
    call('agent', by=MAIN, do='correct', figure='Shop visits', question={**QUESTION, 'kind': 'visit', 'each': 2}, path=['total'], sentence='People who came to the shop, two to a visit, staff left out.',
         leaves_out={'words': 'Visits of the staff.', 'question': {**QUESTION, 'kind': 'staff'}}, why='A visit in the door log is a couple.')
    check(MAIN, shown('Shop visits')['waiting']['windows'][-1]['value'], 'Shop visits')
    call('press', press=press(3), do='put_in_place', key=visits, version=2)
    call('press', press=press(4), do='target', key=visits, window='week', number='80')
    then(1)
    on('Paid invoices', 5, sentence='The total of the invoices paid, tax included.', unit='EGP', window='month', question={**QUESTION, 'kind': 'invoice', 'add': True}, path=['groups', 'sum'])
    page()
    shop.out.add('invoice')
    on('Calls answered', 6, **weekly('call', unit='calls', sentence='Calls that reached a person.'))
    call('press', press=press(7), do='target', key=shown('Calls answered')['key'], window='week', number='12')
    company().watch()
    then(None); company().watch(); clear()
    check(MAIN, '31', 'Calls answered', version=1)
    on('Returned orders', 8, **weekly('return', unit='orders', sentence='Orders sent back.', better='less'))
    call('agent', by=A, do='correct', figure='Returned orders', question={**QUESTION, 'kind': 'return', 'each': 1}, path=['total'], sentence='Orders sent back, each order once.', why='An order sent back twice was counted twice.')
    made = propose(name='Trial lessons', **weekly('lesson', unit='lessons', sentence='Trial lessons that took place.'))['figure']
    check(MAIN, made['waiting']['windows'][-1]['value'], 'Trial lessons')

def clear():
    """What could not be read, and when it was last tried, as a day later would find it."""
    with company()._db() as db:
        db.execute('DELETE FROM figure_tries')

def enter(main, profiles):
    """The Company a request is of, with its own App; its first two Agents that are not the main one are A and B."""
    global MAIN, A, B, shop, own
    MAIN, others = main, [one for one in profiles if one != main]
    A, B = (others + [main, main])[:2]
    shop = shops.setdefault(main, Shop())
    own = five.Five(lambda kind: AppOf(said.get(main, {}).get(kind.APP, {'state': 'no_app'})))
    held.update({one: ['shop-books'] for one in profiles})
    ALL[:] = profiles

class AppOf:
    """One of the page's own Apps, as the test says it answers (ad_spend.py, sales.py and visits.py ``over``)."""
    def __init__(self, answers): self.answers = answers
    def over(self, span): return {**span, **self.answers}

def answered(asked):
    """One line's answer, told to who asked."""
    try:
        out = {}
        if asked['do'] == 'tool':
            sys.modules['hermes_constants'].get_hermes_home = lambda: pathlib.Path(sys.argv[2]) / 'profiles' / asked['profile']
            os.environ['API_SERVER_KEY'] = asked['key']
            said_back = json.loads(importlib.import_module('gtmworks_plugin.figure_tool').figures(asked['args']))
        else:
            enter(asked['main'], asked['profiles'])
            if asked['do'] == 'run':
                exec(asked['code'], {**globals(), 'out': out})
                said_back = out
            elif asked['do'] == 'own':
                said_back, said[asked['main']] = {}, asked['says']
            else:
                said_back = routes.answer(asked['body'], asked['do'], lambda main, profiles, zone: company(zone=routes.zone_kept(scope, main, zone) or CAIRO))
        line = {'n': asked['n'], 'answer': said_back}
    except Exception:  # noqa: BLE001 - told to the test that asked
        line = {'n': asked['n'], 'error': traceback.format_exc()}
    sys.stdout.write(json.dumps(line) + '\n')
    sys.stdout.flush()

def serve():
    clock['at'] = None
    sys.modules['hermes_constants'] = types.ModuleType('hermes_constants')
    for line in sys.stdin:
        asked = json.loads(line)
        # The tool asks gtmworks, which asks this same process for the figures, so it is called beside what answers them.
        threading.Thread(target=answered, args=[asked], daemon=True).start() if asked['do'] == 'tool' else answered(asked)

if __name__ == '__main__' and len(sys.argv) > 3:
    out = {}
    exec(sys.argv[3])
    print(json.dumps(out))
elif __name__ == '__main__':
    shops, said = {}, {}
    serve()
