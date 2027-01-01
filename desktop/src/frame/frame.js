// The program's own page: the strip of installs, and what the program says in an install's place.
import { fill } from './fill.js';

const { ask, onState } = window.program;
const [side, waiting, strip, line, page] = ['side', 'waiting', 'strip', 'line', 'page'].map(id => document.getElementById(id));
let words = {};
const say = (key, ...named) => fill(words[key], named);

const el = (tag, about = {}, ...inside) => {
  const made = document.createElement(tag);
  for (const [name, value] of Object.entries(about)) if (name in made) made[name] = value; else made.setAttribute(name, value);
  made.append(...inside);
  return made;
};
const button = (text, act, look = 'second') => el('button', { type: 'button', className: look, onclick: act }, text);

waiting.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h5l1.5 3h5l1.5-3h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/></svg>';
waiting.className = 'mark';
waiting.onclick = () => ask('waiting');
const counted = count => count === 1 ? say('waitingOne') : say('waitingMany', String(count));
const short = count => count > 99 ? '99+' : String(count);

/** The sum on the program's icon, as a picture of its number for Windows. */
let summed = 0;
function sum(total) {
  if (total === summed) return;
  summed = total;
  const canvas = el('canvas', { width: 32, height: 32 }), pen = canvas.getContext('2d'), look = getComputedStyle(document.documentElement);
  pen.fillStyle = look.getPropertyValue('--gw-wait'); pen.beginPath(); pen.arc(16, 16, 16, 0, 7); pen.fill();
  pen.fillStyle = look.getPropertyValue('--gw-on-wait'); pen.font = `600 ${total > 99 ? 14 : 20}px ${getComputedStyle(document.body).fontFamily}`; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillText(short(total), 16, 17);
  void ask('badge', { total, picture: canvas.toDataURL() });
}

function drawStrip(state) {
  side.hidden = !state.strip.length;
  const total = state.strip.some(({ trouble }) => trouble) ? say('waitingPart', counted(state.total)) : counted(state.total);
  Object.assign(waiting, { title: [say('waiting'), total].join(', '), ariaLabel: say('waiting'), ariaDescription: total });
  if (state.listed) waiting.setAttribute('aria-current', 'true'); else waiting.removeAttribute('aria-current');
  strip.setAttribute('aria-label', say('strip'));
  const held = document.activeElement?.closest?.('[data-id]')?.dataset.id;
  strip.replaceChildren(...state.strip.map(({ id, name, mark, count, trouble }, at) => {
    const on = id === state.current, stands = [...count ? [counted(count)] : [], ...trouble ? [say(`mark.${trouble}`)] : []].join(', ');
    return el('button', {
      type: 'button', className: 'mark', title: [at < 9 ? `${name} (Ctrl+${at + 1})` : name, stands].filter(Boolean).join(', '), 'aria-label': name, 'aria-description': stands, ...(count ? { 'data-count': short(count) } : {}), ...(trouble && trouble !== 'behind' ? { 'data-trouble': trouble } : {}), 'data-id': id, draggable: true, ...(on ? { 'aria-current': 'true' } : {}),
      onclick: () => ask('go', { id }),
      oncontextmenu: event => { event.preventDefault(); void ask('menu', { id }); },
      ondragstart: event => { event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move'; },
      ondragover: event => { event.preventDefault(); event.currentTarget.dataset.over = ''; },
      ondragleave: event => { delete event.currentTarget.dataset.over; },
      ondrop: event => { event.preventDefault(); const moved = event.dataTransfer.getData('text/plain'); if (moved !== id) void ask('move', { id: moved, to: at }); },
    }, el('span', {}, mark));
  }), el('button', { type: 'button', className: 'mark mark--add', title: say('menuAdd'), 'aria-label': say('menuAdd'), onclick: () => ask('adding') }, el('span', { 'aria-hidden': 'true' }, '+')));
  if (held) strip.querySelector(`[data-id="${held}"]`)?.focus();
}

function drawLine(about) {
  line.hidden = !about;
  const now = JSON.stringify(about);
  if (line.dataset.now === now) return;
  line.dataset.now = now;
  line.replaceChildren(...about ? [el('span', {}, say(`line.${about.kind}`, about.version)),
    ...about.kind === 'ready' ? [button(say('lineLater'), () => ask('later')), button(say('lineTake'), () => ask('take'), 'first')]
      : [...about.kind === 'failed' ? [button(say('lineAgain'), () => ask('look'), 'first')] : [], button(say('lineClose'), () => ask('later'))]] : []);
}

// What a person wrote keeps its own direction.
const own = text => el('bdi', { dir: 'auto' }, text);
const day = since => { const at = new Date(since), year = at.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }; return at.toLocaleString('en-US', { day: 'numeric', month: 'short', ...year, hour: 'numeric', minute: '2-digit' }); };
/** What the last look for a newer program met, and the way on from it. */
const updateSaid = ({ on, update }) => say(on ? `update.${update.trouble ?? update.kind}` : 'update.off', update.version ?? '');
const updateAct = ({ on, update }) => {
  if (update.kind === 'ready') return [button(say('lineTake'), () => ask('take'), 'first')];
  const look = button(say('aboutLook'), () => ask('look'), 'first');
  look.disabled = ['looking', 'fetching'].includes(update.kind);
  return on ? [look] : [];
};

// One field and one act: the address of an install, or its name on this computer.
function form({ title, label, act, value = '', placeholder = '', cancel, send }) {
  const problem = el('p', { id: 'problem', className: 'problem', role: 'alert' });
  const field = el('input', { id: 'field', value, placeholder, spellcheck: false, autocomplete: 'off', dir: 'auto', 'aria-describedby': 'problem' });
  const press = el('button', { type: 'submit', className: 'first' }, act);
  const made = el('form', { className: 'card', onsubmit: async event => {
    event.preventDefault();
    if (press.disabled) return;
    press.disabled = true; problem.textContent = ''; field.removeAttribute('aria-invalid');
    const wrong = await send(field.value, press);
    press.disabled = false; press.textContent = act;
    if (wrong && made.isConnected) { problem.textContent = wrong; field.setAttribute('aria-invalid', 'true'); field.focus(); }
  } }, el('h1', {}, title), el('label', { htmlFor: 'field' }, label), field, problem, el('div', { className: 'acts' }, ...(cancel ? [button(say('cancel'), () => ask('cancel'))] : []), press));
  page.replaceChildren(made); field.focus(); field.select();
}

const pages = {
  waiting: ({ asked, notes, lines }) => {
    page.replaceChildren(el('section', { className: 'list', 'aria-label': say('waiting') },
      el('header', {}, el('h1', {}, lines.length ? `${say('waiting')} · ${lines.length}` : say('waiting')), button(say('waitingClose'), () => ask('cancel'))),
      ...notes.map(({ id, name, trouble }) => el('div', { className: 'note', role: 'status' }, el('p', {}, say(`note.${trouble}`, name)), button(say('noteOpen'), () => ask('go', { id })))),
      ...lines.length ? [el('ul', {}, ...lines.map(({ key, name, company, who, what, since, stale }) => el('li', {}, el('button', { type: 'button', className: 'thing', 'data-key': key, onclick: () => ask('open', { key }) },
        el('span', { className: 'thing__what', dir: 'auto' }, what),
        el('span', { className: 'thing__where' }, ...who ? [own(who), ' · '] : [], own(name), ' · ', own(company), ' · ', day(since), ...stale ? [' · ', el('span', { className: 'thing__stale' }, say('lastSaid'))] : [])))))]
        : notes.length ? [] : [el('p', {}, say(asked ? 'waitingNone' : 'waitingAsking'))]));
  },
  about: about => page.replaceChildren(el('section', { className: 'card' }, el('h1', {}, say('aboutTitle')),
    el('dl', {}, ...[[say('aboutProgram'), about.version ?? say('aboutSource')], ...about.installs.map(({ name, release }) => [name, release ?? say('aboutUnknown')])].flatMap(([name, release]) => [el('dt', { dir: 'auto' }, name), el('dd', {}, release)])),
    el('p', { role: 'status' }, updateSaid(about)), el('div', { className: 'acts' }, button(say('waitingClose'), () => ask('cancel')), ...updateAct(about)))),
  tooOld: about => page.replaceChildren(el('section', { className: 'card', role: 'status' }, el('h1', {}, say('tooOldTitle', about.name)), el('p', {}, say('tooOldSays')),
    el('p', {}, updateSaid(about)), el('div', { className: 'acts' }, ...updateAct(about)))),
  add: ({ first }) => form({
    title: say('addTitle'), label: say('addAddress'), act: say('addAct'), placeholder: say('addPlaceholder'), cancel: !first,
    send: async (address, press) => { press.textContent = say('adding'); const { problem, address: about } = await ask('add', { address }); return problem && say(problem, about); },
  }),
  rename: ({ id, name }) => form({ title: say('renameTitle'), label: say('renameName'), act: say('renameAct'), value: name, cancel: true, send: async typed => { await ask('rename', { id, name: typed }); } }),
  remove: ({ id, name }) => {
    const stay = button(say('cancel'), () => ask('cancel'));
    page.replaceChildren(el('section', { className: 'card' }, el('h1', {}, say('removeTitle', name)), el('p', {}, say('removeSays', name)),
      el('div', { className: 'acts' }, stay, button(say('removeAct'), () => ask('remove', { id }), 'danger'))));
    stay.focus();
  },
  down: ({ id, name, address, why, trying }) => {
    const again = button(say(trying ? 'trying' : 'tryAgain'), () => ask('tryAgain', { id }), 'first');
    again.disabled = trying;
    page.replaceChildren(el('section', { className: 'card', role: 'status' }, el('h1', {}, say('downTitle', name)), el('p', {}, say('downSays', address, why)), el('div', { className: 'acts' }, again)));
    again.focus();
  },
};

let before = '';
onState(state => {
  words = state.words;
  drawStrip(state); drawLine(state.line); sum(state.total);
  // A page is drawn once for what it says, so a change elsewhere never takes what is being typed.
  const now = JSON.stringify(state.page);
  if (now === before) return;
  // One that is drawn again with more to say keeps its place and what the keyboard is on.
  const same = before && JSON.parse(before)?.kind === state.page?.kind, at = page.scrollTop, held = same && page.contains(document.activeElement) ? document.activeElement : null;
  const named = held?.dataset.key ?? held?.textContent;
  before = now;
  if (state.page) pages[state.page.kind](state.page); else page.replaceChildren();
  if (same) page.scrollTop = at;
  if (named && !page.contains(document.activeElement)) [...page.querySelectorAll('button')].find(one => (one.dataset.key ?? one.textContent) === named)?.focus({ preventScroll: true });
  else if (!same && ['waiting', 'about', 'tooOld'].includes(state.page?.kind)) page.querySelector('button')?.focus();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape' && page.querySelector('.card .second')) void ask('cancel'); });
