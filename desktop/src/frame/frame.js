// The program's own page: the strip of installs, and what the program says in an install's place.
const { ask, onState } = window.program;
const strip = document.getElementById('strip'), page = document.getElementById('page');
let words = {};
const say = (key, ...named) => words[key].replace(/\{(\d)\}/g, (_, at) => named[Number(at)] ?? '');

const el = (tag, about = {}, ...inside) => {
  const made = document.createElement(tag);
  for (const [name, value] of Object.entries(about)) if (name in made) made[name] = value; else made.setAttribute(name, value);
  made.append(...inside);
  return made;
};
const button = (text, act, look = 'second') => el('button', { type: 'button', className: look, onclick: act }, text);

function drawStrip(state) {
  strip.hidden = !state.strip.length;
  strip.setAttribute('aria-label', say('strip'));
  const held = document.activeElement?.closest?.('[data-id]')?.dataset.id;
  strip.replaceChildren(...state.strip.map(({ id, name, mark }, at) => {
    const on = id === state.current;
    return el('button', {
      type: 'button', className: 'mark', title: at < 9 ? `${name} (Ctrl+${at + 1})` : name, 'aria-label': name, 'data-id': id, draggable: true, ...(on ? { 'aria-current': 'true' } : {}),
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
  drawStrip(state);
  // A page is drawn once for what it says, so a change elsewhere never takes what is being typed.
  const now = JSON.stringify(state.page);
  if (now === before) return;
  before = now;
  if (state.page) pages[state.page.kind](state.page); else page.replaceChildren();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape' && page.querySelector('.card .second')) void ask('cancel'); });
