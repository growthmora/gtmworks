// The Engine's side of the year-old Company, written into the fake Engine's memory (tests/fake-hermes.mjs `settings`).
import { agents, chats, people, routines, sizes } from './plan.mjs';
import { answer, dice, hex, now, span, words } from './words.mjs';
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const stamp = at => new Date(at * 1000).toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
export function fill(settings, { lead }) {
 let sessions = 0;
 // What the Library lists: every second chat's first reply hands over a file, and so does every third Task's run.
 const made = n => n % 2 ? `chat-${n}-${n % 4 === 1 ? 'draft.md' : 'أرقام.csv'}` : null;
 const put = (id, profile, title, started, messages, more = {}) => { sessions++; settings.sessions.set(id, { profile, messages, started_at: started, source: 'tui', input_tokens: 900 * messages.length, output_tokens: 300 * messages.length, api_call_count: messages.length, model: 'openai/gpt-5', ...more }); if (title) settings.sessionTitles.set(`${profile}:${id}`, title); };
 for (const chat of chats) { const roll = dice(`words:${chat.n}`); const { profile } = agents[chat.agent]; const step = chat.n === 0 ? 3000 : 90;
  put(chat.session, profile, chat.title, chat.started, Array.from({ length: chat.count }, (_, at) => { const mine = at % 2 === 0; const text = chat.n === 700 && at === 0 ? 'Where did we put the pomegranate photos? صور الرمان' : mine ? words(roll) : answer(roll);
   return { role: mine ? 'user' : 'assistant', timestamp: chat.started + at * step, message_uid: hex(`${chat.n}:${at}`), content: chat.n === 0 && mine && at % 50 === 0 ? [{ type: 'text', text: `${text} (message ${at})` }, { type: 'image_url', image_url: { url: pixel } }] : chat.n === 0 ? `${text} (message ${at})` : at === 1 && made(chat.n) ? `${text}\nMEDIA:/work/${profile}/${made(chat.n)}` : text }; }));
  if (chat.archived) settings.archivedSessions.add(`${profile}:${chat.session}`); }
 // Team chats: the main Agent's of 15,000, and one of twenty for every other Agent.
 const team = (profile, count, seed) => { const roll = dice(`team:${seed}`); const id = `year-team-${seed}`; const start = now - 400 * 86400;
  put(id, profile, 'Bot Chat', start, Array.from({ length: count }, (_, at) => { const mine = at % 2 === 0; const who = people[roll.int(45)]; return { role: mine ? 'user' : 'assistant', timestamp: Math.round(start + at * (399 * 86400 / count)), message_uid: hex(`team:${seed}:${at}`),
   content: mine ? `Message from ${who.name}: ${words(roll)} (message ${at})` : `${answer(roll)} (message ${at})`, ...(mine ? { platform_message_id: `bot:${hex(`delivery:${seed}:${at}`)}` } : {}) }; }), { source: 'cli' });
  settings.botChats.set(profile, { id, title: 'Bot Chat' }); };
 team(lead, sizes.team, 'lead'); for (const agent of agents) team(agent.profile, 20, agent.n);
 // Routines and every run of the year: daily ones 365, weekly ones 52; one run among them all failed.
 for (const routine of routines) { const { profile } = agents[routine.agent]; const jobs = settings.cron.get(profile) ?? []; settings.cron.set(profile, jobs);
  const expr = routine.daily ? `0 ${routine.hour} * * *` : `0 ${routine.hour} * * 1`;
  if (!jobs.some(job => job.id === routine.id)) jobs.push({ id: routine.id, name: routine.name, prompt: `${routine.name}: read the numbers and write what changed.`, skills: [], skill: null, model: null, provider: null, schedule: { kind: 'cron', expr, display: expr }, schedule_display: expr, repeat: { times: null, completed: 0 }, enabled: true, state: 'scheduled',
   paused_at: null, paused_reason: null, created_at: new Date((now - 370 * 86400) * 1000).toISOString(), next_run_at: new Date((now + 86400) * 1000).toISOString(), last_run_at: new Date((now - 7200) * 1000).toISOString(), last_status: 'ok', last_error: null, deliver: 'local', origin: null, timezone: 'Africa/Cairo' });
  for (let run = 0; run < (routine.daily ? 365 : 52); run++) { const at = Math.floor(now / 86400) * 86400 - run * (routine.daily ? 1 : 7) * 86400 + routine.hour * 3600 - 86400; const id = `cron_${routine.id}_${stamp(at)}`; const failed = routine.n === 7 && run === 30;
   put(id, profile, routine.name, at, [{ role: 'user', content: `${routine.name}: read the numbers and write what changed.`, timestamp: at }, { role: 'assistant', content: failed ? 'Traceback: the provider refused' : 'Spend rose 4%, leads held.', timestamp: at + 60 }], { source: 'cron', ended_at: at + 60, endedAs: failed ? 'failed' : 'completed' }); } }
 // 200 Skills on the first Agent, ten on each other.
 const skill = n => `---\nname: skill-${n}\ndescription: ${n % 2 ? 'Writes the weekly numbers in plain words' : 'يكتب أرقام الأسبوع بكلام بسيط'} ${n}\ncategory: marketing\n---\n\nSteps ${n}`;
 for (const agent of agents) { const own = settings.skills.get(agent.profile) ?? new Map(); settings.skills.set(agent.profile, own); for (let n = 0; n < (agent.n === 0 ? sizes.skills : 10); n++) own.set(`skill-${n}`, skill(n)); }
 // 2,000 files in the Company's Library (the main Agent's folder), 1,500 at its top and the rest in one folder.
 const file = n => ({ name: `${n % 4 ? 'report' : 'تقرير'}-${String(n).padStart(4, '0')}.${['md', 'csv', 'png', 'pdf'][n % 4]}`, size: 900 + n, mtime: Math.round(now - span * n / sizes.files) });
 const home = `/opt/data/work/${lead}`; settings.files.set(home, [{ name: 'أرشيف', isFolder: true }, ...Array.from({ length: 1500 }, (_, n) => file(n))]); settings.files.set(`${home}/أرشيف`, Array.from({ length: 500 }, (_, n) => file(1500 + n)));
 settings.files.set(`/opt/data/work/${agents[0].profile}`, Array.from({ length: 1200 }, (_, n) => file(n)));
 for (const agent of agents) { const folder = `/opt/data/work/${agent.profile}`; settings.files.set(folder, [...settings.files.get(folder) ?? [], ...chats.filter(chat => chat.agent === agent.n && made(chat.n)).map(chat => ({ name: made(chat.n), size: 900 })), ...Array.from({ length: sizes.tasks }, (_, n) => n).filter(n => n % 3 === 0 && n % agents.length === agent.n).map(n => ({ name: `task-${n}.md`, size: 700 }))]); }
 // The Kanban board: 1,200 Tasks, most done, and 24 more boards of 20.
 const statuses = ['triage', 'todo', 'scheduled', 'ready', 'blocked', 'review'];
 const roll = dice('tasks');
 const tasks = (board, count, seed) => { for (let n = 0; n < count; n++) { const at = Math.round(now - roll() * span); const done = n % 10 < 6; const maker = agents[n % agents.length].profile;
  const made = board.task({ id: `t_${hex(`task:${seed}:${n}`, 8)}`, title: `${n === 5 ? 'رمان الموسم' : ['مراجعة نص الإعلان', 'Write the caption', 'Check the numbers', 'تصميم البوست'][n % 4]} ${n}`, body: Array.from({ length: 12 }, () => words(roll)).join('\n\n'), ...(done ? { result: Array.from({ length: 20 }, () => words(roll)).join('\n\n') } : {}), assignee: n % 9 ? agents[n % agents.length].profile : null, status: done ? 'done' : statuses[n % statuses.length], created_at: at, ...(done ? { completed_at: at + 86400 } : {}) }); if (seed === 'big' && n % 3 === 0 && n % 9) board.run(made.id, { profile: maker, status: 'done', outcome: 'completed', ended_at: at + 86400, summary: `Done.\nMEDIA:/work/${maker}/task-${n}.md` }); } };
 if (!settings.year) { settings.year = true; tasks(settings.kanban, sizes.tasks, 'big'); for (let n = 1; n < sizes.boards; n++) { const slug = `year-${n}`; settings.kanban.makeBoard({ slug, name: `${n % 2 ? 'لوحة' : 'Board'} ${n}` }); const on = settings.kanban.on(slug); if (on) tasks(on, 20, n); } }
 return { sessions, routines: routines.length };
}
