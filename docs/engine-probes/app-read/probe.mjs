// Probe of #4198: a tool of a connected App called with no model, from gtmworks, through a route a plugin adds to the
// gateway's own listener. Run it through run.sh.
import { api, docker, engine, main, manage, must, makeProfile, sleep } from '../engine-stack/engine.mjs';

const expect = (what, got, want) => { const said = JSON.stringify(got); const ok = said === JSON.stringify(want); console.log(`${ok ? 'ok ' : 'NOT'} ${what}: ${said}`); if (!ok) throw new Error(`${what}: expected ${JSON.stringify(want)}`); };
const add = async (profile, server, script = 'server.py') => {
 await must('add the App', manage(`/api/mcp/servers?profile=${profile}`, { method: 'POST', body: { name: server, command: 'python3', args: [`/opt/probe/${script}`, profile], auth: 'none', profile } }));
 await must('turn it on', manage(`/api/config?profile=${profile}`, { method: 'PUT', body: { config: { mcp_servers: { [server]: { enabled: true } } } } }));
};
const call = (profile, tool, server = 'standin', options = {}) => api('/appread', { method: 'POST', body: { profile, server, tool }, ...options });
const calls = () => docker('exec', engine.container, 'sh', '-c', 'cat /tmp/probe-app-read.log 2>/dev/null || true').split('\n').filter(Boolean);

await main(async () => {
 console.log(`Engine ${engine.image}`);
 for (const profile of ['alpha', 'beta']) { await makeProfile(profile); await add(profile, 'standin'); }
 await add('alpha', 'other');
 await add('alpha', 'meta-ads', 'meta.py');
 await add('alpha', 'odoo', 'odoo.py');
 await add('alpha', 'google-analytics', 'analytics.py');
 // No Run, no session: the gateway's own reconcile connects the servers.
 const from = Date.now();
 for (;;) {
  const said = await Promise.all(['alpha', 'beta'].map(async one => (await call(one, 'whose')).json));
  if (said.every(one => one?.ok)) break;
  if (Date.now() - from > 180000) throw new Error(`never connected: ${JSON.stringify(said)}`);
  await sleep(2000);
 }
 console.log(`ok  both profiles' App answers ${Math.round((Date.now() - from) / 1000)} s after it was added, with no Run made`);
 expect('alpha\'s own App', (await call('alpha', 'whose')).json, { ok: true, result: '{"owner": "alpha"}' });
 expect('beta\'s own App', (await call('beta', 'whose')).json, { ok: true, result: '{"owner": "beta"}' });
 expect('a server that is not allowed', Object.keys((await call('alpha', 'whose', 'other')).json), ['refused']);
 const before = calls().length;
 const big = (await call('alpha', 'big')).json;
 // Since v1 text is cut past 100 000 characters, no longer 50 000 (tools/results.py DEFAULT_RESULT_SIZE_CHARS), so this is whole.
 expect('70 000 characters come back whole', { truncated: big.truncated, length: big.result?.length }, { truncated: undefined, length: 70000 });
 const bigger = (await call('alpha', 'bigger')).json;
 expect('120 000 characters come back cut and marked', { truncated: bigger.truncated, text: typeof bigger.result }, { truncated: true, text: 'string' });
 expect('the App\'s own error', (await call('alpha', 'broken')).json, { ok: false, error: 'broken said no' });
 expect('the allowlist names servers, not tools: the App\'s write tool runs', (await call('alpha', 'write')).json, { ok: true, result: 'write said no' });
 expect('each call reached the App once', calls().length - before, 4);
 expect('a wrong key', (await call('alpha', 'whose', 'standin', { key: 'wrong' })).status, 401);
 expect('no key', (await call('alpha', 'whose', 'standin', { key: '' })).status, 401);
 const control = await must('the management process', manage('/api/plugins/appread/call', { method: 'POST', body: { profile: 'alpha', server: 'standin', tool: 'whose' } }));
 expect('the same call in the management process', JSON.parse(control.raw), { error: 'MCP server \'standin\' is not connected' });
 const runs = await must('sessions', manage('/api/sessions?profile=alpha&limit=5'));
 expect('sessions made in alpha', (runs.sessions ?? runs).length, 0);
 // gtmworks's own plugin (lib/engine/gtmworks-plugin/ad_spend.py, app_read.py) on the same route, over a stand-in of Meta's server. Beta
 // holds no such App, so its Company has none, whatever alpha's holds.
 const ads = async (path, company, body = {}) => (await api(`/gtmworks/${path}`, { method: 'POST', timeout: 60000, body: { company, profiles: [company], ...body } })).json;
 const tools = () => docker('exec', engine.container, 'sh', '-c', 'cat /tmp/probe-meta.log 2>/dev/null || true').split('\n').filter(Boolean);
 let listed = null;
 for (let at = 0; at < 60 && listed?.state !== 'read'; at++) { listed = await ads('ad-accounts', 'alpha'); if (listed?.state !== 'read') await sleep(2000); }
 expect('gtmworks lists every page of the ad accounts', [listed.accounts.length, listed.picked], [30, []]);
 expect('with none picked there is no spend', await ads('ad-spend', 'alpha', { days: 7 }), { state: 'pick' });
 expect('two are picked', await ads('ad-accounts/pick', 'alpha', { accounts: ['1', '2'] }), { state: 'saved' });
 const from2 = tools().length;
 const spent = await ads('ad-spend', 'alpha', { days: 7 });
 expect('the spend of both periods', [spent.state, spent.current.spend, spent.previous.spend], ['read', [{ currency: 'EGP', value: '1234.56' }], [{ currency: 'EGP', value: '1234.56' }]]);
 const same = await ads('ad-spend', 'alpha', { days: 7 });
 expect('asked again it is the kept reading', [same.current.at === spent.current.at, tools().length - from2], [true, 4]);
 // The campaigns and one's ads (#4200), beside the same spend.
 const campaigns = await ads('ad-campaigns', 'alpha', { days: 7 });
 expect('every page of the campaigns, the archived one too, and what they leave out', [campaigns.rows.length, campaigns.rows.filter(row => row.spend[0].value !== '0'), campaigns.other],
  [31, [{ campaign: 'Winter campaign', ids: ['c1'], spend: [{ currency: 'EGP', value: '1000' }] }, { campaign: 'Archived', ids: ['c99'], spend: [{ currency: 'EGP', value: '200' }] }], [{ currency: 'EGP', value: '34.56' }]]);
 const opened = await ads('ad-campaigns/ads', 'alpha', { days: 7, campaign: 'Winter campaign' });
 expect('the ads of a campaign', [opened.ads.map(ad => [ad.name, ad.value]), opened.other], [[['Video 1', '900'], ['Static', '100']], []]);
 expect('the App\'s write tool was never called', tools().includes('ads_update_entity'), false);
 const { spend: { at: chartsAt, ...drawn } } = await ads('ad-spend/charts', 'alpha', { days: 7 });
 expect('by day and by channel (#4201), a hair short of the total', [drawn, chartsAt === (await ads('ad-spend', 'alpha', { days: 7 })).current.at], [{ state: 'read',
  series: [{ unit: 'EGP', total: '1234.56', days: ['1000', '0', '0', '234.56', '0', '0', '0'], channels: [{ name: 'facebook', value: '1234.5' }, { name: null, value: '0.06' }] }], zones: ['America/Los_Angeles'] }, true]);
 expect('another Company', await ads('ad-spend', 'beta', { days: 7 }), { state: 'no_app' });
 expect('the route with no key', (await api('/gtmworks/ad-spend', { method: 'POST', key: '', body: {} })).status, 401);
 // The leads, sales and revenue (#4199, gtmworks-plugin/sales.py) on the same listener, over a stand-in of mcp-server-odoo.
 const odooTools = () => docker('exec', engine.container, 'sh', '-c', 'cat /tmp/probe-odoo.log 2>/dev/null || true').split('\n').filter(Boolean);
 let sold = null;
 for (let at = 0; at < 60 && sold?.current?.sales?.state !== 'read'; at++) { sold = await ads('sales', 'alpha', { days: 7 }); if (sold?.current?.sales?.state !== 'read') await sleep(2000); }
 const { at: soldAt, ...sales } = sold.current.sales;
 expect('Odoo\'s own totals, one amount a currency', [sales, sold.current.leads.count], [{ state: 'read', count: 253, revenue: [{ currency: 'EGP', value: '2525.0' }, { currency: 'USD', value: '22.5' }] }, 130]);
 const from3 = odooTools().length;
 expect('asked again it is the kept reading', [(await ads('sales', 'alpha', { days: 7 })).current.sales.at === soldAt, odooTools().length - from3], [true, 0]);
 // The Engine's own clock (#4341): a main profile with no time zone set answers in UTC, so the days are the asking reader's; one
 // set there wins. These two zones are never on one day.
 const weekAgo = zone => new Date(Date.parse(new Date().toLocaleDateString('en-CA', { timeZone: zone })) - 7 * 86400000).toISOString().slice(0, 10);
 const [early, late] = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'], since = async zone => (await ads('sales', 'alpha', { days: 7, zone })).current.since;
 expect('with no time zone set the days are the reader\'s', [await since(early), await since(late), await since()].map((day, at) => day === weekAgo([early, late, 'UTC'][at])), [true, true, true]);
 await must('set a time zone', manage('/api/config?profile=alpha', { method: 'PUT', body: { config: { timezone: early } } }));
 expect('one set on the main profile wins', await since(late) === weekAgo(early), true);
 await must('clear it', manage('/api/config?profile=alpha', { method: 'PUT', body: { config: { timezone: '' } } }));
 const parted = await ads('sales/campaigns', 'alpha', { days: 7 });
 expect('the sales and leads by campaign, those with none apart', [parted.sales.rows, parted.leads.rows, parted.known.names], [
  [{ campaign: 'Winter campaign', count: 50, revenue: [{ currency: 'EGP', value: '505.0' }] }, { campaign: null, count: 203, revenue: [{ currency: 'EGP', value: '2020.0' }, { currency: 'USD', value: '22.5' }] }],
  [{ campaign: 'Winter campaign', count: 30 }, { campaign: null, count: 100 }], ['Winter campaign']]);
 const filter = '[["state", "=", "sale"]]';
 const parts = await ads('sales/charts', 'alpha', { days: 7 });
 expect('the sales by day and by channel (#4201)', parts.sales.series, [{ unit: null, total: 253, days: [0, 0, 250, 0, 0, 0, 3], channels: [{ name: 'Spring page', value: 250 }, { name: null, value: 3 }] }]);
 expect('a rule Odoo refuses, with its reason', await ads('sales/rule', 'alpha', { sales: { filter: '[["wrong", "=", 1]]', date: 'date_order' }, leads: null }), { state: 'refused', part: 'sales', why: 'odoo', said: 'Invalid field \'sale.order.wrong\' in request' });
 expect('none of it is kept', (await ads('sales', 'alpha', { days: 7 })).rule, { sales: null, leads: null });
 expect('a rule Odoo takes, with what it counts', await ads('sales/rule', 'alpha', { sales: { filter, date: 'date_order' }, leads: null }), { state: 'saved', days: 30, sales: 253, leads: 130 });
 expect('it is the rule in use', (await ads('sales', 'alpha', { days: 7 })).rule, { sales: { filter, date: 'date_order' }, leads: null });
 expect('the tools of Odoo that were called', [...new Set(odooTools())].sort(), ['aggregate_records', 'get_fields']);
 expect('another Company\'s sales', await ads('sales', 'beta', { days: 7 }), { state: 'no_app' });
 expect('the sales with no key', (await api('/gtmworks/sales', { method: 'POST', key: '', body: {} })).status, 401);
 // The visits of each campaign (#5160, gtmworks-plugin/visits.py) on the same listener, over a stand-in of analytics-mcp.
 const analyticsTools = () => docker('exec', engine.container, 'sh', '-c', 'cat /tmp/probe-analytics.log 2>/dev/null || true').split('\n').filter(Boolean);
 let seen = null;
 for (let at = 0; at < 60 && seen?.state !== 'read'; at++) { seen = await ads('analytics/properties', 'alpha'); if (seen?.state !== 'read') await sleep(2000); }
 expect('the properties, none of two in use', seen, { state: 'read', partial: false, picked: null, properties: [{ id: '12', name: 'Website', account: 'Shop' }, { id: '34', name: 'Other', account: 'Shop' }] });
 expect('with none picked there are no visits', await ads('analytics/campaigns', 'alpha', { days: 7 }), { state: 'pick' });
 expect('one is picked', await ads('analytics/properties/pick', 'alpha', { property: '12' }), { state: 'saved' });
 const { rows: visits, recorded, zones, at: visitsAt } = await ads('analytics/campaigns', 'alpha', { days: 7 });
 expect('visits and started checkouts by campaign id', [visits, recorded, zones], [[{ id: null, visits: 40, checkout: 7 }, { id: '1', visits: 1101, checkout: 16 }], true, ['America/Los_Angeles']]);
 const from4 = analyticsTools().length;
 expect('asked again it is the kept reading', [(await ads('analytics/campaigns', 'alpha', { days: 7 })).at === visitsAt, analyticsTools().length - from4], [true, 0]);
 expect('the tools of Google Analytics that were called', [...new Set(analyticsTools())].sort(), ['get_account_summaries', 'run_report']);
 expect('another Company\'s visits', await ads('analytics/campaigns', 'beta', { days: 7 }), { state: 'no_app' });
 expect('the visits with no key', (await api('/gtmworks/analytics/campaigns', { method: 'POST', key: '', body: {} })).status, 401);
 console.log('PROBE PASSED');
});
