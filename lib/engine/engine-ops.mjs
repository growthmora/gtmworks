import { manage, reachable, refusal, query } from './wire.mjs';

// The Engine's own operations screen (Settings › Engine logs and system, #3707 closing slice): the logs it writes, the
// diagnostic actions an install owner runs (doctor, security audit, prompt size), the host stats its System page reads,
// and the shell hooks it has configured. Every read and action is the Engine's own management route; gtmworks keeps
// nothing of them. A shell hook runs inside the Engine's own container, so gtmworks lists the hooks and offers no control
// to add or run one (ADR 0018).
const logFiles = new Set(['agent', 'errors', 'gateway', 'gui', 'desktop', 'update', 'handoff', 'mcp']);
const levelOf = level => level === 'error' ? 'ERROR' : level === 'warning' ? 'WARNING' : '';
const actionNames = { doctor: 'doctor', audit: 'security-audit', prompt: 'prompt-size' };

/**
 * One Engine log line as the Settings › Engine logs row draws it: the Engine writes `2026-12-22 10:00:00,123
 * LEVEL logger: message` (its Python log format), and a line without a logger keeps the log file as its source.
 * @param {string} line
 * @param {string} file
 * @returns {{timestamp:string|null,level:'info'|'warning'|'error',source:string,message:string,raw:string}}
 */
export function parseLogLine(line, file) {
 const match = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?)\s+(DEBUG|INFO|NOTICE|WARNING|WARN|ERROR|CRITICAL|FATAL)\b\s*(.*)$/i.exec(line);
 if(!match) return { timestamp: null, level: 'info', source: file, message: line, raw: line };
 const [, timestamp, word, rest] = match;
 const level = /^warn/i.test(word) ? 'warning' : /^(error|critical|fatal)$/i.test(word) ? 'error' : 'info';
 const named = /^([^\s:]+):\s*(.*)$/.exec(rest);
 return { timestamp, level, source: named ? named[1] : file, message: named ? named[2] : rest, raw: line };
}

/** @typedef {{state:'found',lines:string[],entries:ReturnType<typeof parseLogLine>[],file?:string,level?:string}|{state:'unreachable'|'failed'|'refused',lines:null,entries:null}} LogsRead */
/** The Engine's logs for a profile, the newest last. @param {any} connection @param {{file?:string,level?:string,lines?:number}} [asked] @returns {Promise<LogsRead>} */
export async function readEngineLogs(connection,{file='agent',level='all',lines=100}={}) {
 const none = state => ({ state, lines: null, entries: null });
 if(!reachable(connection)) return none('unreachable');
 const chosen = logFiles.has(file) ? file : 'agent';
 const count = Math.min(Math.max(Number.isSafeInteger(lines) ? lines : 100, 1), 300);
 try {
  const params = new URLSearchParams({ file: chosen, lines: String(count), profile: connection.profile ?? 'default', ...(levelOf(level) ? { level: levelOf(level) } : {}) });
  const { response, result } = await manage(connection, `/api/logs?${params}`);
  if(!response.ok) return none(refusal(response));
  if(!Array.isArray(result?.lines)) return none('failed');
  const kept = result.lines.filter(line => typeof line === 'string').slice(-count);
  return { state: 'found', lines: kept, entries: kept.map(line => parseLogLine(line, chosen)), file: chosen, level };
 } catch { return none('unreachable'); }
}

/** @typedef {{state:'found'|'unreachable'|'failed'|'refused',system:any}} SystemRead */
/** What the Engine's System page reads about its host: version, CPU, memory, disk and uptime. @param {any} connection @returns {Promise<SystemRead>} */
export async function readEngineSystem(connection) {
 const none = state => ({ state, system: null });
 if(!reachable(connection)) return none('unreachable');
 try {
  const { response, result } = await manage(connection, '/api/system/stats');
  if(!response.ok) return none(refusal(response));
  if(!result || typeof result !== 'object') return none('failed');
  const num = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
  const memory = result.memory && typeof result.memory === 'object' ? result.memory : null;
  const disk = result.disk && typeof result.disk === 'object' ? result.disk : null;
  return { state: 'found', system: {
   version: typeof result.hermes_version === 'string' ? result.hermes_version : null,
   os: [result.system, result.release].filter(part => typeof part === 'string' && part).join(' ') || null,
   arch: typeof result.arch === 'string' ? result.arch : null,
   hostname: typeof result.hostname === 'string' ? result.hostname : null,
   cpuCount: num(result.cpu_count), cpuPercent: num(result.cpu_percent),
   memory: memory ? { total: num(memory.total), used: num(memory.used), percent: num(memory.percent) } : null,
   disk: disk ? { total: num(disk.total), used: num(disk.used), free: num(disk.free), percent: num(disk.percent) } : null,
   uptimeSeconds: num(result.uptime_seconds),
  } };
 } catch { return none('unreachable'); }
}

/** @typedef {{state:'found'|'unreachable'|'failed'|'refused',hooks:any,validEvents?:string[]}} HooksRead */
/** The shell hooks the Engine's profile has configured, read-only. @param {any} connection @returns {Promise<HooksRead>} */
export async function readEngineHooks(connection) {
 const none = state => ({ state, hooks: null });
 if(!reachable(connection)) return none('unreachable');
 try {
  const { response, result } = await manage(connection, `/api/ops/hooks${query(connection.profile ?? 'default')}`);
  if(!response.ok) return none(refusal(response));
  if(!Array.isArray(result?.hooks)) return none('failed');
  return { state: 'found', hooks: result.hooks.filter(hook => hook && typeof hook === 'object').map(hook => ({
   event: typeof hook.event === 'string' ? hook.event : '', command: typeof hook.command === 'string' ? hook.command : '',
   matcher: typeof hook.matcher === 'string' ? hook.matcher : null, timeout: typeof hook.timeout === 'number' ? hook.timeout : null,
   allowed: hook.allowed === true, executable: hook.executable === true,
  })), validEvents: Array.isArray(result.valid_events) ? result.valid_events.filter(event => typeof event === 'string') : [] };
 } catch { return none('unreachable'); }
}

/** One diagnostic action (doctor, security audit, prompt size) run by the Engine and tailed until it ends. @param {any} connection @param {'doctor'|'audit'|'prompt'} action */
export async function runEngineAction(connection, action) {
 const name = actionNames[action];
 const none = state => ({ state, lines: null });
 if(!name) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const started = await manage(connection, `/api/ops/${name === 'security-audit' ? 'security-audit' : name}${query(connection.profile ?? 'default')}`, { method: 'POST', timeout: 15000 });
  if(!started.response.ok) return none(refusal(started.response));
  const spawned = typeof started.result?.name === 'string' && started.result.name ? started.result.name : name;
  // Engine actions write a log and report running until their process ends; read the tail until it is done (a bounded wait,
  // as a doctor run takes a few seconds, never more than a minute here).
  let last = [];
  for(let tries = 0; tries < 60; tries++) {
   const answer = await manage(connection, `/api/actions/${encodeURIComponent(spawned)}/status?lines=300`);
   if(!answer.response.ok) return { state: refusal(answer.response), lines: last };
   if(Array.isArray(answer.result?.lines)) last = answer.result.lines.filter(line => typeof line === 'string');
   if(answer.result?.running !== true) return { state: 'done', lines: last };
   await new Promise(resolve => setTimeout(resolve, 500));
  }
  return { state: 'running', lines: last };
 } catch { return none('unreachable'); }
}
